import { CURRENCY_CODES_SET } from "./codelists/currency.js";
import { UNIT_CODES_SET } from "./codelists/unit.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { compactIban, isValidIban } from "./identifiers.js";
import { decodeXml } from "./xml-decode.js";
import { attr, childrenNamed, parseXml, type XmlElement as Node } from "./xml-parse.js";

/** Net price before VAT, per baseQuantity (default 1). Decimal strings preserve exact values. */
export interface FinancialPrice {
  orderLineReference?: string;
  sellerItemId?: string;
  unitCode: string;
  unitPrice: string;
  baseQuantity?: string;
  /** Remaining approved quantity on an order. Partial shipments are allowed. */
  quantity?: string;
  /** Required for history. Order lines inherit the order currency. */
  currency?: string;
}

/** Select independently verified records for one supplier. Never build these from the invoice under review. */
export interface FinancialRecords {
  sellerVatId: string;
  trustedIbans?: readonly string[];
  purchaseOrder?: { reference: string; currency: string; lines: readonly FinancialPrice[] };
  /** One relevant prior price per seller item, unit and currency. */
  historicalPrices?: readonly FinancialPrice[];
}

export interface FinancialCheck {
  field: "records" | "supplier" | "bank" | "order" | "price" | "history" | "quantity";
  status: "match" | "different" | "unchecked";
  /** One-based position in the invoice, never a supplier-supplied identifier. */
  line?: number;
  reason?: string;
  action: string;
}

export interface FinancialComparison {
  /** Matched covers only the supplied fields and never authorizes payment. */
  status: "matched" | "review" | "partial" | "unsupported";
  checks: FinancialCheck[];
}

const UBL = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, rsm } = CII_NAMESPACES;

function all(parent: Node | undefined, ns: string, local: string) {
  return parent ? childrenNamed(parent, ns, local) : [];
}
function one(parent: Node | undefined, ns: string, local: string) {
  const nodes = all(parent, ns, local);
  return nodes.length === 1 ? nodes[0] : undefined;
}
function text(node?: Node) {
  return node && !node.children.length ? node.text.trim() : "";
}
function id(value: unknown) {
  return typeof value === "string" && value.length <= 256 ? value.trim() : "";
}
function vat(value: unknown) {
  const code = id(value).replace(/ /g, "");
  return /^[A-Za-z]{2}[A-Za-z0-9+*.\-]{2,24}$/.test(code) ? code.toUpperCase() : "";
}
function iban(value: unknown) {
  const raw = id(value);
  if (!/^[a-zA-Z0-9\s]+$/.test(raw)) return "";
  const code = compactIban(raw).toUpperCase();
  return isValidIban(code) ? code : "";
}

// Fixed scale for exact cross-products and split-delivery sums, including sub-cent prices.
const SCALE = 10n ** 100n;
function decimal(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 100 || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return;
  const [whole, part = ""] = raw.replace(/^\+/, "").split(".");
  return BigInt((whole || "0") + part.padEnd(100, "0"));
}

function readLine(line: Node, cii: boolean, currency: string) {
  const ns = cii ? ram : CBC;
  const agreement = cii ? one(line, ram, "SpecifiedLineTradeAgreement") : line;
  const price = cii ? one(agreement, ram, "NetPriceProductTradePrice") : one(line, CAC, "Price");
  const amount = one(price, ns, cii ? "ChargeAmount" : "PriceAmount");
  const bases = all(price, ns, cii ? "BasisQuantity" : "BaseQuantity");
  const quantity = cii ? one(one(line, ram, "SpecifiedLineTradeDelivery"), ram, "BilledQuantity")
    : one(line, CBC, "InvoicedQuantity");
  const unit = quantity && attr(quantity, "unitCode")?.trim();
  const basisUnit = bases[0] && attr(bases[0], "unitCode")?.trim();
  const product = cii ? one(line, ram, "SpecifiedTradeProduct") : one(line, CAC, "Item");
  const sellers = cii ? all(product, ram, "SellerAssignedID") : all(product, CAC, "SellersItemIdentification");
  const refs = all(agreement, cii ? ram : CAC, cii ? "BuyerOrderReferencedDocument" : "OrderLineReference");
  const sku = id(text(cii ? sellers[0] : one(sellers[0], CBC, "ID")));
  const ref = id(text(one(refs[0], ns, "LineID")));
  const orders = cii ? all(refs[0], ram, "IssuerAssignedID") : all(refs[0], CAC, "OrderReference");
  const orderRef = !orders.length ? undefined : orders.length !== 1 ? ""
    : id(text(cii ? orders[0] : one(orders[0], CBC, "ID")));
  return {
    ref, orderRef, sku, unit, quantity: decimal(text(quantity)),
    ambiguous: sellers.length > 1 || refs.length > 1 || (sellers.length && !sku) || (refs.length && !ref),
    base: !bases.length ? SCALE : bases.length === 1 && (basisUnit === undefined || basisUnit === unit)
      ? decimal(text(bases[0])) : undefined,
    price: amount && (attr(amount, "currencyID")?.trim() ?? currency) === currency ? decimal(text(amount)) : undefined,
  };
}

