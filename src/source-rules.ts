import { documentKindOf } from "./document-type.js";
import { compareAmounts, type AmountPair } from "./amount-correction.js";
/**
 * Constraints whose proof is in the XML, not in a normalized InvoiceInput.
 * Reference: EN16931 UBL/CII syntax bindings and XRechnung 3.0.2 Schematron.
 * Inspect each element in its own context. In particular, a valid first
 * payment, invoice line or allowance cannot vouch for later siblings.
 */
import { ALLOWANCE_REASON_CODES_SET, CHARGE_REASON_CODES_SET, CURRENCY_CODES_SET } from "./codelists/index.js";
import { trimXmlSpace } from "./xml-reader.js";
import { adjustmentMatches, sourceLines } from "./line-arithmetic.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { attr, childrenNamed, firstChild, type XmlElement as Node } from "./xml-parse.js";
import type { AmountCorrection, BusinessTerm, InvoiceInput } from "./types.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, udt, rsm } = CII_NAMESPACES;
const one = (n: Node | undefined, ns: string, name: string) => n && firstChild(n, ns, name);
const value = (n: Node | undefined, ns: string, name: string) => one(n, ns, name)?.text.trim();
const isTransfer = (code: string | undefined) => code === "30" || code === "58";
const isLine = (n: Node) => n.namespace === CAC && (n.local === "InvoiceLine" || n.local === "CreditNoteLine");
type Fail = (rule:string, field:BusinessTerm | BusinessTerm[], message:string, fix:string, node?:Node, correction?:AmountCorrection) => void;

// XPath compares VAT groups using xs:decimal. A binary float can merge
// distinct rates, even when both lie within the usual 0–100 range.
export function sourceVatRates(inv: InvoiceInput, root: Node) {
  const rates = new Map<object, string>();
  const cii = root.namespace === rsm;
  const record = (item: object | undefined, rate: number | undefined, tax?: Node) => {
    if (!item || rate === undefined) return;
    const raw = cii ? value(tax, ram, "RateApplicablePercent") : value(tax, CBC, "Percent");
    if (!raw || Number(raw) !== rate) return;
    const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(raw);
    if (!match || !(match[2] || match[3])) return;
    const whole = match[2]!.replace(/^0+/, "") || "0";
    const fraction = match[3] ?? "";
    let end = fraction.length;
    while (end && fraction[end - 1] === "0") end--;
    const sign = match[1] === "-" && (whole !== "0" || end) ? "-" : "";
    rates.set(item, sign + whole + (end ? "." + fraction.slice(0, end) : ""));
  };
  const lines = sourceLines(root);
  if (lines.length === inv.lines.length) lines.forEach((node, i) => {
    const line = inv.lines[i];
    record(line, line?.vatRate, cii
      ? one(one(node, ram, "SpecifiedLineTradeSettlement"), ram, "ApplicableTradeTax")
      : one(one(node, CAC, "Item"), CAC, "ClassifiedTaxCategory"));
  });
  const header = cii ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement") : root;
  if (!header) return rates;
  const taxes = cii ? childrenNamed(header, ram, "ApplicableTradeTax")
    : childrenNamed(header, CAC, "TaxTotal").flatMap(n => childrenNamed(n, CAC, "TaxSubtotal"));
  const stated = inv.declaredTotals?.subtotals;
  if (stated && taxes.length === stated.length) taxes.forEach((node, i) =>
    record(stated[i], stated[i]?.rate, cii ? node : one(node, CAC, "TaxCategory")));
  let charges = 0, allowances = 0;
  for (const node of childrenNamed(header, cii ? ram : CAC, cii ? "SpecifiedTradeAllowanceCharge" : "AllowanceCharge")) {
    const flag = cii ? value(one(node, ram, "ChargeIndicator"), udt, "Indicator") : value(node, CBC, "ChargeIndicator");
    const entry = flag === "true" || flag === "1" ? inv.charges?.[charges++] : inv.allowances?.[allowances++];
    record(entry, entry?.vatRate, cii ? one(node, ram, "CategoryTradeTax") : one(node, CAC, "TaxCategory"));
  }
  return rates;
}

