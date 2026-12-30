import { MAX_MONETARY_AMOUNT, round2, toCents } from "./totals.js";
import { attr, childrenNamed, type XmlElement } from "./xml-parse.js";
import type { AmountCorrection, BusinessTerm, InvoiceInput, LineAllowanceCharge, TeachingError } from "./types.js";

export type AmountPair = { actual: bigint; expected: bigint; digits: number };

function decimal(value: bigint, digits: number) {
  const sign = value < 0n ? "-" : "";
  const s = (value < 0n ? -value : value).toString().padStart(digits + 1, "0");
  return sign + s.slice(0, -digits) + "." + s.slice(-digits);
}

// Do not suggest a change when the operands were missing, malformed, or
// already agree at the precision of the calculation.
export function compareAmounts(currency: string, bt: BusinessTerm, pair?: AmountPair, index?: number): { correction?: AmountCorrection } {
  if (!pair || bt.startsWith("BG-") || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return {};
  const { actual, expected, digits } = pair;
  if (actual === expected) return {};
  return { correction: {
    bt: bt as AmountCorrection["bt"], currency, reviewRequired: true,
    actual: decimal(actual, digits), expected: decimal(expected, digits),
    difference: decimal(actual - expected, digits),
    ...(index === undefined ? {} : { index }),
  } };
}

export function compareTotals(currency: string, bt: BusinessTerm, actual: number | undefined, expected: number, index?: number) {
  if (actual === undefined || ![actual, expected].every(n => Number.isFinite(n) && Math.abs(n) <= MAX_MONETARY_AMOUNT)
      || round2(actual) !== actual) return {};
  const cents = toCents;
  return compareAmounts(currency, bt, { actual: cents(actual), expected: cents(expected), digits: 2 }, index);
}

// A rule may still diagnose an inconsistent total after the reader had to
// skip a bad value. Never turn the resulting fallback into an instruction.
export function unsafeOperands(inv: InvoiceInput, findings: TeachingError[]): boolean {
  if (findings.some(f => f.field === "BT-5" ||
      /^(?:ATW-(?:XSD-|INPUT-TYPE|NUMBER-|AMOUNT-OUT|DECLARED-TOTAL)|BR-DEC-|UBL-DT-|CII-DT-)/.test(f.rule) ||
      (Array.isArray(f.field) && f.field.includes("BT-5") && f.severity === "fatal"))) return true;

  const money = (v: number) => Number.isFinite(v) && Math.abs(v) <= MAX_MONETARY_AMOUNT && round2(v) === v;
  const optionalMoney = (v?: number) => v === undefined || money(v);
  const finite = (v?: number) => v === undefined || Number.isFinite(v);
  const adjustments = (entries?: LineAllowanceCharge[]) => entries === undefined ||
    (Array.isArray(entries) && entries.every(e => money(e?.amount) && optionalMoney(e.baseAmount) && finite(e.percentage)));
  if (!optionalMoney(inv.paidAmount) || !optionalMoney(inv.roundingAmount) ||
      !adjustments(inv.allowances) || !adjustments(inv.charges) || !Array.isArray(inv.lines) ||
      inv.lines.some(line => !Number.isFinite(line?.quantity) || !Number.isFinite(line.unitPrice) ||
        !finite(line.baseQuantity) || line.baseQuantity === 0 || !finite(line.vatRate) ||
        !finite(line.priceDiscount) || !finite(line.grossUnitPrice) ||
        !adjustments(line.allowances) || !adjustments(line.charges))) return true;

  const t = inv.declaredTotals;
  if (!t) return false;
  if (t.defects?.length || t.overPrecise?.length || ![t.taxInclusiveAmount, t.taxExclusiveAmount, t.taxAmount,
      t.lineExtensionAmount, t.allowanceTotalAmount, t.chargeTotalAmount, t.payableAmount].every(optionalMoney)) return true;
  if (t.lineNetAmounts !== undefined && (!Array.isArray(t.lineNetAmounts) ||
      t.lineNetAmounts.length !== inv.lines.length || inv.lines.some((_, i) => !money(t.lineNetAmounts![i]!)))) return true;
  return t.subtotals !== undefined && (!Array.isArray(t.subtotals) ||
    t.subtotals.some(group => !group || !money(group.taxableAmount!) || !money(group.taxAmount!) || !finite(group.rate)));
}

export function withholdAmounts(findings: {correction?: AmountCorrection; example?: string}[]) {
  for (const finding of findings) {
    if (finding.correction) {
      delete finding.correction;
      delete finding.example;
    }
  }
}

// Some profiles have no schema pass. Check the original siblings before
// trusting the reader, which maps repeated scalar elements to a single value.
// Only a separately declared, unambiguous UBL accounting VAT amount
// may use another currency. Never include it in invoice arithmetic.
export function invoiceTaxTotal(root: XmlElement, currency: string, secondary?: string, purpose: "correction" | "review" = "correction") {
  const cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
  const cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
  const totals=childrenNamed(root,cac,"TaxTotal");
  const stated=childrenNamed(root,cbc,"TaxCurrencyCode");
  if (!secondary && !stated.length && totals.length===1) return {primary:totals[0]};
  if (totals.length!==2 || !secondary || secondary===currency || !/^[A-Z]{3}$/.test(secondary) ||
      stated.length!==1 || stated[0]!.text.trim()!==secondary) return;
  const primary=totals.find(t=>childrenNamed(t,cac,"TaxSubtotal").length);
  const other=totals.find(t=>t!==primary);
  if (!primary || !other) return;
  const amounts=childrenNamed(other,cbc,"TaxAmount");
  const second=amounts[0];
  const first=childrenNamed(primary,cbc,"TaxAmount");
  if (amounts.length!==1 || !second || second.children.length || first.length!==1) return;
  const raw=second.text.trim();
  // A separate accounting total can carry rounding metadata. It does not
  // affect the primary group's signs. Keep automated amount edits stricter.
  if (purpose==="review") {
    if (childrenNamed(other,cac,"TaxSubtotal").length ||
        attr(second,"currencyID")?.trim()!==secondary || attr(first[0]!,"currencyID")?.trim()!==currency ||
        raw.length>100 || !/^[+-]?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)) return;
  } else if (other.children.length!==1 || attr(second,"currencyID")!==secondary ||
      !/^-?\d+(?:\.\d{1,2})?$/.test(raw) || attr(first[0]!,"currencyID")!==currency) return;
  return {primary,second};
}