function onlyKeys(value: unknown, keys: readonly string[]) {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

const priceKeys = ["orderLineReference", "sellerItemId", "unitCode", "unitPrice", "baseQuantity", "quantity", "currency"];

type Index = Map<string, FinancialPrice | null>;
function indexRows(rows: readonly FinancialPrice[], history: boolean) {
  const refs: Index = new Map(), items: Index = new Map();
  function add(map: Index, key: string, row: FinancialPrice) {
    if (key) map.set(key, map.has(key) ? null : row);
  }
  if (!Array.isArray(rows) || !rows.length) return;
  for (const row of rows) {
    if (!onlyKeys(row, priceKeys)) return;
    const ref = id(row?.orderLineReference), sku = id(row?.sellerItemId);
    if ((!sku && (history || !ref)) || (row.orderLineReference !== undefined && !ref) ||
        (row.sellerItemId !== undefined && !sku)) return;
    if (!history && ref && refs.has(ref)) return;
    add(refs, ref, row);
    add(items, history ? JSON.stringify([sku, id(row.unitCode), id(row.currency)]) : sku, row);
  }
  return { refs, items };
}

function compareLines(checks: FinancialCheck[], lines: Node[], cii: boolean, currency: string,
  rows: readonly FinancialPrice[], field: "price" | "history", orderReference?: string) {
  const history = field === "history";
  const index = indexRows(rows, history);
  if (!index || !lines.length || !CURRENCY_CODES_SET.has(currency)) {
    checks.push({ field, status: "unchecked", reason: "records",
      action: "Check the reference price fields and currency. Supply an item ID or a unique order line reference for each order line." });
    return;
  }
  const billed = new Map<FinancialPrice, bigint>();
  lines.forEach((node, i) => {
    const line = i + 1;
    const { ref, orderRef, sku, unit, quantity, ambiguous, base, price } = readLine(node, cii, currency);
    if (!history && orderRef !== undefined && orderRef !== orderReference) {
      checks.push({ field: "order", line, status: orderRef ? "different" : "unchecked", reason: "reference",
        action: "Check which order this invoice line belongs to. Its order reference must agree with the approved order." });
      return;
    }
    const byRef = !history && ref ? index.refs.get(ref) : undefined;
    const byItem = index.items.get(history ? JSON.stringify([sku, unit, currency]) : sku);
    const row = byRef === undefined ? byItem : byRef;
    // If two independent keys point to different rows, neither establishes
    // which price applies. A repeated SKU can still be resolved by a unique
    // order line with that SKU.
    const conflicts = byRef && byItem !== undefined && byItem !== byRef && sku !== id(byRef.sellerItemId);
    if (!row || ambiguous || conflicts || (!history && ref && row.orderLineReference && ref !== id(row.orderLineReference)) ||
        (sku && row.sellerItemId && sku !== id(row.sellerItemId))) {
      checks.push({ field, line, status: "unchecked", reason: "identity",
        action: "Match this line to one record using the order line or seller item ID. Check for conflicting references." });
      return;
    }
    if (!unit || unit !== id(row.unitCode) || !UNIT_CODES_SET.has(unit) ||
        ((history || row.currency !== undefined) && id(row.currency) !== currency)) {
      checks.push({ field, line, status: "unchecked", reason: "basis",
        action: "Use the same currency and unit on both records before comparing prices." });
      return;
    }
    const expected = decimal(row.unitPrice);
    const basis = row.baseQuantity === undefined ? SCALE : decimal(row.baseQuantity);
    if (!base || !basis || price === undefined || expected === undefined) {
      checks.push({ field, line, status: "unchecked", reason: "price",
        action: "Check the price currency and base quantity. Use decimal strings for the reference amounts." });
    } else {
      const same = price * basis === expected * base;
      checks.push({ field, line, status: same ? "match" : "different",
        action: same ? "The net unit prices agree." : history
          ? "The net unit price changed. Check the latest agreement for a price change or discount."
          : "The net unit price differs from the order. Confirm any agreed change before paying." });
    }
    if (!history && row.quantity !== undefined) {
      const limit = decimal(row.quantity);
      if (!quantity || limit === undefined) {
        checks.push({ field: "quantity", line, status: "unchecked", reason: "quantity",
          action: "Check the invoiced quantity and the quantity still available on this order line." });
      } else {
        const sum = (billed.get(row) ?? 0n) + quantity;
        billed.set(row, sum);
        checks.push({ field: "quantity", line, status: sum > limit ? "different" : "match",
          action: sum > limit ? "The invoiced quantity exceeds the order balance. Check split deliveries and prior invoices."
            : "The quantity so far is within the supplied order balance." });
      }
    }
  });
}

function compareBank(checks: FinancialCheck[], settlement: Node | undefined, cii: boolean, trusted: readonly string[]) {
  const accounts = new Set<string>();
  if (Array.isArray(trusted)) for (const item of trusted) accounts.add(iban(item));
  const means = all(settlement, cii ? ram : CAC, cii ? "SpecifiedTradeSettlementPaymentMeans" : "PaymentMeans");
  let compared = false, unknown = false, different = false;
  for (const payment of means) {
    const payees = all(payment, cii ? ram : CAC, cii ? "PayeePartyCreditorFinancialAccount" : "PayeeFinancialAccount");
    const method = text(one(payment, cii ? ram : CBC, cii ? "TypeCode" : "PaymentMeansCode"));
    if (!payees.length && !["30", "58"].includes(method)) continue;
    if (payees.length !== 1 || !["30", "58"].includes(method)) unknown = true;
    for (const payee of payees) {
      const code = iban(text(one(payee, cii ? ram : CBC, cii ? "IBANID" : "ID")));
      if (!code || (cii && all(payee, ram, "ProprietaryID").length)) unknown = true;
      if (code && !accounts.has(code)) different = true;
      compared = true;
    }
  }
  // An incomplete trusted list cannot establish a match. Retain a concrete
  // conflict with the usable entries even when another record is malformed.
  const malformed = accounts.delete("");
  if (!accounts.size || !compared || (!different && (unknown || malformed))) {
    checks.push({ field: "bank", status: "unchecked", reason: "account",
      action: "Pause payment. Check the payee account with a known supplier contact. Use verified IBANs for credit transfers." });
  } else {
    checks.push({ field: "bank", status: different ? "different" : "match",
      action: different ? "The payee IBAN is outside the trusted list. Pause payment. Call the supplier on a number already on file."
        : "The payee IBAN is on the supplied list. This check cannot verify account ownership." });
  }
}

function unsupported(): FinancialComparison {
  return { status: "unsupported", checks: [{ field: "supplier", status: "unchecked", reason: "document",
    action: "Use a UBL or CII commercial invoice (type 380) in XML." }] };
}

/**
 * Local, read-only comparison. Run validate separately for document errors.
 * No identifiers or amounts are copied into the result. No payment authorization.
 */
export function compareFinancialRecords(xml: string | Uint8Array, records: FinancialRecords): FinancialComparison {
  let root: Node;
  try {
    const decoded = typeof xml === "string" ? { text: xml } : decodeXml(xml);
    if (!("text" in decoded)) return unsupported();
    root = parseXml(decoded.text);
  } catch { return unsupported(); }
  const cii = root.namespace === rsm && root.local === "CrossIndustryInvoice";
  const type = cii ? one(one(root, rsm, "ExchangedDocument"), ram, "TypeCode") : one(root, CBC, "InvoiceTypeCode");
  if ((!cii && (root.namespace !== UBL || root.local !== "Invoice")) || text(type) !== "380") return unsupported();
  const trade = cii ? one(root, rsm, "SupplyChainTradeTransaction") : root;
  const agreement = cii ? one(trade, ram, "ApplicableHeaderTradeAgreement") : root;
  const settlement = cii ? one(trade, ram, "ApplicableHeaderTradeSettlement") : root;
  const supplier = cii ? one(agreement, ram, "SellerTradeParty") : one(one(root, CAC, "AccountingSupplierParty"), CAC, "Party");
  const vatIds = cii ? all(supplier, ram, "SpecifiedTaxRegistration").flatMap(r => all(r, ram, "ID")).filter(n => attr(n, "schemeID") === "VA")
    : all(supplier, CAC, "PartyTaxScheme").filter(n => text(one(one(n, CAC, "TaxScheme"), CBC, "ID")).toUpperCase() === "VAT")
      .map(n => one(n, CBC, "CompanyID"));
  const known = vat(records?.sellerVatId), actual = vatIds.length === 1 ? vat(text(vatIds[0])) : "";
  if (!known || !actual || known !== actual) {
    const conflict = !!known && !!actual;
    return { status: conflict ? "review" : "partial", checks: [{ field: "supplier",
      status: conflict ? "different" : "unchecked", reason: "supplier",
      action: "Confirm the seller VAT ID against your supplier records before comparing prices or bank details." }] };
  }
  const checks: FinancialCheck[] = [{ field: "supplier", status: "match",
    action: "The seller VAT ID agrees with your record. This does not authenticate the sender." }];
  if (!onlyKeys(records, ["sellerVatId", "trustedIbans", "purchaseOrder", "historicalPrices"])) {
    checks.push({ field: "records", status: "unchecked", reason: "unknown-field",
      action: "Check the field names in your records. Use sellerVatId, trustedIbans, purchaseOrder and historicalPrices." });
  }
  if (records.trustedIbans !== undefined) compareBank(checks, settlement, cii, records.trustedIbans);
  const po = records.purchaseOrder;
  const lines = all(trade, cii ? ram : CAC, cii ? "IncludedSupplyChainTradeLineItem" : "InvoiceLine");
  const currency = text(one(settlement, cii ? ram : CBC, cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode"));
  if (po !== undefined) {
    const order = cii ? one(agreement, ram, "BuyerOrderReferencedDocument") : one(root, CAC, "OrderReference");
    const ref = id(text(one(order, cii ? ram : CBC, cii ? "IssuerAssignedID" : "ID")));
    if (!onlyKeys(po, ["reference", "currency", "lines"])) {
      checks.push({ field: "order", status: "unchecked", reason: "unknown-field",
        action: "Check the purchase order fields. Use reference, currency and lines." });
    } else if (!ref || !id(po?.reference) || !id(po?.currency) || !currency || ref === "NA") {
      checks.push({ field: "order", status: "unchecked", reason: "reference",
        action: "Supply an invoice and an approved order with a purchase order reference and currency." });
    } else if (ref !== id(po.reference) || currency !== id(po.currency)) {
      checks.push({ field: "order", status: "different", reason: "reference",
        action: "The purchase order reference or currency differs. Confirm the order before comparing prices." });
    } else {
      checks.push({ field: "order", status: "match", action: "The order reference and currency agree." });
      compareLines(checks, lines, cii, currency, po.lines, "price", ref);
    }
  }
  if (records.historicalPrices !== undefined) compareLines(checks, lines, cii, currency, records.historicalPrices, "history");
  const status = checks.some(c => c.status === "different") ? "review"
    : checks.length === 1 || checks.some(c => c.status === "unchecked") ? "partial" : "matched";
  return { status, checks };
}