function adjustment(n: Node, line: boolean, cii: boolean, huf: boolean, fail: Fail, currency: string) {
  const ns = cii ? ram : CBC;
  const amount = value(n, ns, cii ? "ActualAmount" : "Amount");
  const base = value(n, ns, cii ? "BasisAmount" : "BaseAmount");
  const rate = value(n, ns, cii ? "CalculationPercent" : "MultiplierFactorNumeric");
  const flag = cii ? value(one(n, ram, "ChargeIndicator"), udt, "Indicator") : value(n, CBC, "ChargeIndicator");
  const charge = flag === "true" || flag === "1";
  const scope = line ? "line" : "invoice";
  const name = charge ? "charge" : "allowance";
  const field: BusinessTerm = line ? charge ? "BG-28" : "BG-27" : charge ? "BG-21" : "BG-20";
  // CII checks presence on the actual group in document-rules, including plain EN 16931.
  if (!cii && !amount)
    fail(line ? charge ? "BR-43" : "BR-41" : charge ? "BR-36" : "BR-31", field,
      `The ${scope} ${name} on XML line ${n.line} has no amount.`,
      "Enter the adjustment amount in the source invoice and export it again.");
  if (rate && !base)
    fail("PEPPOL-EN16931-R041",field,`The ${scope} ${name} on XML line ${n.line} gives a percentage without a base amount.`,
      "Enter the amount the percentage applies to, or omit the percentage for a flat amount.");
  if (base && !rate)
    fail("PEPPOL-EN16931-R042",field,`The ${scope} ${name} on XML line ${n.line} gives a base amount without a percentage.`,
      "Enter the percentage, or omit the base for a flat amount.");
  let pair: AmountPair | undefined;
  if (base && rate && !adjustmentMatches(amount ?? "0",base,rate,huf,value => { pair = value; })) {
    const bt = line ? charge ? "BT-141" : "BT-136" : charge ? "BT-99" : "BT-92";
    fail("PEPPOL-EN16931-R040",field,`The ${scope} ${name} on XML line ${n.line} does not match its percentage and base amount.`,
      "Check the base and rate in the source invoice. Recalculate the adjustment as base × percentage ÷ 100 before exporting.",
      n, amount ? compareAmounts(currency, bt, pair).correction : undefined);
  }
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

export function documentAdjustmentTotals(n: Node, cii: boolean, fail: Fail) {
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

// Compare the XML groups directly. InvoiceInput carries only the first
// instruction, so its account cannot satisfy another transfer on this invoice.
function paymentGroups(root: Node, xr: boolean, domestic: boolean, fail: Fail) {
  const cii = root.namespace === rsm;
  const header = cii
    ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement")
    : root;
  if (!header) return;
  const groups = cii ? childrenNamed(header, ram, "SpecifiedTradeSettlementPaymentMeans")
    : childrenNamed(header, CAC, "PaymentMeans");
  if (domestic && !groups.length)
    fail("DE-R-001", "BG-16", "This German domestic invoice has no payment instructions.",
      "Check the agreed payment method and add a PaymentMeans group to the export.", header);

  const mandates = !cii && (domestic || xr) ? groups.flatMap(g => childrenNamed(g, CAC, "PaymentMandate")) : [];
  if (mandates.length) {
    const seller = one(one(root, CAC, "AccountingSupplierParty"), CAC, "Party");
    const creditor = [seller, one(root, CAC, "PayeeParty")].some(party => party &&
      childrenNamed(party, CAC, "PartyIdentification").some(id =>
        childrenNamed(id, CBC, "ID").some(n => attr(n, "schemeID") === "SEPA")));
    if (!creditor)
      fail(xr ? "BR-DE-30" : "DE-R-030", "BT-90", "The debit mandate has no SEPA creditor identifier.",
        "Confirm the creditor identifier and add it to the seller or payee PartyIdentification with schemeID SEPA.", mandates[0]);
    if (!mandates.some(m => one(one(m, CAC, "PayerFinancialAccount"), CBC, "ID")))
      fail(xr ? "BR-DE-31" : "DE-R-031", "BT-91", "The debit mandate does not identify the account to debit.",
        "Check the signed mandate and add the payer account ID to PaymentMandate/PayerFinancialAccount.", mandates[0]);
  }

  const terms = cii ? childrenNamed(header, ram, "SpecifiedTradePaymentTerms") : [];
  const mandateID = terms.some(t => one(t, ram, "DirectDebitMandateID"));
  const creditorID = cii && !!one(header, ram, "CreditorReferenceID");
  const debitHeader = mandateID || creditorID;
  if (cii && xr) {
    // XRechnung evaluates the three parts of the debit group across the
    // settlement. A creditor or payer ID on its own is also incomplete.
    const payerID = groups.some(g => one(one(g, ram, "PayerPartyDebtorFinancialAccount"), ram, "IBANID"));
    if (debitHeader || payerID) {
      if (!creditorID || !(mandateID || payerID))
        fail("BR-DE-30", "BT-90", "The debit details do not link a creditor to a mandate or payer account.",
          "Verify the mandate, creditor identifier and payer account. Include CreditorReferenceID in the settlement.", header);
      if (!payerID || !debitHeader)
        fail("BR-DE-31", "BT-91", "The debit details do not link a payer account to a mandate or creditor.",
          "Check the signed mandate. Include the payer IBAN in PayerPartyDebtorFinancialAccount and confirm the creditor.", header);
    }
  }
  if (cii) {
    const duplicate = childrenNamed(header, ram, "PaymentReference")[1];
    if (duplicate)
      fail("CII-SR-469", "BT-83", "The buyer needs one payment reference to match the transfer. The invoice lists more than one.",
        "Check the agreed reference and keep at most one PaymentReference in ApplicableHeaderTradeSettlement.", duplicate);
  }
  let means: string | undefined, info: string | undefined;
  for (const [index, group] of groups.entries()) {
    const code = cii ? value(group, ram, "TypeCode") : value(group, CBC, "PaymentMeansCode");
    const transfer = isTransfer(code);
    const account = cii ? one(group, ram, "PayeePartyCreditorFinancialAccount") : one(group, CAC, "PayeeFinancialAccount");
    if (cii) {
      if (!code)
        fail("BR-49", "BT-81", "The payment instructions lack a payment method.",
          "Select the payment method and export its TypeCode.", group);
      if (code && means && code !== means)
        fail("CII-SR-467", "BT-81", "The payment instructions specify different methods.",
          "Use the same payment means code for each account.", group);
      means ??= code;
      for (const entry of childrenNamed(group, ram, "Information")) {
        // XPath normalize-space uses XML whitespace only.
        const detail = entry.text.replace(/[ \t\r\n]+/g, " ").replace(/^ | $/g, "");
        info ??= detail;
        if (detail !== info) {
          fail("CII-SR-468", "BT-82", "The payment instructions describe different methods.",
            "Use the same payment method description for each account.", entry);
          break;
        }
      }
      const iban = one(account, ram, "IBANID"), local = one(account, ram, "ProprietaryID");
      if (transfer && account && !iban && !local)
        fail("BR-61", "BT-84", "This credit transfer account has no payee identifier.",
          "Check the payee account and include its IBANID or ProprietaryID.", account);
      if (transfer && !iban && !local)
        fail("CII-SR-470", "BT-84", "This transfer does not identify the account that should receive payment.",
          "Verify the payee account and include IBANID or ProprietaryID in this instruction’s PayeePartyCreditorFinancialAccount.", group);
      if (transfer && account && !iban?.text.trim() && !local?.text.trim())
        fail("BR-50", "BT-84", "The credit transfer account has no identifier.",
          "Use the payee’s IBAN or local account ID.", account);
    } else {
      const duplicate = childrenNamed(group, CBC, "PaymentID")[1];
      if (duplicate)
        fail("UBL-SR-26", "BT-83", "This payment instruction lists more than one reference. The buyer needs a single reference to match the payment.",
          "Check the payment instructions and keep at most one PaymentID in each PaymentMeans group. Export again.", duplicate);
      if (transfer && !one(account, CBC, "ID"))
        fail("BR-61", "BT-84", "This credit transfer has no payee account number.",
          "Verify the payee account and enter its ID for this transfer.", group);
      if (transfer && account && !value(account, CBC, "ID"))
        fail("BR-50", "BT-84", "The credit transfer account has no identifier.",
          "Verify the payee account and include its ID in PayeeFinancialAccount.", account);
    }

    const mandate = cii ? mandateID : !!one(one(group, CAC, "PaymentMandate"), CBC, "ID");
    if ((xr || index) && (code === "49" || code === "59") && !mandate)
      fail("PEPPOL-EN16931-R061", "BT-89", "The buyer cannot match this direct debit to a mandate.",
        "Verify the mandate reference and include it in the payment instructions.", group);

    // The XRechnung and German domestic rules test the XML groups
    // themselves, even when a required child of a group is absent.
    if (!domestic && !xr) continue;
    const card = cii ? one(group, ram, "ApplicableTradeSettlementFinancialCard") : one(group, CAC, "CardAccount");
    const debit = cii ? debitHeader || one(one(group, ram, "PayerPartyDebtorFinancialAccount"), ram, "IBANID")
      : one(group, CAC, "PaymentMandate");
    const conflict = "Check the agreed payment method. Remove unrelated payment details from this instruction.";
    if (transfer) {
      if (!account) fail(xr ? "BR-DE-23-a" : "DE-R-023-1", "BG-17", "The credit transfer has no receiving account.",
        "Verify the account with the payee and include it in this transfer.", group);
      if (card || debit) fail(xr ? "BR-DE-23-b" : "DE-R-023-2", "BT-81",
        "The transfer instruction also includes card or debit details.", conflict, group);
    } else if (code === "48" || code === "54" || code === "55") {
      if (!card) fail(xr ? "BR-DE-24-a" : "DE-R-024-1", "BG-18", "The selected card payment has no card details.",
        "Check the payment method. For card payments include the masked card details.", group);
      if (account || debit) fail(xr ? "BR-DE-24-b" : "DE-R-024-2", "BT-81",
        "The card instruction also includes transfer or debit details.", conflict, group);
    } else if (code === "59") {
      if (!debit) fail(xr ? "BR-DE-25-a" : "DE-R-025-1", "BG-19", "The direct debit has no mandate details.",
        "Confirm the signed mandate and include its details with this debit.", group);
      if (account || card || (cii && (one(group, ram, "PayeeSpecifiedCreditorFinancialInstitution") ||
          one(group, ram, "PayerSpecifiedDebtorFinancialInstitution"))))
        fail(xr ? "BR-DE-25-b" : "DE-R-025-2", "BT-81",
          "The debit instruction also includes transfer or card details.", conflict, group);
    }
  }
}

// Peppol BIS 3.0.21 gates Italy by supplierCountry. Unlike the Dutch
// checks, a VAT prefix can take priority over the seller's postal country.
export function italianSellerFields(inv: InvoiceInput, root: Node | undefined, syntax: "ubl" | "cii" | undefined, fail: Fail) {
  const country = (s?: string) => typeof s === "string" ? trimXmlSpace(s).toUpperCase() : "";
  const prefix = (s?: string) => typeof s === "string" ? s.slice(0, 2) : "";
  function registration(id: string, node?: Node) {
    if (!/^[A-Z0-9]{11,16}$/.test(trimXmlSpace(id)))
      fail("IT-R-001", "BT-32", "The Italian seller’s tax registration number has an unexpected format.",
        "Confirm the number with the seller. Use 11 to 16 uppercase letters or digits without spaces.", node);
  }
  function address(street: boolean, city: boolean, postal: boolean, node?: Node) {
    if (!street) fail("IT-R-002", "BT-35", "Peppol requires the Italian seller’s street address.",
      "Add the street and building number to the first line of the seller’s address.", node);
    if (!city) fail("IT-R-003", "BT-37", "Peppol requires the Italian seller’s city.",
      "Add the city to the seller’s postal address and export the invoice again.", node);
    if (!postal) fail("IT-R-004", "BT-38", "Peppol requires the Italian seller’s postcode.",
      "Confirm the postcode with the seller and add it to the seller’s postal address.", node);
  }
  if (!root) {
    const seller = inv.seller;
    if (!seller) return;
    const location = seller.address;
    const postal = location?.countryCode;
    const ubl = prefix(seller.vatId) || prefix(inv.taxRepresentative?.vatId) || postal;
    // CII emits VA, while this release's match explicitly asks for VAT.
    // Without a target syntax, require agreement between both bindings.
    if (syntax !== "cii" && country(ubl) !== "IT") return;
    if (syntax !== "ubl" && country(postal) !== "IT") return;
    if (typeof seller.taxRegistrationId === "string" && seller.taxRegistrationId)
      registration(seller.taxRegistrationId);
    address(location?.line1 != null, location?.city != null,
      syntax === "cii" ? !!location?.postalCode : location?.postalCode != null);
    return;
  }
  const cii = root.namespace === rsm;
  const agreement = one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeAgreement");
  const seller = cii ? one(agreement, ram, "SellerTradeParty") : one(one(root, CAC, "AccountingSupplierParty"), CAC, "Party");
  if (!seller) return;
  const representative = cii ? one(agreement, ram, "SellerTaxRepresentativeTradeParty") : one(root, CAC, "TaxRepresentativeParty");
  const groups = (party: Node) => cii ? childrenNamed(party, ram, "SpecifiedTaxRegistration") : childrenNamed(party, CAC, "PartyTaxScheme");
  const taxID = (group: Node) => cii ? one(group, ram, "ID") : one(group, CBC, "CompanyID");
  const scheme = (group: Node) => {
    const id = taxID(group);
    return cii ? id && attr(id, "schemeID") : one(one(group, CAC, "TaxScheme"), CBC, "ID")?.text;
  };
  const vat = (party?: Node) => {
    const group = party && groups(party).find(g => scheme(g) === "VAT");
    return group ? prefix(taxID(group)?.text) : "";
  };
  const locations = cii ? childrenNamed(seller, ram, "PostalTradeAddress") : childrenNamed(seller, CAC, "PostalAddress");
  const postal = cii ? one(locations[0], ram, "CountryID") : one(one(locations[0], CAC, "Country"), CBC, "IdentificationCode");
  if (country(vat(seller) || vat(representative) || postal?.text) !== "IT") return;
  for (const group of groups(seller)) {
    const id = taxID(group);
    const code = trimXmlSpace(scheme(group) ?? "");
    if (cii ? !id || code === "FC" : code !== "VAT") registration(id?.text ?? "", id ?? group);
  }
  // The assertions check element presence. Empty UBL elements have their
  // own R008 diagnostic. A second address line cannot supply BT-35.
  const has = (ubl: string, other: string) => locations.some(a => cii ? one(a, ram, other) : one(a, CBC, ubl));
  address(has("StreetName","LineOne"), has("CityName","CityName"), has("PostalZone","PostcodeCode"), locations[0] ?? seller);
}

// Use postal countries, not VAT prefixes. The Dutch rules apply to Peppol
// billing, with separate UBL and CII tests for the direction of payment.
export function dutchSellerFields(inv: InvoiceInput, root: Node | undefined, fail: Fail,
  syntax?: "ubl" | "cii", payable?: number) {
  const dutch = (code?: string) => typeof code === "string" && trimXmlSpace(code).toUpperCase() === "NL";
  if (!dutch(inv.seller?.address?.countryCode)) return;
  const domestic = dutch(inv.buyer?.address?.countryCode);
  const representative = dutch(inv.taxRepresentative?.address?.countryCode);
  const cii = root ? root.namespace === rsm : syntax === "cii";
  const credit = cii ? ["81","83","381","396","532"].includes(inv.invoiceTypeCode ?? "") :
    root ? root.local === "CreditNote" : documentKindOf(inv.invoiceTypeCode) === "credit-note";
  function address(role: "seller" | "buyer" | "tax representative", node?: Node) {
    const [code, fields] = role === "seller" ? ["NL-R-002", ["BT-35","BT-37","BT-38"]] as const :
      role === "buyer" ? ["NL-R-004", ["BT-50","BT-52","BT-53"]] as const :
      ["NL-R-006", ["BT-64","BT-66","BT-67"]] as const;
    fail(code, [...fields], "The Dutch " + role + "’s postal address is incomplete.",
      "Check the " + role + "’s address. Include the street, city and postcode in the export, then check it again.", node);
  }
  function legal(buyer: boolean, id: string, scheme?: string, node?: Node) {
    if (!/[^ \t\r\n]/.test(id) || !/(?:^| )(?:0106|0190)(?: |$)/.test(scheme ?? "")) {
      const role = buyer ? "buyer" : "seller";
      fail(buyer ? "NL-R-005" : "NL-R-003", buyer ? "BT-47" : "BT-30",
        "Peppol cannot identify the Dutch " + role + " from this legal registration.",
        "Confirm the registration with the " + role + ". Enter the KVK number with scheme 0106 or the OIN with scheme 0190, then export again.", node);
    }
  }
  function missingInvoice(node?: Node) {
    fail("NL-R-001", "BT-25", "The buyer cannot match this credit note to the original invoice.",
      "Add the original invoice number to the credit note’s invoice reference, then export again.", node);
  }
  function missingOrder(node?: Node) {
    fail("NL-R-009", ["BT-13", "BT-132"], "The buyer cannot match this order line without the purchase order number.",
      "Add the buyer’s purchase order number to the invoice header. A buyer reference alone does not identify the order.", node);
  }
  function requirePayment(amount: number | undefined, node?: Node) {
    // CII NL-R-007 tests 381 specifically, unlike the five codes in NL-R-001.
    if (amount !== undefined && ((cii ? inv.invoiceTypeCode === "381" : credit) ? amount < 0 : amount > 0))
      fail("NL-R-007", "BT-81", "The buyer needs payment instructions for the amount due.",
        "Add the agreed payment method to the invoice or credit note, then export again.", node);
  }
  function paymentCode(code?: string, node?: Node) {
    if (domestic && !["30","48","49","57","58","59"].includes(code ?? ""))
      fail("NL-R-008", "BT-81", "Peppol does not accept this payment method between Dutch parties.",
        "Confirm the agreed method. Use its matching code from 30, 48, 49, 57, 58 or 59, then check the export again.", node);
  }
  if (!root) {
    function checkParty(role: "seller" | "buyer" | "tax representative", party?: InvoiceInput["seller"] | InvoiceInput["taxRepresentative"]) {
      const a = party?.address;
      if (a && (!a.line1 || !a.city || !a.postalCode)) address(role);
      if (party && "legalRegistrationId" in party && party.legalRegistrationId)
        legal(role === "buyer", party.legalRegistrationId, party.legalRegistrationSchemeId);
    }
    checkParty("seller", inv.seller);
    if (domestic) checkParty("buyer", inv.buyer);
    if (representative) checkParty("tax representative", inv.taxRepresentative);
    if (credit && !(Array.isArray(inv.precedingInvoices) && inv.precedingInvoices.some(ref => ref?.invoiceNumber))) missingInvoice();
    if (!inv.payment) requirePayment(payable);
    else paymentCode(inv.payment.meansCode);
    if (!inv.orderReference && Array.isArray(inv.lines) && inv.lines.some(line => line?.orderLineReference)) missingOrder();
    return;
  }
  const ns = cii ? ram : CAC;
  const basic = cii ? ram : CBC;
  const transaction = cii ? one(root, rsm, "SupplyChainTradeTransaction") : root;
  const header = cii ? one(transaction, ram, "ApplicableHeaderTradeAgreement") : root;
  const settlement = cii ? one(transaction, ram, "ApplicableHeaderTradeSettlement") : root;
  function checkSourceParty(role: "seller" | "buyer" | "tax representative", party?: Node) {
    if (!party) return;
    for (const a of childrenNamed(party, ns, cii ? "PostalTradeAddress" : "PostalAddress"))
      if (!one(a, basic, cii ? "LineOne" : "StreetName") || !one(a, basic, "CityName") || !one(a, basic, cii ? "PostcodeCode" : "PostalZone"))
        address(role, a);
    if (role === "tax representative") return;
    for (const org of childrenNamed(party, ns, cii ? "SpecifiedLegalOrganization" : "PartyLegalEntity"))
      for (const id of childrenNamed(org, basic, cii ? "ID" : "CompanyID"))
        legal(role === "buyer", id.text, attr(id, "schemeID"), id);
  }
  checkSourceParty("seller", cii ? one(header, ram, "SellerTradeParty") : one(one(root,CAC,"AccountingSupplierParty"), CAC, "Party"));
  if (domestic) checkSourceParty("buyer", cii ? one(header, ram, "BuyerTradeParty") : one(one(root,CAC,"AccountingCustomerParty"), CAC, "Party"));
  if (representative) checkSourceParty("tax representative", one(header, ns, cii ? "SellerTaxRepresentativeTradeParty" : "TaxRepresentativeParty"));
  if (settlement) {
    if (credit && !(cii
      ? childrenNamed(settlement, ram, "InvoiceReferencedDocument").some(ref => one(ref,ram,"IssuerAssignedID"))
      : childrenNamed(root, CAC, "BillingReference").some(ref => one(one(ref,CAC,"InvoiceDocumentReference"),CBC,"ID"))))
      missingInvoice(cii ? one(root,rsm,"ExchangedDocument") : one(root,CBC,"CreditNoteTypeCode"));
    const payments = childrenNamed(settlement, ns, cii ? "SpecifiedTradeSettlementPaymentMeans" : "PaymentMeans");
    for (const payment of payments) paymentCode(value(payment,basic,cii ? "TypeCode" : "PaymentMeansCode"), payment);
    if (!payments.length)
      for (const total of childrenNamed(settlement, ns, cii ? "SpecifiedTradeSettlementHeaderMonetarySummation" : "LegalMonetaryTotal"))
        requirePayment(Number(value(total,basic,cii ? "DuePayableAmount" : "PayableAmount")), total);
  }
  if (cii) {
    if (!transaction || (header && childrenNamed(header, ram, "BuyerOrderReferencedDocument").some(ref => one(ref, ram, "IssuerAssignedID")))) return;
    for (const line of childrenNamed(transaction, ram, "IncludedSupplyChainTradeLineItem"))
      for (const agreement of childrenNamed(line, ram, "SpecifiedLineTradeAgreement"))
        for (const ref of childrenNamed(agreement, ram, "BuyerOrderReferencedDocument"))
          for (const id of childrenNamed(ref, ram, "LineID")) missingOrder(id);
  } else {
    if (childrenNamed(root, CAC, "OrderReference").some(ref => one(ref, CBC, "ID"))) return;
    for (const line of root.children.filter(isLine))
      for (const ref of childrenNamed(line, CAC, "OrderLineReference"))
        for (const id of childrenNamed(ref, CBC, "LineID")) missingOrder(id);
  }
}

// OpenPeppol BIS 3.0.21 domestic rules apply to UBL only. The German flags use
// postal countries, even if VAT registration or delivery countries differ.
function domesticFields(root: Node, fail: Fail) {
  const seller = one(one(root, CAC, "AccountingSupplierParty"), CAC, "Party");
  const buyer = one(one(root, CAC, "AccountingCustomerParty"), CAC, "Party");
  function country(party: Node | undefined) {
    const address = one(party, CAC, "PostalAddress");
    const code = one(one(address, CAC, "Country"), CBC, "IdentificationCode");
    return code?.text.replace(/[ \t\r\n]+/g, " ").replace(/^ | $/g, "").toUpperCase();
  }
  if (!seller || !buyer || country(seller) !== "DE" || country(buyer) !== "DE") return false;
  // Each group is independent. In particular, a buyer contact cannot
  // supply the seller's details. A missing group gets one actionable finding.
  function required(group: Node, name: string, rule: string, term: BusinessTerm, label: string, fix: string) {
    // XPath tests for any child with nonempty normalize-space(). Only
    // ordinary XML whitespace collapses. Syntax and format checks are separate.
    const fields = childrenNamed(group, CBC, name);
    if (fields.some(field => /[^ \t\r\n]/.test(field.text))) return;
    fail(rule, term, label + " is required because both parties have German postal addresses.",
      fix + " and export again.", fields[0] ?? group);
  }
  required(root, "BuyerReference", "DE-R-015", "BT-10", "The buyer reference",
    "Ask the buyer for their reference. Add it to BuyerReference even if you have an order number");
  for (const total of childrenNamed(root, CAC, "TaxTotal")) {
    for (const subtotal of childrenNamed(total, CAC, "TaxSubtotal")) {
      const categories = childrenNamed(subtotal, CAC, "TaxCategory");
      if (!categories.some(cat => childrenNamed(cat, CBC, "Percent").some(rate => /[^ \t\r\n]/.test(rate.text))))
        fail("DE-R-014", "BT-119",
          "Each VAT breakdown needs a rate when both parties have German postal addresses.",
          "Check this category’s rate in your tax records. Include it in TaxCategory/Percent, even if it is zero.",
          one(categories[0], CBC, "Percent") ?? categories[0] ?? subtotal);
    }
  }
  const registered = childrenNamed(seller, CAC, "PartyTaxScheme").some(scheme =>
    childrenNamed(scheme, CBC, "CompanyID").some(id => /[^ \t\r\n]/.test(id.text)));
  if (!registered && !one(root, CAC, "TaxRepresentativeParty")) {
    // DE-R-016 reads the categories on lines and document-level adjustments,
    // independently of the stated breakdown and the buyer's tax registration.
    const taxed = (parent: Node, name: string) => childrenNamed(parent, CAC, name).some(category =>
      childrenNamed(category, CBC, "ID").some(id => /^(S|Z|E|AE|K|G|L|M)$/.test(id.text)));
    if (root.children.some(child =>
      (isLine(child) && childrenNamed(child, CAC, "Item").some(item => taxed(item, "ClassifiedTaxCategory"))) ||
      (child.namespace === CAC && child.local === "AllowanceCharge" &&
       childrenNamed(child, CBC, "ChargeIndicator").some(flag => flag.text === "true" || flag.text === "false") &&
       taxed(child, "TaxCategory"))))
      fail("DE-R-016", ["BT-31", "BT-32", "BG-11"],
        "The VAT categories on this German domestic invoice require seller tax details.",
        "Add the seller’s VAT or tax registration number to PartyTaxScheme/CompanyID. If a tax representative acts for the seller, include their details instead.", seller);
  }
  for (const terms of childrenNamed(root, CAC, "PaymentTerms")) {
    const note = one(terms, CBC, "Note");
    if (!note) continue;
    // Only a line starting with # is a structured discount. Ordinary text
    // (including # inside a line) must not trigger the discount grammar.
    const lines = note.text.split(/\r?\n/);
    if (lines.some((raw, index) => {
      const line = raw.replace(/[ \t\r]+/g, " ").replace(/^ | $/g, "");
      return line.startsWith("#") && (index === lines.length - 1 ||
        !/^#SKONTO#TAGE=[0-9]+#PROZENT=[0-9]+\.[0-9]{2}(#BASISBETRAG=-?[0-9]+\.[0-9]{2})?#$/.test(line));
    }))
      fail("DE-R-018", "BT-20",
        "The buyer cannot read a discount line in the payment terms. A line starting with # needs the German Skonto format.",
        "Use a separate line such as #SKONTO#TAGE=14#PROZENT=2.00# with your actual terms. End it with a line break.", note);
  }
  // The 3.0.21 XPath compares literal filenames across sibling references.
  const filenames = new Set<string>();
  attachments: for (const ref of childrenNamed(root, CAC, "AdditionalDocumentReference")) {
    const current = childrenNamed(ref, CAC, "Attachment").flatMap(a => childrenNamed(a, CBC, "EmbeddedDocumentBinaryObject"));
    for (const file of current) {
      const name = attr(file, "filename");
      if (name !== undefined && filenames.has(name)) {
        fail("DE-R-022", "BT-125",
          "Two supporting documents have the same filename. The buyer could overwrite one when saving the files.",
          "Give each attachment a unique filename in your invoice software and export again.", file);
        break attachments;
      }
    }
    for (const file of current) {
      const name = attr(file, "filename");
      if (name !== undefined) filenames.add(name);
    }
  }
  const contacts = childrenNamed(seller, CAC, "Contact");
  if (!contacts.length)
    fail("DE-R-002", "BG-6",
      "The buyer needs a seller contact for questions about this German domestic invoice.",
      "Add the contact name, telephone number and email address to the seller’s Contact group and export again.", seller);
  for (const address of childrenNamed(seller, CAC, "PostalAddress")) {
    required(address, "CityName", "DE-R-003", "BT-37", "The seller’s city",
      "Add the city to PostalAddress/CityName in the seller record");
    required(address, "PostalZone", "DE-R-004", "BT-38", "The seller’s postcode",
      "Add the postcode to PostalAddress/PostalZone in the seller record");
  }
  for (const contact of contacts) {
    required(contact, "Name", "DE-R-005", "BT-41", "The seller’s contact name",
      "Add the person or department to Contact/Name in the seller record");
    required(contact, "Telephone", "DE-R-006", "BT-42", "The seller’s contact telephone number",
      "Add the telephone number to Contact/Telephone in the seller record");
    required(contact, "ElectronicMail", "DE-R-007", "BT-43", "The seller’s contact email address",
      "Add the email address to Contact/ElectronicMail in the seller record");
  }
  for (const address of childrenNamed(buyer, CAC, "PostalAddress")) {
    required(address, "CityName", "DE-R-008", "BT-52", "The buyer’s city",
      "Add the city to PostalAddress/CityName in the customer record");
    required(address, "PostalZone", "DE-R-009", "BT-53", "The buyer’s postcode",
      "Add the postcode to PostalAddress/PostalZone in the customer record");
  }
  for (const delivery of childrenNamed(root, CAC, "Delivery")) {
    for (const location of childrenNamed(delivery, CAC, "DeliveryLocation")) {
      for (const address of childrenNamed(location, CAC, "Address")) {
        required(address, "CityName", "DE-R-010", "BT-77", "The delivery city",
          "Add the delivery city to CityName in DeliveryLocation/Address");
        required(address, "PostalZone", "DE-R-011", "BT-78", "The delivery postcode",
          "Add the delivery postcode to PostalZone in DeliveryLocation/Address");
      }
    }
  }
  return true;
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

// A caller validating a model for UBL gets the very same checks as a file.
// This path uses the emitted header, including optional groups and defaults.
export function peppolUblHeader(root: Node, fail: Fail) {
  const domestic = domesticFields(root, fail);
  paymentGroups(root, false, domestic, fail);
  const second = childrenNamed(root, CBC, "Note")[1];
  if (!domestic && second)
    fail("PEPPOL-EN16931-R002", "BT-22", "Peppol UBL allows multiple invoice notes only for German domestic invoices.",
      "Combine the invoice notes into one Note. Leave line notes on their own lines.", second);
}

export function sourceRules(inv: InvoiceInput, root: Node, xr: boolean, fail: Fail) {
  const cii = root.namespace === rsm;
  const huf = inv.currency === "HUF";
  taxCurrencies(root, cii, xr, fail);
  if (!xr) {
    dutchSellerFields(inv, root, fail);
    italianSellerFields(inv, root, undefined, fail);
  }
  if (!cii && !xr) peppolUblHeader(root, fail);
  else paymentGroups(root, xr, false, fail);
  // Peppol CII R002 is distinct from UBL. The German domestic exception
  // is UBL-only. XRechnung does not apply this Peppol assertion.
  if (cii && !xr) {
    const document = one(root, rsm, "ExchangedDocument");
    const notes = document ? childrenNamed(document, ram, "IncludedNote") : [];
    const subject = notes.length && one(notes[0], ram, "SubjectCode");
    const offender = notes[1] ?? subject;
    if (offender)
      fail("PEPPOL-EN16931-R002", notes[1] ? "BT-22" : "BT-21",
        "Peppol CII allows one invoice note without a subject code.",
        "Combine the document notes in one IncludedNote. Put any subject in Content and remove SubjectCode.", offender);
  }
  const currency = value(root, CBC, "DocumentCurrencyCode");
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
      let units: Set<string | undefined> | undefined;
      for (const agreement of childrenNamed(node, ram, "SpecifiedLineTradeAgreement")) {
        for (const price of agreement.children) {
          if (price.namespace !== ram || (price.local !== "NetPriceProductTradePrice" && price.local !== "GrossPriceProductTradePrice")) continue;
          for (const basis of childrenNamed(price, ram, "BasisQuantity")) {
            const unit = attr(basis, "unitCode");
            if (unit === undefined) continue;
            units ??= new Set(childrenNamed(node, ram, "SpecifiedLineTradeDelivery")
              .flatMap(d => childrenNamed(d, ram, "BilledQuantity").map(q => attr(q, "unitCode"))));
            if (!units.has(unit))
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
    // Check the source values. Normalizing a missing amount to zero or
    // comparing binary floats can change a verdict at the ±0.02 boundary.
    if (!xr) {
      if (cii && ns === ram && local === "SpecifiedTradeAllowanceCharge")
        adjustment(node, parent.local === "SpecifiedLineTradeSettlement", true, false, fail, inv.currency);
      if (!cii && ns === CAC && local === "AllowanceCharge" && (parent === root || isLine(parent)))
        adjustment(node, parent !== root, false, false, fail, inv.currency);
      return;
    }
    const singleton = (name:string, rule:string, term:BusinessTerm, required=false) => {
      const count = childrenNamed(node,cii ? ram : CBC,name).length;
      if (count>1 || (required && count===0))
        fail(rule,term,`The ${local} group on XML line ${node.line} contains ${count} ${name} elements.`,
          required ? `Supply exactly one ${name} per group.` : `Keep at most one ${name} per group.`);
    };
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
        case "AllowanceCharge":
          if (parent===root || isLine(parent)) {
            const charge = ["1","true"].includes(value(node,CBC,"ChargeIndicator")??"");
            singleton("AllowanceChargeReason", charge?"UBL-SR-31":"UBL-SR-30",charge?"BT-104":"BT-97");
            adjustment(node,parent!==root,false,huf,fail, inv.currency);
          }
          break;
        case "AdditionalDocumentReference": singleton("DocumentDescription","UBL-SR-33","BT-123"); break;
      }
    }
    if (!cii || ns !== ram) return;
    switch(local) {
      case "ApplicableHeaderTradeSettlement": {
        const terms = childrenNamed(node,ram,"SpecifiedTradePaymentTerms");
        if (terms.length>1)
          fail("CII-SR-452","BT-20","Payment terms are split between groups.","Combine the terms in one SpecifiedTradePaymentTerms group.");
        if (terms.flatMap(t=>childrenNamed(t,ram,"Description")).length>1)
          fail("CII-SR-453","BT-20","The payment terms have multiple descriptions.","Combine the terms in one Description.");
        break;
      }
      case "SpecifiedTradeAllowanceCharge":
        adjustment(node,parent.local==="SpecifiedLineTradeSettlement",true,huf,fail, inv.currency);
        break;
      case "SellerTaxRepresentativeTradeParty":
        if (!childrenNamed(node,ram,"SpecifiedTaxRegistration").some(s=>childrenNamed(s,ram,"ID").some(id=>attr(id,"schemeID")==="VA" && id.text.trim())))
          fail("BR-56","BT-63","The tax representative has no VAT registration under scheme VA.",
            "Include the representative’s VAT number with schemeID VA.");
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