export function ambiguousSource(node: XmlElement, inv: InvoiceInput): boolean {
  const tax=invoiceTaxTotal(node, inv.currency, inv.vatAccountingCurrency);
  if (inv.vatAccountingCurrency && (!tax?.second || Number(tax.second.text)!==inv.taxAmountInAccountingCurrency)) return true;
  return ambiguousNode(node,inv.currency,tax?.second);
}

function ambiguousNode(node: XmlElement, currency: string, secondary?: XmlElement): boolean {
  if (node===secondary) return false;
  // Normalising a long decimal can collapse distinct rates to one Number.
  if ((node.local==="Percent" || node.local==="RateApplicablePercent") &&
      !/^[+-]?\d{1,4}(?:\.\d{1,8}0*)?$/.test(node.text.trim())) return true;
  const code = attr(node, "currencyID");
  if (code !== undefined && code !== currency) return true;
  let seen: Set<string> | undefined;
  for (const child of node.children) {
    if (/Amount$|Quantity$|Percent$|^(LegalMonetaryTotal|SpecifiedTradeSettlementHeaderMonetarySummation)$/.test(child.local)) {
      seen ??= new Set();
      if (seen.has(child.local)) return true;
      seen.add(child.local);
    }
    if (ambiguousNode(child, currency, secondary)) return true;
  }
  return false;
}

