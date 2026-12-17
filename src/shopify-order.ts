import { CURRENCY_CODES_SET } from "./codelists/currency.js";
import type { InvoiceInput, InvoiceLine } from "./types.js";

type Decimal = string | number;

/** Use the order's own line snapshot. A catalog variant can change after purchase. */
export interface ShopifyOrderLine {
  sku?: string | null;
  quantity: number;
  /** Original unit price before discounts, in the order's presentment currency. */
  unitPrice?: Decimal;
  /** A single applicable rate in percent, e.g. 19 for 19%. Omit ambiguous or multiple rates. */
  taxRate?: Decimal;
}

/** All amounts must use the same presentment currency and the same order snapshot. */
export interface ShopifyOrder {
  name: string;
  amount: Decimal;
  currencyCode: string;
  poNumber?: string | null;
  tax?: Decimal;
  shipping?: Decimal;
  discount?: Decimal;
  taxesIncluded?: boolean;
  /** Set for returns, edits, cancellations or refunds that prevent an as-issued comparison. */
  changed?: boolean;
  /** Set only once every line is available, including any additional pages. */
  linesComplete?: boolean;
  lines?: readonly ShopifyOrderLine[];
}

export interface ShopifyOrderCheck {
  field: "type" | "currency" | "total" | "po" | "reference" | "tax" | "shipping" | "discount" | "sku" | "quantity" | "price" | "rate";
  status: "match" | "different" | "unchecked";
  reason?: "unsupported" | "missing" | "currency" | "changed" | "incomplete" | "sku" | "unit" | "taxBasis" | "allocation";
  invoice?: string;
  order?: string;
  sku?: string;
}

export interface ShopifyOrderComparison {
  status: "review" | "partial" | "matched" | "unsupported";
  checks: ShopifyOrderCheck[];
}

type Field = ShopifyOrderCheck["field"];
type Reason = ShopifyOrderCheck["reason"];

function identifier(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

// Compare canonical decimal strings. Do not coerce missing prices to zero or
// round invalid sub-cent totals into matches. Bound precision to the input model.
function decimal(value: unknown, scale = 2): string | undefined {
  if (typeof value !== "number" && typeof value !== "string") return;
  const raw = String(value);
  if (raw.length > 40 || !/^\d+(?:\.\d+)?$/.test(raw)) return;
  const [whole = "", part = ""] = raw.split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  const fraction = part.replace(/0+$/, "");
  if (digits.length > 12 || fraction.length > scale || digits.length + fraction.length > 15) return;
  return fraction ? digits + "." + fraction : digits;
}

// Only explicitly classified freight and discount entries can be summed.
// Free-text fees or an embedded per-unit discount make allocation ambiguous.
function adjustment(invoice: InvoiceInput, freight: boolean): string | undefined {
  const code = freight ? "FC" : "95";
  const key = freight ? "charges" : "allowances";
  let cents = 0;
  for (const group of [invoice, ...invoice.lines]) {
    const entries = group[key] ?? [];
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      const amount = decimal(entry?.amount);
      if (amount === undefined || entry.reasonCode !== code) return;
      cents += Math.round(Number(amount) * 100);
      if (!Number.isSafeInteger(cents)) return;
    }
  }
  return decimal(cents / 100);
}

function uniqueLines<T>(lines: readonly T[], getId: (item: T) => unknown) {
  const bySku = new Map<string, T>();
  if (!lines.length) return;
  for (const line of lines) {
    const id = identifier(getId(line));
    if (!id || bySku.has(id)) return;
    bySku.set(id, line);
  }
  return bySku;
}

/**
 * Compare a selected order with a full commercial invoice from validate(bytes).
 * Inspect validation errors and warnings separately. A match covers only listed
 * fields. It cannot prove identity, payment, tax treatment or buyer acceptance.
 * Keep the result private because it can contain document and order identifiers.
 */
