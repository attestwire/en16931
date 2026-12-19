/**
 * Constraints whose proof is in the XML, not in a normalized InvoiceInput.
 * Reference: EN16931 UBL/CII syntax bindings and XRechnung 3.0.2 Schematron.
 * Inspect each element in its own context. In particular, a valid first
 * payment, invoice line or allowance cannot vouch for later siblings.
 */
import { ALLOWANCE_REASON_CODES_SET, CHARGE_REASON_CODES_SET, CURRENCY_CODES_SET } from "./codelists/index.js";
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
type Fail = (rule:string, field:BusinessTerm | BusinessTerm[], message:string, fix:string, node?:Node) => void;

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

// BIS Billing 3.0.21 R051 names a closed set of UBL amounts. In particular,
// TaxAmount on the second TaxTotal is expressed in the accounting currency.
const invoiceAmounts = new Set([
  "Amount", "BaseAmount", "PriceAmount", "TaxableAmount", "LineExtensionAmount",
  "TaxExclusiveAmount", "TaxInclusiveAmount", "AllowanceTotalAmount", "ChargeTotalAmount",
  "PrepaidAmount", "PayableRoundingAmount", "PayableAmount",
]);

// BR-CL-03/04 are core rules. Apply them even outside the network profiles.
// UBL permits an accounting-currency TaxAmount. Only membership matters here.
// CII applies BR-CL-03 to TaxTotalAmount when currencyID is present.
export function currencyCodeRule(node: Node, cii: boolean, fail: Fail) {
  if (node.namespace !== (cii ? ram : CBC)) return;
  const header = node.local === (cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode");
  if (!header && (cii ? node.local !== "TaxTotalAmount" :
      node.local !== "TaxAmount" && !invoiceAmounts.has(node.local))) return;
  const code = header ? node.text : attr(node, "currencyID");
  if (cii && code === undefined) return;
  // XPath normalize-space only recognises XML whitespace.
  if (code && /^[ \t\r\n]*[A-Z]{3}[ \t\r\n]*$/.test(code) && CURRENCY_CODES_SET.has(code.trim())) return;
  fail(header ? "BR-CL-04" : "BR-CL-03", "BT-5",
    `The buyer cannot identify the currency on XML line ${node.line}. ${header ? node.local : "currencyID"} needs a listed ISO 4217 code.`,
    "Check the currency of the amount. Use its three-letter code in upper case, such as EUR for euros.", node);
}

function taxCurrencies(root: Node, cii: boolean, xr: boolean, fail: Fail) {
  const tx = one(root, rsm, "SupplyChainTradeTransaction");
  const settlement = cii ? one(tx, ram, "ApplicableHeaderTradeSettlement") : root;
  if (!settlement) return;
  const currency = value(settlement, cii ? ram : CBC, cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode");
  const accounting = value(settlement, cii ? ram : CBC, "TaxCurrencyCode");
  const totals = cii
    ? childrenNamed(settlement, ram, "SpecifiedTradeSettlementHeaderMonetarySummation")
      .flatMap(s => childrenNamed(s, ram, "TaxTotalAmount"))
    : childrenNamed(root, CAC, "TaxTotal");
  const taxAmounts = cii ? totals : totals.flatMap(t => childrenNamed(t, CBC, "TaxAmount"));
  // An absent currencyID satisfies neither XPath equality nor inequality.
  const primary = cii ? totals.filter(t => currency && attr(t, "currencyID") === currency)
    : totals.filter(t => one(t, CAC, "TaxSubtotal"));
  const secondary = cii ? totals.filter(t => attr(t, "currencyID") !== undefined && attr(t, "currencyID") !== currency)
    : totals.filter(t => !one(t, CAC, "TaxSubtotal"));
  // XRechnung permits an omitted CII invoice-currency VAT total.
  if (primary.length > 1 || (!primary.length && !(cii && xr)))
    fail("PEPPOL-EN16931-R053", "BT-110",
      cii ? "The VAT totals do not identify a single amount in the invoice currency."
        : "The invoice needs one VAT total with a breakdown.",
      cii ? "Check the VAT amount. Set currencyID to the invoice currency on just one TaxTotalAmount."
        : "Put all VAT subtotals in one TaxTotal group. Keep any accounting currency total separate.",
      primary[1] ?? totals[0]);
  if (secondary.length !== (accounting !== undefined ? 1 : 0))
    fail("PEPPOL-EN16931-R054", "BT-111",
      "The number of accounting currency VAT totals does not match the invoice settings.",
      accounting !== undefined ? "Include one additional VAT total in the accounting currency."
        : "Remove the additional VAT total or specify its accounting currency in TaxCurrencyCode.",
      secondary[1] ?? secondary[0]);
  if (accounting === undefined || (cii && xr && !primary.length)) return;
  const amounts = (code: string | undefined) => taxAmounts
    .filter(t => code && attr(t, "currencyID") === code)
    .map(t => Number(t.text));
  const invoice = amounts(currency), converted = amounts(accounting);
  // CII treats zero as nonnegative. In UBL zero can match either sign.
  const negative = (x: number) => cii ? x < 0 : x <= 0;
  const nonnegative = (x: number) => x >= 0;
  if (!(invoice.some(negative) && converted.some(negative)) &&
      !(invoice.some(nonnegative) && converted.some(nonnegative)))
    fail("PEPPOL-EN16931-R055", ["BT-110", "BT-111"],
      "The two VAT totals are missing a matching currency or have incompatible signs.",
      "Check both currencyID values against the invoice and accounting currencies. Keep the sign when converting VAT.",
      secondary[0] ?? primary[0]);
}

function reasonCodes(node: Node, cii: boolean, fail: Fail) {
  const flag = cii ? value(one(node, ram, "ChargeIndicator"), udt, "Indicator")
    : value(node, CBC, "ChargeIndicator");
  if (flag !== "true" && flag !== "false") return;
  const charge = flag === "true";
  const list = charge ? CHARGE_REASON_CODES_SET : ALLOWANCE_REASON_CODES_SET;
  for (const code of childrenNamed(node, cii ? ram : CBC, cii ? "ReasonCode" : "AllowanceChargeReasonCode")) {
    if (list.has(code.text.trim())) continue;
    const message = `The ${charge ? "charge" : "discount"} reason code on XML line ${code.line} is blank or unsupported.`;
    const fix = `Use a ${charge ? "UNCL 7161 charge" : "UNCL 5189 discount"} code. If no code fits, remove the code and describe the reason in words.`;
    // The normalized model drops empty strings, including a supplied blank code.
    if (!code.text.trim()) fail(charge ? "BR-CL-20" : "BR-CL-19", [], message, fix, code);
    fail(charge ? "PEPPOL-EN16931-CL003" : "PEPPOL-EN16931-CL002", [], message, fix, code);
  }
}

// OpenPeppol BIS 3.0.21 domestic rules apply to UBL only. The German flags use
// postal countries, even if VAT registration or delivery countries differ.
function domesticFields(root: Node, fail: Fail) {
  const seller = one(one(root, CAC, "AccountingSupplierParty"), CAC, "Party");
  const buyer = one(one(root, CAC, "AccountingCustomerParty"), CAC, "Party");
  function country(party: Node | undefined) {
    const address = one(party, CAC, "PostalAddress");
    return value(one(address, CAC, "Country"), CBC, "IdentificationCode")?.toUpperCase();
  }
  if (!seller || !buyer || country(seller) !== "DE" || country(buyer) !== "DE") return;
  // Each test is scoped to the supplied group. A buyer contact or endpoint
  // cannot stand in for the email on the seller's contact record.
  for (const contact of childrenNamed(seller, CAC, "Contact")) {
    if (!value(contact, CBC, "ElectronicMail"))
      fail("DE-R-007", "BT-43",
        "The seller contact needs an email address because both parties have German postal addresses.",
        "Add the seller’s contact email to Contact/ElectronicMail in the seller record and export again.",
        one(contact, CBC, "ElectronicMail") ?? contact);
  }
  for (const address of childrenNamed(buyer, CAC, "PostalAddress")) {
    if (!value(address, CBC, "PostalZone"))
      fail("DE-R-009", "BT-53",
        "The buyer’s postcode is required because both parties have German postal addresses.",
        "Add the buyer’s postcode to PostalAddress/PostalZone in the customer record and export again.",
        one(address, CBC, "PostalZone") ?? address);
  }
  for (const delivery of childrenNamed(root, CAC, "Delivery")) {
    for (const location of childrenNamed(delivery, CAC, "DeliveryLocation")) {
      for (const address of childrenNamed(location, CAC, "Address")) {
        if (!value(address, CBC, "CityName"))
          fail("DE-R-010", "BT-77",
            "The delivery address needs a city because the seller and buyer both have German addresses.",
            "Add the delivery city to CityName in DeliveryLocation/Address and export again.",
            one(address, CBC, "CityName") ?? address);
        if (childrenNamed(address, CBC, "PostalZone").some(postcode => postcode.text.trim())) continue;
        fail("DE-R-011", "BT-78",
          "The delivery address needs a postcode because the seller and buyer both have German addresses.",
          "Add the delivery postcode to PostalZone in DeliveryLocation/Address and export again.",
          one(address, CBC, "PostalZone") ?? address);
      }
    }
  }
}

// The invoice model assumes VAT, so inspect the supplied scheme before
// accepting a category. Registration schemes on parties can name other taxes.
function vatScheme(node: Node, parent: Node, cii: boolean, fail: Fail) {
  const line = parent.local === (cii ? "SpecifiedLineTradeSettlement" : "Item");
  const breakdown = parent.local === (cii ? "ApplicableHeaderTradeSettlement" : "TaxSubtotal");
  if (cii) {
    const type = one(node, ram, "TypeCode");
    // CEN CII-DT-037 requires a literal VAT. BR-CO-04 and BR-47 ignore case.
    if (type && type.text !== "VAT")
      fail("CII-DT-037", line ? "BT-151" : "BT-118",
        "This tax group needs the exact code VAT so the buyer can identify the tax.",
        "Check the tax in the source invoice. Use VAT in TypeCode only for value added tax.", type);
    if (node.local !== "ApplicableTradeTax" || (!line && !breakdown) || type?.text.toUpperCase() === "VAT") return;
    fail(line ? "BR-CO-04" : "BR-47", line ? "BT-151" : "BT-118",
      "The VAT category has no matching VAT tax type.",
      "Check the tax category and use TypeCode VAT for value added tax.", type ?? node);
    return;
  }
  if (!(line && node.local === "ClassifiedTaxCategory") && !(breakdown && node.local === "TaxCategory")) return;
  const scheme = one(node, CAC, "TaxScheme");
  const id = one(scheme, CBC, "ID");
  if (id?.text.trim().toUpperCase() === "VAT") return;
  fail(line ? "BR-CO-04" : "BR-47", line ? "BT-151" : "BT-118",
    "The buyer cannot identify the VAT category because the tax scheme is missing or differs from VAT.",
    "Check the tax in your invoice. Use VAT in TaxScheme/ID only for value added tax.", id ?? scheme ?? node);
}

export function sourceRules(inv: InvoiceInput, root: Node, xr: boolean, fail: Fail) {
  const cii = root.namespace === rsm;
  const huf = inv.currency === "HUF";
  taxCurrencies(root, cii, xr, fail);
  if (!cii && !xr) domesticFields(root, fail);
  const currency = value(root, CBC, "DocumentCurrencyCode");
  if (xr && !cii) totals(root, false, fail);
  let means: string | undefined, info: string | undefined;
  return (node:Node, parent:Node) => {
    const {namespace:ns,local} = node;
    if (cii ? ns === ram && local.endsWith("TradeTax") :
      ns === CAC && (local === "ClassifiedTaxCategory" || local === "TaxCategory"))
      vatScheme(node, parent, cii, fail);
    // XRechnung 3.0.2 uses XPath name(), not local-name(), for this one
    // exception. Alternate prefixes are valid XML but fail at this receiver.
    const delivery = cii && ns === ram && local === "ApplicableHeaderTradeDelivery";
    const exempt = cii ? delivery && node.qname === "ram:ApplicableHeaderTradeDelivery" :
      xr && ns === CBC && local === "ID" && parent.namespace === CAC && parent.local === "OrderReference";
    // OpenPeppol BIS 3.0.21 has R008 for UBL only. XRechnung 3 also
    // applies it to CII. Required fields still have individual rules.
    if ((xr || !cii) && !exempt && !node.children.length && !/[^ \t\r\n]/.test(node.text))
      fail("PEPPOL-EN16931-R008", [], delivery
        ? `KoSIT checks the exact prefix on the empty delivery group at XML line ${node.line}.`
        : `An XML element on line ${node.line} is empty.`, delivery
        ? "Use ram:ApplicableHeaderTradeDelivery in the export template. Bind ram to the same namespace as the current delivery group and check again."
        : "Fill in the field in the source record. If it is optional, omit the entire element when exporting.");
    // R130 compares each gross and net price unit with the quantity
    // billed on that same line, independently of code-list membership.
    if (cii && ns === ram && local === "IncludedSupplyChainTradeLineItem") {
      const units = new Set(childrenNamed(node, ram, "SpecifiedLineTradeDelivery")
        .flatMap(d => childrenNamed(d, ram, "BilledQuantity").map(q => attr(q, "unitCode"))));
      for (const agreement of childrenNamed(node, ram, "SpecifiedLineTradeAgreement")) {
        for (const price of agreement.children) {
          if (price.namespace !== ram || (price.local !== "NetPriceProductTradePrice" && price.local !== "GrossPriceProductTradePrice")) continue;
          for (const basis of childrenNamed(price, ram, "BasisQuantity")) {
            const unit = attr(basis, "unitCode");
            if (unit !== undefined && !units.has(unit))
              fail("PEPPOL-EN16931-R130", "BT-150",
                `The price unit on XML line ${basis.line} does not match the billed quantity unit.`,
                "Check the price and billed quantity on this line. Use the same unitCode on BasisQuantity and BilledQuantity.", basis);
          }
        }
      }
    }
    // CEN CII-DT-021/022 cover every RAM *ReferencedDocument, including
    // orders and contracts. Only a supporting document can carry these fields.
    if (cii && ns === ram && local.endsWith("ReferencedDocument") &&
        !(local === "AdditionalReferencedDocument" && one(node,ram,"TypeCode")?.text === "916")) {
      if (one(node,ram,"Name"))
        fail("CII-DT-021","BT-123",`Only a supporting document can have a Name in the reference at XML line ${node.line}.`,
          "For a supporting document, use AdditionalReferencedDocument with TypeCode 916. Otherwise omit Name from this reference.");
      if (one(node,ram,"AttachmentBinaryObject"))
        fail("CII-DT-022","BT-125",`The reference at XML line ${node.line} cannot carry an attachment without a supporting document type.`,
          "Put the attachment in AdditionalReferencedDocument with TypeCode 916 in the invoice header.");
    }
    if (!cii && ns === CAC && local === "PartyTaxScheme" &&
        (!one(node,CBC,"CompanyID") || !one(one(node,CAC,"TaxScheme"),CBC,"ID")))
      fail("UBL-SR-53", [], `The tax registration on XML line ${node.line} is incomplete.`,
        "Include CompanyID and the tax scheme ID. Remove the group if the registration does not apply.", node);
    if (cii && ns === ram && local === "BillingSpecifiedPeriod") {
      const start = one(node,ram,"StartDateTime"), end = one(node,ram,"EndDateTime");
      if (start && end && (attrIfDate(start) !== "102" || attrIfDate(end) !== "102")) {
        const line = parent.local === "SpecifiedLineTradeSettlement";
        fail(line ? "BR-30" : "BR-29", line ? "BG-26" : "BG-14",
          `The period on XML line ${node.line} cannot be compared because its date format is missing or invalid.`,
          "Use YYYYMMDD and format 102 on both DateTimeString elements.", node);
      }
    }
    if (!xr) {
      if (!cii && ns === CBC &&
          (invoiceAmounts.has(local) || (local === "TaxAmount" && parent.namespace === CAC &&
            (parent.local === "TaxSubtotal" || (parent.local === "TaxTotal" && one(parent,CAC,"TaxSubtotal"))))) &&
          (!currency || attr(node, "currencyID") !== currency))
        fail("PEPPOL-EN16931-R051", "BT-5", `The amount on XML line ${node.line} needs the invoice currency.`,
          "Check the amount in the source invoice. Convert it if necessary before setting currencyID to DocumentCurrencyCode.", node);
      if (cii && ns === udt && local === "DateTimeString" &&
          (attr(node, "format")?.trim() !== "102" || !/^20[0-9]{6}$/.test(node.text)))
        fail("PEPPOL-EN16931-F001", [], `The CII date on XML line ${node.line} does not match the Peppol format.`,
          'Use eight digits in YYYYMMDD order with format="102". Peppol CII accepts years 2000 through 2099.', node);
      if (cii ? ns === ram && local === "SpecifiedTradeAllowanceCharge" : ns === CAC && local === "AllowanceCharge")
        reasonCodes(node, cii, fail);
    }
    // CEN UBL-SR-26 applies to each payment group across both profiles.
    if (!cii && ns === CAC && local === "PaymentMeans") {
      const second = childrenNamed(node, CBC, "PaymentID")[1];
      if (second)
        fail("UBL-SR-26", "BT-83",
          "This payment instruction lists more than one reference. The buyer needs a single reference to match the payment.",
          "Check the payment instructions and keep at most one PaymentID in each PaymentMeans group. Export again.", second);
    }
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
        case "TaxRepresentativeParty":
          if (!childrenNamed(node,CAC,"PartyTaxScheme").some(s=>value(one(s,CAC,"TaxScheme"),CBC,"ID")?.toUpperCase()==="VAT" && one(s,CBC,"CompanyID")))
            fail("BR-56","BT-63","The tax representative has no VAT registration under the VAT scheme.",
              "Enter the representative’s VAT number and set the tax scheme to VAT.");
          break;
        case "TaxCategory":
          if (parent.local === "TaxSubtotal") singleton("TaxExemptionReason","UBL-SR-32","BT-120");
          break;
        case "PaymentMeans":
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
        if (one(node,ram,"URIID") && code!=="916")
          fail("CII-DT-015","BT-124","A link must refer to a supporting document.","Use TypeCode 916 for the supporting document link.");
        if (code && !["50","130","916"].includes(code))
          fail("CII-DT-018","BT-122","The document reference type is unsupported.",
            "Use 50 for a tender or lot, 130 for an invoiced object or 916 for a supporting document.");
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