// Show the consequences of verified VAT changes only when every total
// reconciles before that change. Two rules can report the same VAT group.
export function reviewDependencies(inv: InvoiceInput, findings: TeachingError[], xml: boolean, root?: XmlElement) {
  const flagged=new Map<string,Set<number | undefined>>();
  for (const {correction:c} of findings) {
    if (!c) continue;
    const slots=flagged.get(c.bt) ?? new Set<number | undefined>();
    slots.add(c.index);
    flagged.set(c.bt,slots);
  }
  const inputs: Record<string, string[]> = {
    "BT-131":["BT-146","BT-136","BT-141"],
    "BT-106":["BT-131"], "BT-107":["BT-92"], "BT-108":["BT-99"],
    "BT-116":["BT-131","BT-92","BT-99"], "BT-117":["BT-116"],
    "BT-109":["BT-106","BT-107","BT-108"], "BT-110":["BT-117"],
    "BT-112":["BT-109","BT-110"], "BT-115":["BT-112"],
  };
  for (const f of findings) {
    const c=f.correction;
    if (!c) continue;
    // Walk through unflagged intermediates. An internally consistent gross
    // total can still depend on a disputed tax group. Limit line and group
    // comparisons to the same source index where the relation is one-to-one.
    const pending=[...(inputs[c.bt]??[])];
    const blockers:string[]=[];
    const visited=new Set<string>();
    for (const bt of pending) {
      if (visited.has(bt)) continue;
      visited.add(bt);
      const local=(c.bt==="BT-117" && bt==="BT-116") || (c.bt==="BT-131" && bt==="BT-146");
      const slots=flagged.get(bt);
      if (slots && (!local || c.index===undefined || slots.has(undefined) || slots.has(c.index))) blockers.push(bt);
      else pending.push(...(inputs[bt]??[]));
    }
    if (!blockers.length) continue;
    c.recheckAfter=blockers as AmountCorrection["bt"][];
    delete f.example;
    f.fix="Check "+blockers.join(", ")+" against the source records first. Export and recheck before changing this amount.";
  }
  const t=inv.declaredTotals;
  if (!xml || !t?.subtotals?.length) return;
  const issues=findings.filter(f=>f.severity!=="information");
  if (root && issues.length===1 && issues[0]?.rule==="PEPPOL-EN16931-R120") {
    previewLine(inv,root,issues[0]);
    return;
  }
  const changes=new Map<number,AmountCorrection>();
  const basis=issues[0]?.correction?.bt==="BT-116";
  for (const {correction:c} of issues) {
    if (c?.bt!==(basis ? "BT-116" : "BT-117") || c.index===undefined ||
        t.subtotals[c.index]?.[basis ? "taxableAmount" : "taxAmount"]!==Number(c.actual)) return;
    const prior=changes.get(c.index);
    if (prior && prior.expected!==c.expected) return;
    changes.set(c.index,c);
  }
  if (!changes.size) return;
  if (t.taxAmount===undefined || t.taxExclusiveAmount===undefined ||
      t.taxInclusiveAmount===undefined || t.payableAmount===undefined) return;
  const cents = toCents;
  const vat=cents(t.taxAmount), gross=cents(t.taxInclusiveAmount), due=cents(t.payableAmount);
  if (t.subtotals.reduce((sum,g)=>sum+cents(g.taxAmount!),0n)!==vat ||
      cents(t.taxExclusiveAmount)+vat!==gross ||
      gross-cents(inv.paidAmount??0)+cents(inv.roundingAmount??0)!==due) return;
  let delta=0n;
  const groupVat=new Map<number,string>();
  let baseChange=0n;
  for (const [i,c] of changes) {
    const diff=cents(Number(c.expected))-cents(Number(c.actual));
    if (!basis) { delta+=diff; continue; }
    // Only redistribute an unchanged net amount across standard VAT rates.
    // If computing a new tax would require a rounding decision, defer.
    const g=t.subtotals[i]!;
    if (g.category!=="S" || g.rate===undefined || !Number.isSafeInteger(g.rate) ||
        g.rate<=0 || g.rate>100 || g.taxAmount===undefined) return;
    baseChange+=diff;
    const product=cents(Number(c.expected))*BigInt(g.rate);
    if (product%100n!==0n) return;
    groupVat.set(i,decimal(product/100n,2));
    delta+=product/100n-cents(g.taxAmount);
  }
  if (baseChange!==0n || (basis && t.subtotals.reduce((sum,g)=>sum+cents(g.taxableAmount!),0n)!==cents(t.taxExclusiveAmount))) return;
  const limit=cents(MAX_MONETARY_AMOUNT);
  if ([vat,gross,due].some(v=>v+delta>limit || v+delta< -limit)) return;
  const preview={vat:decimal(vat+delta,2),includingVat:decimal(gross+delta,2),due:decimal(due+delta,2)};
  for (const f of issues) {
    const tax=groupVat.get(f.correction!.index!);
    if (tax) f.correction!.groupVatIfConfirmed=tax;
    f.correction!.totalsIfConfirmed=preview;
    f.fix=`Confirm each taxable amount and rate first.${tax ? " At the stated rate, this group would have VAT of "+tax+" "+inv.currency+"." : ""} If all flagged VAT changes are correct, recalculate once in the source system. Check total VAT ${preview.vat}, total with VAT ${preview.includingVat} and amount due ${preview.due} ${inv.currency}. Keep payments and rounding unchanged.${inv.vatAccountingCurrency ? " Verify the converted VAT separately against the accounting record." : ""} Export and recheck.`;
  }
}