export function compareShopifyOrder(invoice: InvoiceInput | null, order: ShopifyOrder): ShopifyOrderComparison {
  const checks: ShopifyOrderCheck[] = [];
  const check = (field: Field, a?: string, b?: string, reason?: Reason, sku?: string) => {
    const missingPO = field === "po" && a === undefined && b !== undefined;
    const absent = a === undefined || b === undefined;
    const row: ShopifyOrderCheck = {
      field,
      status: reason ? "unchecked" : missingPO ? "different" : absent ? "unchecked" : a === b ? "match" : "different",
    };
    if (reason || absent) row.reason = reason ?? "missing";
    if (a !== undefined) row.invoice = a;
    if (b !== undefined) row.order = b;
    if (sku !== undefined) row.sku = sku;
    checks.push(row);
  };
  const result = (): ShopifyOrderComparison => ({
    status: checks.some(c => c.status === "different") ? "review"
      : checks.some(c => c.status === "unchecked") ? "partial" : "matched",
    checks,
  });
  if (!invoice || invoice.invoiceTypeCode !== "380" || !Array.isArray(invoice.lines) || invoice.lines.some(l => !l)) {
    check("type", identifier(invoice?.invoiceTypeCode), "380", "unsupported");
    return { status: "unsupported", checks };
  }

  const currency = invoice.currency;
  const currenciesKnown = CURRENCY_CODES_SET.has(currency) && CURRENCY_CODES_SET.has(order.currencyCode);
  check("currency", identifier(currency), identifier(order.currencyCode), currenciesKnown ? undefined : "currency");
  const money: Reason = !currenciesKnown || currency !== order.currencyCode ? "currency" : order.changed ? "changed" : undefined;
  const totals = invoice.declaredTotals;
  check("total", decimal(totals?.taxInclusiveAmount), decimal(order.amount), money);
  check("tax", decimal(totals?.taxAmount), decimal(order.tax), money ?? (
    totals?.taxTotalsInInvoiceCurrency !== undefined && totals.taxTotalsInInvoiceCurrency !== 1 ? "allocation" : undefined
  ));

  // BT-13 identifies the customer's PO. BT-14 identifies the seller's order.
  // Neither is interchangeable with the buyer's routing reference (BT-10).
  const po = identifier(order.poNumber);
  if (po || identifier(invoice.orderReference)) check("po", identifier(invoice.orderReference), po);
  if (identifier(invoice.salesOrderReference) || !po) {
    check("reference", identifier(invoice.salesOrderReference), identifier(order.name));
  }

  const basis = money ?? (order.taxesIncluded === false ? undefined : "taxBasis");
  const discount = invoice.lines.some(l => l.priceDiscount != null) ? undefined : adjustment(invoice, false);
  const shipping = adjustment(invoice, true);
  const ambiguousDiscount = discount === undefined || (discount === "0" && Number(order.discount) > 0);
  check("discount", discount, decimal(order.discount), basis ?? (ambiguousDiscount ? "allocation" : undefined));
  check("shipping", shipping, decimal(order.shipping), basis ?? (
    shipping === undefined || (shipping === "0" && Number(order.shipping) > 0) ? "allocation" : undefined
  ));

  if (order.changed || order.linesComplete !== true || !Array.isArray(order.lines)) {
    check("sku", undefined, undefined, order.changed ? "changed" : "incomplete");
    return result();
  }
  const a = uniqueLines(invoice.lines, (l: InvoiceLine) => l?.sellerItemId);
  const b = uniqueLines(order.lines, (l: ShopifyOrderLine) => l?.sku);
  if (!a || !b) {
    check("sku", undefined, undefined, "sku");
    return result();
  }

  for (const sku of new Set([...a.keys(), ...b.keys()])) {
    const line = a.get(sku);
    const item = b.get(sku);
    if (!line || !item) {
      checks.push({ field: "sku", status: "different", sku, ...(line ? { invoice: sku } : { order: sku }) });
      continue;
    }
    check("sku", sku, sku, undefined, sku);
    const units = ["C62", "H87", "EA"].includes(line.unitCode);
    const countable = units && Number.isSafeInteger(line.quantity) && line.quantity > 0
      && Number.isSafeInteger(item.quantity) && item.quantity > 0;
    check("quantity", decimal(line.quantity, 0), decimal(item.quantity, 0), countable ? undefined : "unit", sku);
    const priceReason = basis ?? (!units || (line.baseQuantity ?? 1) !== 1 ? "unit" : ambiguousDiscount ? "allocation" : undefined);
    check("price", decimal(line.grossUnitPrice ?? line.unitPrice, 6), decimal(item.unitPrice, 6), priceReason, sku);
    check("rate", decimal(line.vatRate, 6), decimal(item.taxRate, 6), undefined, sku);
  }
  return result();
}
