/**
 * Constraints whose proof is in the XML, not in a normalized InvoiceInput.
 * Reference: EN16931 UBL/CII syntax bindings and XRechnung 3.0.2 Schematron.
 * Inspect each element in its own context. In particular, a valid first
 * payment, invoice line or allowance cannot vouch for later siblings.
 */
import { CII_NAMESPACES } from "./generate-cii.js";
import { attr, childrenNamed, firstChild, type XmlElement as Node } from "./xml-parse.js";
import type { BusinessTerm, InvoiceInput } from "./types.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, udt, rsm } = CII_NAMESPACES;
const one = (n: Node | undefined, ns: string, name: string) => n && firstChild(n, ns, name);
const value = (n: Node | undefined, ns: string, name: string) => one(n, ns, name)?.text.trim();
const isTransfer = (code: string | undefined) => code === "30" || code === "58";
const isLine = (n: Node) => n.namespace === CAC && (n.local === "InvoiceLine" || n.local === "CreditNoteLine");
type Fail = (rule:string, field:BusinessTerm | BusinessTerm[], message:string, fix:string) => void;

// Compare the unrounded product in decimal arithmetic. At the inclusive
// tolerance boundary binary floating point can be off by one unit of precision.
// Limit the operand size before converting a caller-supplied decimal to BigInt.
function decimal(text: string) {
  if (text.length > 100 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const point = text.indexOf(".");
  return { units: BigInt(text.replace(".", "")), scale: 10n ** BigInt(point < 0 ? 0 : text.length - point - 1) };
}

function agrees(amount: string, base: string, rate: string, huf: boolean) {
  const a = decimal(amount), b = decimal(base), p = decimal(rate);
  if (!a || !b || !p) return false;
  const productScale = b.scale * p.scale;
  const diff = 100n * a.units * productScale - b.units * p.units * a.scale;
  return (diff < 0n ? -diff : diff) <= (huf ? 50n : 2n) * productScale * a.scale;
}

function adjustment(n: Node, line: boolean, cii: boolean, huf: boolean, fail: Fail) {
  const ns = cii ? ram : CBC;
  const amount = value(n, ns, cii ? "ActualAmount" : "Amount");
  const base = value(n, ns, cii ? "BasisAmount" : "BaseAmount");
  const rate = value(n, ns, cii ? "CalculationPercent" : "MultiplierFactorNumeric");
  const flag = cii ? value(one(n, ram, "ChargeIndicator"), udt, "Indicator") : value(n, CBC, "ChargeIndicator");
  const charge = flag === "true" || flag === "1";
  const scope = line ? "line" : "invoice";
  const name = charge ? "charge" : "allowance";
  const field: BusinessTerm = line ? charge ? "BG-28" : "BG-27" : charge ? "BG-21" : "BG-20";
  if (!amount)
    fail(line ? charge ? "BR-43" : "BR-41" : charge ? "BR-36" : "BR-31", field,
      `The ${scope} ${name} on XML line ${n.line} has no amount.`,
      "Enter the adjustment amount in the source invoice and export it again.");
  if (rate && !base)
    fail("PEPPOL-EN16931-R041",field,`The ${scope} ${name} on XML line ${n.line} gives a percentage without a base amount.`,
      "Enter the amount the percentage applies to, or omit the percentage for a flat amount.");
  if (base && !rate)
    fail("PEPPOL-EN16931-R042",field,`The ${scope} ${name} on XML line ${n.line} gives a base amount without a percentage.`,
      "Enter the percentage, or omit the base for a flat amount.");
  if (amount && base && rate && !agrees(amount,base,rate,huf))
    fail("PEPPOL-EN16931-R040",field,`The ${scope} ${name} on XML line ${n.line} does not match its percentage and base amount.`,
      "Check the base and rate in the source invoice. Recalculate the adjustment as base × percentage ÷ 100 before exporting.");
  if (line) return;
  const category = cii ? one(n,ram,"CategoryTradeTax") : one(n,CAC,"TaxCategory");
  const scheme = cii ? value(category,ram,"TypeCode") : value(one(category,CAC,"TaxScheme"),CBC,"ID");
  const id = value(category,ns,cii ? "CategoryCode" : "ID");
  if (!id || scheme?.toUpperCase() !== "VAT")
    fail(charge ? "BR-37" : "BR-32",field,`The invoice ${name} on XML line ${n.line} has no VAT category under the VAT scheme.`,
      "Set the tax type to VAT and include the applicable category code.");
  const percent = value(category,ns,cii ? "RateApplicablePercent" : "Percent");
  if (id === "E" && (!percent || Number(percent) !== 0))
    fail(charge ? "BR-E-07" : "BR-E-06",field,`The exempt ${name} on XML line ${n.line} needs an explicit zero rate.`,
      "Confirm the exemption, then export the VAT rate as zero.");
}

function totals(n: Node, cii: boolean, fail: Fail) {
  const changes = childrenNamed(n, cii ? ram : CAC, cii ? "SpecifiedTradeAllowanceCharge" : "AllowanceCharge");
  const total = one(n, cii ? ram : CAC, cii ? "SpecifiedTradeSettlementHeaderMonetarySummation" : "LegalMonetaryTotal");
  let allowances = false, charges = false;
  for (const change of changes) {
    const flag = cii ? value(one(change,ram,"ChargeIndicator"), udt, "Indicator") : value(change,CBC,"ChargeIndicator");
    if (flag === "true" || flag === "1") charges = true;
    if (flag === "false" || flag === "0") allowances = true;
  }
  if (allowances && !one(total, cii ? ram : CBC,"AllowanceTotalAmount"))
    fail("BR-CO-11","BT-107","The invoice lists allowances but omits their total.",
      "Export the sum of all document allowances in AllowanceTotalAmount.");
  if (charges && !one(total, cii ? ram : CBC,"ChargeTotalAmount"))
    fail("BR-CO-12","BT-108","The invoice lists charges but omits their total.",
      "Export the sum of all document charges in ChargeTotalAmount.");
}

export function sourceRules(inv: InvoiceInput, root: Node, xr: boolean, fail: Fail) {
  const cii = root.namespace === rsm;
  const huf = inv.currency === "HUF";
  if (xr && !cii) totals(root, false, fail);
  let means: string | undefined, info: string | undefined;
  return (node:Node, parent:Node) => {
    const {namespace:ns,local} = node;
    const exempt = cii ? ns === ram && local === "ApplicableHeaderTradeDelivery" :
      xr && ns === CBC && local === "ID" && parent.namespace === CAC && parent.local === "OrderReference";
    // OpenPeppol BIS 3.0.21 has R008 for UBL only. XRechnung 3 also
    // applies it to CII. Required fields still have individual rules.
    if ((xr || !cii) && !exempt && !node.children.length && !/[^ \t\r\n]/.test(node.text))
      fail("PEPPOL-EN16931-R008", [], `An XML element on line ${node.line} is empty.`,
        "Fill in the field in the source record. If it is optional, omit the entire element when exporting.");
    // The Peppol input rules already evaluate the mapped adjustments.
    if (!xr) return;
    const singleton = (name:string, rule:string, term:BusinessTerm, required=false) => {
      const count = childrenNamed(node,cii ? ram : CBC,name).length;
      if (count>1 || (required && count===0))
        fail(rule,term,`The ${local} group on XML line ${node.line} contains ${count} ${name} elements.`,
          required ? `Supply exactly one ${name} per group.` : `Keep at most one ${name} per group.`);
    };
    if (!cii && ns === CBC && local === "EmbeddedDocumentBinaryObject" && !attr(node,"filename"))
      fail("UBL-DT-07","BT-125","The embedded attachment has no filename.",
        "Include the file name and extension in the filename attribute.");
    if (!cii && ns === CAC) {
      switch(local) {
        case "PartyTaxScheme":
          if (!one(node,CBC,"CompanyID") || !one(one(node,CAC,"TaxScheme"),CBC,"ID"))
            fail("UBL-SR-53","BG-4",`The tax registration on XML line ${node.line} is incomplete.`,
              "Include CompanyID and the tax scheme ID. Remove the group if the registration does not apply.");
          break;
        case "TaxRepresentativeParty":
          if (!childrenNamed(node,CAC,"PartyTaxScheme").some(s=>value(one(s,CAC,"TaxScheme"),CBC,"ID")?.toUpperCase()==="VAT" && one(s,CBC,"CompanyID")))
            fail("BR-56","BT-63","The tax representative has no VAT registration under the VAT scheme.",
              "Enter the representative’s VAT number and set the tax scheme to VAT.");
          break;
        case "ClassifiedTaxCategory":
        case "TaxCategory": {
          const item = local==="ClassifiedTaxCategory" && parent.local==="Item";
          const subtotal = local==="TaxCategory" && parent.local==="TaxSubtotal";
          if ((!item && !subtotal)) break;
          if (subtotal) singleton("TaxExemptionReason","UBL-SR-32","BT-120");
          if (value(one(node,CAC,"TaxScheme"),CBC,"ID")?.toUpperCase() !== "VAT")
            fail(item?"BR-CO-04":"BR-47", item?"BT-151":"BT-118", `The category on XML line ${node.line} has no VAT scheme.`,
              "Include the VAT category and set its TaxScheme ID to VAT.");
          break;
        }
        case "PaymentMeans":
          singleton("PaymentID","UBL-SR-26","BT-83");
          if (isTransfer(value(node,CBC,"PaymentMeansCode")) && !value(one(node,CAC,"PayeeFinancialAccount"),CBC,"ID"))
            fail("BR-61","BT-84",`The credit transfer on XML line ${node.line} has no payee account number.`,
              "Enter the payee account ID for this transfer.");
          break;
        case "AllowanceCharge":
          if (parent===root || isLine(parent)) {
            const charge = ["1","true"].includes(value(node,CBC,"ChargeIndicator")??"");
            singleton("AllowanceChargeReason", charge?"UBL-SR-31":"UBL-SR-30",charge?"BT-104":"BT-97");
            adjustment(node,parent!==root,false,huf,fail);
          }
          break;
        case "AdditionalDocumentReference": singleton("DocumentDescription","UBL-SR-33","BT-123"); break;
        case "InvoiceLine":
        case "CreditNoteLine": singleton("Note","UBL-SR-34","BT-127"); break;
        case "Item": if(isLine(parent))singleton("Description","UBL-SR-50","BT-154"); break;
      }
    }
    if (!cii || ns !== ram) return;
    switch(local) {
      case "ApplicableHeaderTradeSettlement": {
        totals(node,true,fail);
        singleton("PaymentReference","CII-SR-469","BT-83");
        const terms = childrenNamed(node,ram,"SpecifiedTradePaymentTerms");
        if (terms.length>1)
          fail("CII-SR-452","BT-20","Payment terms are split between groups.","Combine the terms in one SpecifiedTradePaymentTerms group.");
        if (terms.flatMap(t=>childrenNamed(t,ram,"Description")).length>1)
          fail("CII-SR-453","BT-20","The payment terms have multiple descriptions.","Combine the terms in one Description.");
        break;
      }
      case "ApplicableTradeTax":
      case "CategoryTradeTax": {
        const line = parent.local === "SpecifiedLineTradeSettlement";
        const type = value(node,ram,"TypeCode");
        if(type && type!=="VAT")
          fail("CII-DT-037",line?"BT-151":"BT-118",`The tax group on XML line ${node.line} specifies another tax type.`,
            "Use VAT for a VAT group. Review other taxes separately.");
        if (!type && local==="ApplicableTradeTax" && (line || parent.local==="ApplicableHeaderTradeSettlement"))
          fail(line?"BR-CO-04":"BR-47",line?"BT-151":"BT-118",`The tax group on XML line ${node.line} has no VAT type.`,
            "Set TypeCode to VAT and include the VAT category.");
        break;
      }
      case "SpecifiedTradeAllowanceCharge":
        adjustment(node,parent.local==="SpecifiedLineTradeSettlement",true,huf,fail);
        break;
      case "SellerTaxRepresentativeTradeParty":
        if (!childrenNamed(node,ram,"SpecifiedTaxRegistration").some(s=>childrenNamed(s,ram,"ID").some(id=>attr(id,"schemeID")==="VA" && id.text.trim())))
          fail("BR-56","BT-63","The tax representative has no VAT registration under scheme VA.",
            "Include the representative’s VAT number with schemeID VA.");
        break;
      case "SpecifiedTradeSettlementPaymentMeans": {
        const code = value(node, ram, "TypeCode");
        if (!code)
          fail("BR-49","BT-81",`The payment instructions on XML line ${node.line} lack a payment means code.`,
            "Select the payment method and export its TypeCode.");
        if (code && means && code!==means)
          fail("CII-SR-467","BT-81","The payment instructions specify different methods.","Use the same payment means code for each account.");
        means ??= code;
        for (const entry of childrenNamed(node, ram, "Information")) {
          // XPath normalize-space uses XML whitespace only.
          const detail = entry.text.replace(/[ \t\r\n]+/g, " ").replace(/^ | $/g, "");
          info ??= detail;
          if (detail !== info) {
            fail("CII-SR-468","BT-82","The payment instructions describe different methods.","Use the same payment method description for each account.");
            break;
          }
        }
        break;
      }
      case "PayeePartyCreditorFinancialAccount":
        if (isTransfer(value(parent,ram,"TypeCode")) && !value(node,ram,"IBANID") && !value(node,ram,"ProprietaryID"))
          fail("BR-50","BT-84",`The credit transfer account on XML line ${node.line} has no identifier.`,
            "Use the payee’s IBAN or local account ID.");
        break;
      case "AdditionalReferencedDocument": {
        const code = value(node,ram,"TypeCode");
        if (!value(node,ram,"IssuerAssignedID"))
          fail("BR-52","BT-122",`The document reference on XML line ${node.line} has no identifier.`,
            "Provide the original reference number in IssuerAssignedID.");
        if (one(node,ram,"URIID") && code!=="916")
          fail("CII-DT-015","BT-124","A link must refer to a supporting document.","Use TypeCode 916 for the supporting document link.");
        if (code && !["50","130","916"].includes(code))
          fail("CII-DT-018","BT-122","The document reference type is unsupported.",
            "Use 50 for a tender or lot, 130 for an invoiced object or 916 for a supporting document.");
        break;
      }
      case "BillingSpecifiedPeriod": {
        const start=one(node,ram,"StartDateTime"), end=one(node,ram,"EndDateTime");
        const validFormat=(d:Node)=>attrIfDate(d)==="102";
        if (start && end && (!validFormat(start) || !validFormat(end))) {
          const line=parent.local==="SpecifiedLineTradeSettlement";
          fail(line?"BR-30":"BR-29",line?"BG-26":"BG-14",
            `The period on XML line ${node.line} cannot be compared because its date format is missing or invalid.`,
            "Use YYYYMMDD and format 102 on both DateTimeString elements.");
        }
        break;
      }
      case "ApplicableProductCharacteristic":
        singleton("Description","CII-SR-069","BT-160",true);
        singleton("Value","CII-SR-072","BT-161",true);
        break;
      case "OriginTradeCountry": singleton("ID","CII-SR-090","BT-159",true); break;
      case "AppliedTradeAllowanceCharge":
        if (parent.local==="GrossPriceProductTradePrice") singleton("ActualAmount","CII-SR-440","BT-147");
        break;
    }
  };
}

function attrIfDate(node:Node){
  const date=one(node,udt,"DateTimeString");
  return date && attr(date,"format");
}
