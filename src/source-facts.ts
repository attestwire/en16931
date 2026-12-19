import { isIsoDate } from "./rule-kit.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { attr, childrenNamed, parseXml, type XmlElement } from "./xml-parse.js";

export interface SourceFacts {
  /** Signed BT-111 from the booked conversion, in the declared tax currency. */
  accountingVat?: { currency: string; amount: string };
  /** Verified calendar dates in YYYY-MM-DD format. */
  deliveryDate?: string;
  dueDate?: string;
  paymentReference?: string;
  precedingInvoiceReference?: string;
  buyerReference?: string;
  orderReference?: string;
  sellerTelephone?: string;
  buyerEndpoint?: { schemeId: string; value: string };
}

type Key = keyof SourceFacts;
type Status = "match" | "mismatch" | "missing" | "ambiguous" | "unreadable";
export interface SourceComparison {
  matches: boolean;
  checks: Partial<Record<Key, Status>>;
  recipientAcceptance: "unknown";
}

const ubl = "urn:oasis:names:specification:ubl:schema:xsd:";
const cbc = ubl + "CommonBasicComponents-2";
const cac = ubl + "CommonAggregateComponents-2";
const { rsm, ram, udt } = CII_NAMESPACES;
type Path = readonly (readonly [string, string])[];
const paths: Record<Exclude<Key,"accountingVat">, Path> = {
  dueDate: [[cbc, "DueDate"]],
  deliveryDate: [[cac, "Delivery"], [cbc, "ActualDeliveryDate"]],
  precedingInvoiceReference: [[cac, "BillingReference"], [cac, "InvoiceDocumentReference"], [cbc, "ID"]],
  paymentReference: [[cac,"PaymentMeans"],[cbc,"PaymentID"]],
  buyerReference: [[cbc, "BuyerReference"]],
  orderReference: [[cac, "OrderReference"], [cbc, "ID"]],
  buyerEndpoint: [[cac, "AccountingCustomerParty"], [cac, "Party"], [cbc, "EndpointID"]],
  sellerTelephone: [[cac, "AccountingSupplierParty"], [cac, "Party"], [cac, "Contact"], [cbc, "Telephone"]],
};
const agreement: Path = [[rsm, "SupplyChainTradeTransaction"], [ram, "ApplicableHeaderTradeAgreement"]];
const ciiPaths: Record<Exclude<Key,"accountingVat">, Path> = {
  dueDate: [[rsm, "SupplyChainTradeTransaction"], [ram, "ApplicableHeaderTradeSettlement"],
    [ram, "SpecifiedTradePaymentTerms"], [ram, "DueDateDateTime"], [udt, "DateTimeString"]],
  deliveryDate: [[rsm, "SupplyChainTradeTransaction"], [ram, "ApplicableHeaderTradeDelivery"],
    [ram, "ActualDeliverySupplyChainEvent"], [ram, "OccurrenceDateTime"], [udt, "DateTimeString"]],
  precedingInvoiceReference: [[rsm, "SupplyChainTradeTransaction"], [ram, "ApplicableHeaderTradeSettlement"],
    [ram, "InvoiceReferencedDocument"], [ram, "IssuerAssignedID"]],
  paymentReference: [[rsm,"SupplyChainTradeTransaction"],[ram,"ApplicableHeaderTradeSettlement"],[ram,"PaymentReference"]],
  buyerReference: [...agreement, [ram, "BuyerReference"]],
  orderReference: [...agreement, [ram, "BuyerOrderReferencedDocument"], [ram, "IssuerAssignedID"]],
  buyerEndpoint: [...agreement, [ram, "BuyerTradeParty"], [ram, "URIUniversalCommunication"], [ram, "URIID"]],
  sellerTelephone: [...agreement, [ram, "SellerTradeParty"], [ram, "DefinedTradeContact"],
    [ram, "TelephoneUniversalCommunication"], [ram, "CompleteNumber"]],
};

function compare(root: XmlElement, key: Exclude<Key,"accountingVat">, expected: NonNullable<SourceFacts[Exclude<Key,"accountingVat">]>): Status {
  const cii = root.namespace === rsm;
  let path = (cii ? ciiPaths : paths)[key];
  if (key === "dueDate" && !cii) {
    // BT-9 has different paths. Refuse both forms in one document.
    if (root.local === "CreditNote") {
      if (childrenNamed(root, cbc, "DueDate").length) return "ambiguous";
      path = [[cac, "PaymentMeans"], [cbc, "PaymentDueDate"]];
    } else if (childrenNamed(root, cac, "PaymentMeans").some(p => childrenNamed(p, cbc, "PaymentDueDate").length)) {
      return "ambiguous";
    }
  }
  let node = root;
  for (const [namespace, local] of path) {
    const matches = childrenNamed(node, namespace, local);
    if (!matches.length) return "missing";
    if (matches.length !== 1) return "ambiguous";
    node = matches[0]!;
  }
  if (node.children.length) return "ambiguous";
  let text = node.text.trim();
  if (!text) return "missing";
  if (key === "deliveryDate" || key === "dueDate") {
    if (cii) {
      if (attr(node, "format") !== "102" || !/^\d{8}$/.test(text)) return "unreadable";
      text = text.slice(0,4) + "-" + text.slice(4,6) + "-" + text.slice(6);
    }
    if (!isIsoDate(text)) return "unreadable";
  }
  if (typeof expected === "string") return expected.trim() === text ? "match" : "mismatch";
  const scheme = attr(node, "schemeID")?.trim();
  if (!scheme) return "missing";
  return expected.schemeId.trim() === scheme && expected.value.trim() === text ? "match" : "mismatch";
}

