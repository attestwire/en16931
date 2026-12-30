// Source-only arithmetic for XML amounts outside the number-based generation
// range. Never convert a rounded InvoiceInput amount back to decimal here.
import { MAX_MONETARY_AMOUNT, toCents } from "./totals.js";
import { ambiguousSource, invoiceTaxTotal } from "./amount-correction.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { adjustmentMatches, sourceLines, lineMatches, priceMatches } from "./line-arithmetic.js";
import { CATEGORY_RULE_INFIX, DOCS, isXRechnung, isPeppol } from "./rule-kit.js";
import { sourceVatRates } from "./source-rules.js";
import { childrenNamed, firstChild, type XmlElement } from "./xml-parse.js";
import type { BusinessTerm, InvoiceInput, TeachingError, VatCategory } from "./types.js";

export interface ExactTotals {
  currency: string;
  lineExtensionAmount: string;
  allowanceTotalAmount: string;
  chargeTotalAmount: string;
  taxExclusiveAmount: string;
  taxAmount: string;
  taxInclusiveAmount: string;
  paidAmount: string;
  roundingAmount: string;
  payableAmount: string;
}

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const {ram, rsm, udt} = CII_NAMESPACES;
const maxModelCents = toCents(MAX_MONETARY_AMOUNT);
const abs = (a: bigint) => a < 0n ? -a : a;
const fmt = (c: bigint) => (c < 0n ? "-" : "") + abs(c) / 100n + "." + String(abs(c) % 100n).padStart(2, "0");

// A malformed or ambiguous source must retain its original fatal findings.
// The cap matches line-arithmetic.ts and bounds untrusted BigInt operands.
class Unsupported extends Error {}
function requireNode(n: XmlElement | undefined, ns: string, name: string) {
  const all = n && childrenNamed(n,ns,name);
  if (!all || all.length !== 1) throw new Unsupported();
  return all[0]!;
}
function cents(n: XmlElement | undefined, optional = false): bigint {
  if (!n && optional) return 0n;
  const value = n?.text.trim();
  if (!value || n!.children.length || value.length > 100) throw new Unsupported();
  const m = /^([+-]?)(\d*)(?:\.(\d{0,2}))?$/.exec(value);
  if (!m || !(m[2] || m[3])) throw new Unsupported();
  return BigInt((m[2] || "0") + (m[3] ?? "").padEnd(2, "0")) * (m[1] === "-" ? -1n : 1n);
}
function vat(base: bigint, rate: string): bigint {
  if (rate.length > 100 || !/^\d+(?:\.\d+)?$/.test(rate)) throw new Unsupported();
  const [whole, fraction = ""] = rate.split(".");
  const numerator = abs(base) * BigInt(whole! + fraction);
  const denominator = 100n * 10n ** BigInt(fraction.length);
  return (numerator + denominator / 2n) / denominator;
}

export function exactDocument(root: XmlElement, inv: InvoiceInput) {
  try { return readExact(root, inv); }
  catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    return undefined;
  }
}