// One discrepant line can leave an internally consistent chain of stale
// figures. Reconstruct it in cents only when every old figure reconciles.
// The caller still has to establish whether the input or the total is wrong.
function previewLine(inv: InvoiceInput, root: XmlElement, finding: TeachingError) {
  const c=finding.correction, t=inv.declaredTotals;
  if (!c || c.index===undefined || t?.syntax!=="ubl" || root.local!=="Invoice" ||
      inv.invoiceTypeCode!=="380" || inv.vatAccountingCurrency || inv.allowances?.length ||
      inv.charges?.length || t.allowanceTotalAmount!==undefined || t.chargeTotalAmount!==undefined ||
      !t.lineNetAmounts || !t.subtotals || t.taxAmount===undefined || t.taxInclusiveAmount===undefined ||
      t.payableAmount===undefined || t.lineExtensionAmount===undefined ||
      t.taxExclusiveAmount!==t.lineExtensionAmount || t.lineNetAmounts[c.index]!==Number(c.actual)) return;
  const cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
  const cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
  const nodes=childrenNamed(root,cac,"InvoiceLine");
  if (nodes.length!==inv.lines.length) return;
  const cents = toCents;
  const limit=cents(MAX_MONETARY_AMOUNT);
  const bases=new Map<number,bigint>();
  let net=0n;
  for (const [i,line] of inv.lines.entries()) {
    const rate=line.vatRate, value=t.lineNetAmounts[i];
    if (line.vatCategory!=="S" || rate===undefined || !Number.isSafeInteger(rate) ||
        rate<=0 || rate>100 || value===undefined || value<0 || line.baseQuantity!==undefined ||
        line.allowances?.length || line.charges?.length || line.grossUnitPrice!==undefined ||
        line.priceDiscount!==undefined) return;
    const node=nodes[i]!;
    const prices=childrenNamed(node,cac,"Price");
    if (prices.length!==1 || childrenNamed(prices[0]!,cac,"AllowanceCharge").length) return;
    const price=childrenNamed(prices[0]!,cbc,"PriceAmount")[0]?.text.trim();
    const qty=childrenNamed(node,cbc,"InvoicedQuantity")[0]?.text.trim();
    if (!price || !qty || !/^\d{1,12}(?:\.\d{1,2})?$/.test(price) ||
        !/^\d{1,12}(?:\.\d{1,6})?$/.test(qty) || line.quantity<=0 || line.unitPrice<=0) return;
    const amount=cents(value);
    const product=cents(line.unitPrice)*BigInt(qty.replace(".",""));
    const divisor=10n**BigInt(qty.split(".")[1]?.length??0);
    if (product%divisor!==0n || product/divisor>limit ||
        product/divisor!==(i===c.index ? cents(Number(c.expected)) : amount)) return;
    bases.set(rate,(bases.get(rate)??0n)+amount);
    net+=amount;
  }
  const rate=inv.lines[c.index]!.vatRate!;
  let vat=0n;
  for (const group of t.subtotals) {
    if (group.category!=="S" || group.rate===undefined || group.taxableAmount===undefined ||
        group.taxAmount===undefined || bases.get(group.rate)!==cents(group.taxableAmount) ||
        (cents(group.taxableAmount)*BigInt(group.rate)+50n)/100n!==cents(group.taxAmount)) return;
    bases.delete(group.rate);
    vat+=cents(group.taxAmount);
  }
  const paid=cents(inv.paidAmount??0), rounding=cents(inv.roundingAmount??0);
  if (bases.size || cents(t.lineExtensionAmount)!==net || cents(t.taxAmount)!==vat ||
      cents(t.taxInclusiveAmount)!==net+vat || cents(t.payableAmount)!==net+vat-paid+rounding) return;
  const group=t.subtotals.find(g=>g.rate===rate)!;
  const delta=cents(Number(c.expected))-cents(Number(c.actual));
  const base=cents(group.taxableAmount!)+delta;
  const product=base*BigInt(rate);
  if (product%100n!==0n) return;
  net+=delta;
  vat+=product/100n-cents(group.taxAmount!);
  const gross=net+vat, due=gross-paid+rounding;
  if (gross>limit || due>limit || due<0n) return;
  c.groupTaxableIfConfirmed=decimal(base,2);
  c.groupVatIfConfirmed=decimal(product/100n,2);
  const next=c.totalsIfConfirmed={excludingVat:decimal(net,2),vat:decimal(vat,2),includingVat:decimal(gross,2),due:decimal(due,2)};
  finding.fix=`Check the quantity, price, VAT rate and any discounts or charges against the order and delivery record. Only if these inputs are confirmed, recalculate the line and export again. Check net ${next.excludingVat}, VAT ${next.vat}, gross ${next.includingVat} and due ${next.due} ${c.currency}. Keep verified payments and rounding unchanged.`;
}