// Compare signed decimal strings without a float conversion or rounding.
function decimal(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const match = /^([+-]?)([0-9]+)(?:[.]([0-9]{1,2}))?$/.exec(value.trim());
  if (!match) return;
  const digits = match[2]!.replace(/^0+(?=[0-9])/, "") + "." + (match[3] ?? "").padEnd(2, "0");
  return match[1] === "-" && digits !== "0.00" ? "-" + digits : digits;
}

function accountingVat(root: XmlElement, cii: boolean, fact: NonNullable<SourceFacts["accountingVat"]>): Status {
  let header = root;
  if (cii) {
    const transactions = childrenNamed(root, rsm, "SupplyChainTradeTransaction");
    if (transactions.length !== 1) return "ambiguous";
    const settlements = childrenNamed(transactions[0]!, ram, "ApplicableHeaderTradeSettlement");
    if (settlements.length !== 1) return "ambiguous";
    header = settlements[0]!;
  }
  const invoices = childrenNamed(header, cii ? ram : cbc, cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode");
  const taxes = childrenNamed(header, cii ? ram : cbc, "TaxCurrencyCode");
  if (!taxes.length || !invoices.length) return "missing";
  if (invoices.length !== 1 || taxes.length !== 1 || invoices[0]!.children.length || taxes[0]!.children.length)
    return "ambiguous";
  const base = invoices[0]!.text.trim(), tax = taxes[0]!.text.trim();
  if (tax !== fact.currency.trim()) return "mismatch";
  if (!/^[A-Z]{3}$/.test(base) || base === tax) return "ambiguous";
  let amounts: XmlElement[];
  if (cii) {
    const sums = childrenNamed(header, ram, "SpecifiedTradeSettlementHeaderMonetarySummation");
    if (sums.length !== 1) return "ambiguous";
    amounts = childrenNamed(sums[0]!, ram, "TaxTotalAmount");
  } else {
    const totals = childrenNamed(header, cac, "TaxTotal");
    if (totals.some(t => childrenNamed(t, cbc, "TaxAmount").length !== 1)) return "ambiguous";
    amounts = totals.map(t => childrenNamed(t, cbc, "TaxAmount")[0]!);
    if (totals.some((t, i) => (attr(amounts[i]!, "currencyID") === tax) ===
        (childrenNamed(t, cac, "TaxSubtotal").length > 0))) return "ambiguous";
  }
  if (amounts.length < 2) return "missing";
  if (amounts.length !== 2 || amounts.some(a => a.children.length || !decimal(a.text))) return "ambiguous";
  const secondary = amounts.find(a => attr(a, "currencyID") === tax);
  if (!secondary || !amounts.some(a => attr(a, "currencyID") === base) || (cii && secondary !== amounts[1]))
    return "ambiguous";
  return decimal(secondary.text) === decimal(fact.amount) ? "match" : "mismatch";
}

const filled = (s: unknown) => typeof s === "string" && s.trim().length > 0;
const record = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);

/**
 * Compare only the supplied verified facts with header fields in local XML.
 * No network, data echo, format validation or acceptance inference.
 * Identifiers are case-sensitive and trimmed. VAT compares exact signed decimals.
 */
export function compareSourceFacts(xml: string, expected: SourceFacts): SourceComparison {
  const keys = record(expected) ? Object.keys(expected) as Key[] : [];
  if (!keys.length || keys.some(key => {
    if (key === "accountingVat") {
      const vat = expected.accountingVat;
      return !vat || !record(vat) || Object.keys(vat).length !== 2 || !Object.hasOwn(vat, "currency") ||
        !Object.hasOwn(vat, "amount") || typeof vat.currency !== "string" ||
        !/^[A-Z]{3}$/.test(vat.currency.trim()) || !decimal(vat.amount);
    }
    if (!Object.hasOwn(paths, key)) return true;
    if (key === "deliveryDate" || key === "dueDate") return !isIsoDate(expected[key]);
    if (key !== "buyerEndpoint") return !filled(expected[key]);
    const e = expected.buyerEndpoint;
    return !e || !record(e) || Object.keys(e).length !== 2 || !Object.hasOwn(e, "schemeId") ||
      !Object.hasOwn(e, "value") || !filled(e.schemeId) || !filled(e.value);
  })) throw new TypeError("Supply verified dates (YYYY-MM-DD), references, seller telephone, complete buyer endpoint or booked VAT amount and currency.");

  let root: XmlElement | undefined;
  let fields: Record<Exclude<Key,"accountingVat">, Path> | undefined;
  try {
    root = parseXml(xml);
    if (root.local === "CrossIndustryInvoice" && root.namespace === rsm) fields = ciiPaths;
    if ((root.local === "Invoice" || root.local === "CreditNote") && root.namespace === ubl + root.local + "-2")
      fields = paths;
  } catch {
    // Never echo parser details or input values.
  }
  const checks: SourceComparison["checks"] = {};
  for (const key of keys) {
    checks[key] = !root || !fields ? "unreadable" : key === "accountingVat"
      ? accountingVat(root, fields === ciiPaths, expected.accountingVat!)
      : compare(root, key, expected[key]!);
  }
  return { matches: keys.every(key => checks[key] === "match"), checks, recipientAcceptance: "unknown" };
}