function readExact(root: XmlElement, inv: InvoiceInput) {
  const declared = inv.declaredTotals;
  if (!declared || declared.defects?.length || declared.overPrecise?.length ||
      ambiguousSource(root,inv) || !inv.lines.length) return;
  const cii = root.namespace === rsm;
  const header = cii ? requireNode(requireNode(root,rsm,"SupplyChainTradeTransaction"),ram,"ApplicableHeaderTradeSettlement") : root;
  const summary = cii ? requireNode(header,ram,"SpecifiedTradeSettlementHeaderMonetarySummation")
    : requireNode(root,CAC,"LegalMonetaryTotal");
  const get = (ubl: string, name: string, optional = false) =>
    cents(firstChild(summary,cii ? ram : CBC,cii ? name : ubl),optional);
  const tax = cii ? summary : invoiceTaxTotal(root,inv.currency,inv.vatAccountingCurrency)?.primary;
  if (!tax) return;
  const lineSum = get("LineExtensionAmount","LineTotalAmount");
  const discounts = get("AllowanceTotalAmount","AllowanceTotalAmount",true);
  const charges = get("ChargeTotalAmount","ChargeTotalAmount",true);
  const net = get("TaxExclusiveAmount","TaxBasisTotalAmount");
  const taxSum = cents(firstChild(tax,cii ? ram : CBC,cii ? "TaxTotalAmount" : "TaxAmount"));
  const gross = get("TaxInclusiveAmount","GrandTotalAmount");
  const paid = get("PrepaidAmount","TotalPrepaidAmount",true);
  const rounding = get("PayableRoundingAmount","RoundingAmount",true);
  const due = get("PayableAmount","DuePayableAmount");
  const findings: TeachingError[] = [];
  function mismatch(rule:string, field:BusinessTerm, actual:bigint, expected:bigint, fix:string) {
    if (actual === expected) return;
    findings.push({rule,field,severity:"fatal",docsUrl:DOCS+"/"+rule,
      message: field+" shows "+fmt(actual)+" "+inv.currency+". The amounts in this invoice give "+fmt(expected)+" "+inv.currency+".",
      fix:fix+" Check the original values before changing the invoice."});
  }

  const huf=isXRechnung(inv) && inv.currency==="HUF";
  const peppol=isXRechnung(inv) || isPeppol(inv);
  const linesForEstimate: string[]=[], taxesForEstimate: Array<{base:string; amount:string; rate:string; category:string; group:string}>=[];
  const allowancesForEstimate:string[]=[], chargesForEstimate:string[]=[];
  // Check each lexical operand before replacing any generator-only limits.
  // A large base can have a small product, including a flat zero rate.
  function adjustment(node: XmlElement, line: boolean) {
    const flag=cii ? requireNode(requireNode(node,ram,"ChargeIndicator"),udt,"Indicator") : requireNode(node,CBC,"ChargeIndicator");
    const value=flag.text.trim();
    if (!["true","1","false","0"].includes(value)) throw new Unsupported();
    const charge=value==="true"||value==="1";
    const ns=cii ? ram : CBC;
    const amount=cents(firstChild(node,ns,cii?"ActualAmount":"Amount"));
    const base=firstChild(node,ns,cii?"BasisAmount":"BaseAmount");
    const rate=firstChild(node,ns,cii?"CalculationPercent":"MultiplierFactorNumeric");
    if (base || rate) {
      if (!base || !rate) throw new Unsupported();
      const checked=adjustmentMatches(fmt(amount),fmt(cents(base)),rate.text.trim(),huf);
      if (checked==null) throw new Unsupported();
      if (!checked && peppol) findings.push({rule:"PEPPOL-EN16931-R040",severity:"fatal",
        field:line ? charge ? "BT-141":"BT-136" : charge ? "BT-99":"BT-92",
        docsUrl:DOCS+"/PEPPOL-EN16931-R040",
        message:"The adjustment differs from its base multiplied by the stated percentage.",
        fix:"Check the original price, base amount and percentage before changing the adjustment."});
    }
    return {charge,amount};
  }
  const rates = sourceVatRates(inv,root);
  const groups = new Map<string,bigint>();
  const rateOf = (item:object, value:number|undefined) => {
    if (value === undefined) return "0";
    const raw = rates.get(item);
    if (!raw) throw new Unsupported();
    return raw;
  };
  const key = (category:string, rate:string) => ["S","L","M"].includes(category) ? category+"|"+rate : category;
  function add(item:object, category:string, rate:number|undefined, amount:bigint) {
    const k=key(category.trim(),rateOf(item,rate));
    groups.set(k,(groups.get(k) ?? 0n)+amount);
  }
  const lines=sourceLines(root);
  if (lines.length!==inv.lines.length) return;
  let sum=0n;
  for (const [i,line] of inv.lines.entries()) {
    const node=lines[i]!;
    const amount=cii ? cents(firstChild(requireNode(requireNode(node,ram,"SpecifiedLineTradeSettlement"),
      ram,"SpecifiedTradeSettlementLineMonetarySummation"),ram,"LineTotalAmount"))
      : cents(firstChild(node,CBC,"LineExtensionAmount"));
    // A line comparison may have been interrupted by the model limit in
    // a later sum. Recheck the source before removing any range findings.
    if (!line.vatCategory || !Number.isFinite(line.quantity) || !Number.isFinite(line.unitPrice) ||
        (line.baseQuantity!==undefined && !(line.baseQuantity>0))) return;
    const settlement=cii ? requireNode(node,ram,"SpecifiedLineTradeSettlement") : node;
    for (const adj of childrenNamed(settlement,cii?ram:CAC,cii?"SpecifiedTradeAllowanceCharge":"AllowanceCharge"))
      adjustment(adj,true);
    if (line.grossUnitPrice!==undefined || line.priceDiscount!==undefined) {
      if (line.grossUnitPrice===undefined || !priceMatches(line.unitPrice,line.grossUnitPrice,line.priceDiscount??0,node)) return;
    }
    let expected: bigint | undefined;
    const matches=lineMatches(line,0,huf,node,pair=>{expected=pair.expected;});
    if (matches==null) return;
    const outsideModel = abs(amount)>maxModelCents || (expected!==undefined && abs(expected)>maxModelCents);
    // A corrupted price alone cannot lift the original range refusal.
    // Enforce R120 for a wide line even if its profile only warns on ordinary lines.
    if (!matches && abs(amount)<=maxModelCents && outsideModel) return;
    if (!matches && (peppol || outsideModel)) {
      const xr3=isXRechnung(inv) && declared.specificationIdentifier?.includes("#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0");
      findings.push({rule:"PEPPOL-EN16931-R120",field:"BT-131",severity:xr3 && !outsideModel?"warning":"fatal",
        message:"Line "+(i+1)+" shows "+fmt(amount)+" "+inv.currency+". The quantity, price and adjustments do not give this net amount.",
        fix:"Multiply the quantity by the price and divide by its price base. Add charges and subtract discounts.",
        docsUrl:DOCS+"/PEPPOL-EN16931-R120"});
    }
    linesForEstimate.push(fmt(amount));
    sum+=amount;
    add(line,line.vatCategory,line.vatRate,amount);
  }
  let plus=0n,minus=0n,ac=0,cc=0;
  const adjustments=childrenNamed(header,cii?ram:CAC,cii?"SpecifiedTradeAllowanceCharge":"AllowanceCharge");
  for (const node of adjustments) {
    const {charge,amount}=adjustment(node,false);
    (charge?chargesForEstimate:allowancesForEstimate).push(fmt(amount));
    const entry=charge ? inv.charges?.[cc++] : inv.allowances?.[ac++];
    if (!entry?.vatCategory) return;
    if (charge) plus+=amount; else minus+=amount;
    add(entry,entry.vatCategory,entry.vatRate,charge ? amount : -amount);
  }
  if (cc!==(inv.charges?.length??0) || ac!==(inv.allowances?.length??0)) return;
  const taxes=cii ? childrenNamed(header,ram,"ApplicableTradeTax") : childrenNamed(tax,CAC,"TaxSubtotal");
  if (!taxes.length || taxes.length!==declared.subtotals?.length) return;
  let vatSum=0n;
  const covered = new Set<string>();
  for (const [i,node] of taxes.entries()) {
    const item=declared.subtotals[i]!;
    const category=item.category?.trim() as VatCategory;
    if (!category) return;
    const rate=rateOf(item,item.rate);
    const id=key(category,rate);
    const base=cents(firstChild(node,cii?ram:CBC,cii?"BasisAmount":"TaxableAmount"));
    const amount=cents(firstChild(node,cii?ram:CBC,cii?"CalculatedAmount":"TaxAmount"));
    vatSum+=amount;
    const prefix="BR-"+(CATEGORY_RULE_INFIX[category]??category);
    const expected=groups.get(id)??0n;
    taxesForEstimate.push({category,rate,base:fmt(base),amount:fmt(amount),group:fmt(expected)});
    const zero=["Z","E","AE","K","G","O"].includes(category);
    const exact=cii ? ["S","O","L","M"].includes(category) : zero;
    if (category!=="B" && (exact || abs(base-expected)>=100n))
      mismatch(prefix+"-08","BT-116",base,expected,"Add the lines and charges in this VAT group and subtract its discounts.");
    covered.add(id);
    const target=vat(base, rate);
    const signed=base<0n ? -target : target;
    const delta=abs(abs(amount)-target);
    const checkTax="Check the taxable amount and VAT rate for this group. Round the tax to two decimal places.";
    if (zero) mismatch(prefix+"-09","BT-117",amount,0n,"Check the VAT category. This category requires zero tax.");
    else if ((category==="S" || (!cii && ["L","M"].includes(category))) && delta>=100n)
      mismatch(prefix+"-09","BT-117",amount,signed,checkTax);
    if (!(cii && ["L","M","O"].includes(category)) && (cii ? delta>100n : delta>=100n))
      mismatch("BR-CO-17","BT-117",amount,signed,checkTax);
  }
  for (const id of groups.keys()) {
    if (covered.has(id)) continue;
    const category=id.split("|")[0] as VatCategory;
    const rule="BR-"+(CATEGORY_RULE_INFIX[category]??category)+"-01";
    findings.push({rule,docsUrl:DOCS+"/"+rule,field:"BT-118",severity:"fatal",
      message:"A VAT group used on the invoice has no matching breakdown.",
      fix:"Include each VAT category and its applicable rate in the breakdown. Check the invoice again."});
  }
  const extra=childrenNamed(root,CAC,"PrepaidPayment");
  let third=0n;
  if (extra.length) {
    if (!declared.specificationIdentifier?.endsWith("#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0")) return;
    for (const payment of extra) third+=cents(firstChild(payment,CBC,"PaidAmount"));
  }
  mismatch("BR-CO-10","BT-106",lineSum,sum,"Add the net amounts printed on the lines.");
  mismatch("BR-CO-11","BT-107",discounts,minus,"Add the invoice discounts.");
  mismatch("BR-CO-12","BT-108",charges,plus,"Add the invoice charges.");
  mismatch("BR-CO-13","BT-109",net,lineSum-discounts+charges,"Subtract discounts from the line total and add charges.");
  mismatch("BR-CO-14","BT-110",taxSum,vatSum,"Add the VAT amounts from the breakdown.");
  mismatch("BR-CO-15","BT-112",gross,net+taxSum,"Add the VAT total to the amount before VAT.");
  mismatch(extra.length?"BR-DEX-09":"BR-CO-16","BT-115",due,gross-paid+rounding+third,
    "Check the amount including VAT, payments and rounding against the ledger.");
  const exactTotals: ExactTotals = {
    currency:inv.currency,lineExtensionAmount:fmt(lineSum),allowanceTotalAmount:fmt(discounts),
    chargeTotalAmount:fmt(charges),taxExclusiveAmount:fmt(net),taxAmount:fmt(taxSum),
    taxInclusiveAmount:fmt(gross),paidAmount:fmt(paid),roundingAmount:fmt(rounding),payableAmount:fmt(due),
  };
  return {exactTotals,findings,linesForEstimate,taxesForEstimate,allowancesForEstimate,chargesForEstimate};
}
