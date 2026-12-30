// Keep the source precision until the final comparison. The inclusive R120
// boundary is a decimal 0.02, even for a line whose price has more decimals.
import { formatPrice, formatInvoiceQuantity, formatAmount } from "./totals.js";
import type { AmountPair } from "./amount-correction.js";
import type { InvoiceLine } from "./types.js";
import { childrenNamed, firstChild, type XmlElement } from "./xml-parse.js";
import { CII_NAMESPACES } from "./generate-cii.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, rsm } = CII_NAMESPACES;

// Scale every operand to the same power of 10, including at least cents.
// Cap untrusted decimal sizes before constructing integers. XML syntax and
// range rules diagnose invalid or oversized operands separately.
function scaled(values: string[]) {
  let digits = 2;
  for (let i=0; i<values.length; i++) {
    let value = values[i]!;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return;
    if (value.length > 100) {
      // XML permits redundant padding. Trim it in a single scan before
      // applying the operand budget, then refuse instead of rounding.
      let start = value.startsWith("-") || value.startsWith("+") ? 1 : 0;
      let end = value.length;
      if (value.includes(".")) {
        while (value[end-1] === "0") end--;
        if (value[end-1] === ".") end--;
      }
      while (start < end && value[start] === "0") start++;
      value = start === end ? "0" : (value.startsWith("-") ? "-" : "") + value.slice(start,end);
      if (value.length > 100) return null;
      values[i]=value;
    }
    const point = value.indexOf(".");
    if (point >= 0) digits = Math.max(digits, value.length - point - 1);
  }
  const units = values.map(value => {
    const point = value.indexOf(".");
    const whole = point < 0 ? value : value.slice(0, point);
    const part = point < 0 ? "" : value.slice(point + 1);
    return BigInt(whole + part.padEnd(digits, "0"));
  });
  return { units, digits, cents: 10n ** BigInt(digits - 2) };
}

export function sourceLines(root?: XmlElement) {
  if (!root) return [];
  if (root.namespace === rsm) {
    const transaction = firstChild(root, rsm, "SupplyChainTradeTransaction");
    return transaction ? childrenNamed(transaction, ram, "IncludedSupplyChainTradeLineItem") : [];
  }
  return childrenNamed(root, CAC, root.local === "CreditNote" ? "CreditNoteLine" : "InvoiceLine");
}

const child = (node: XmlElement | undefined, ns: string, name: string) => node && firstChild(node, ns, name);
const text = (node: XmlElement | undefined, ns: string, name: string) => child(node, ns, name)?.text.trim();

// Report a rounded reference only after comparing the unrounded product.
// The tolerance test must never depend on how feedback is displayed.
function roundedRatio(a: bigint, b: bigint) {
  const n = a < 0n ? -a : a;
  const d = b < 0n ? -b : b;
  return (a < 0n !== b < 0n ? -1n : 1n) * ((2n * n + d) / (2n * d));
}

type Report = (pair: AmountPair) => void;

// R040 compares the unrounded percentage product. KoSIT widens its
// HUF tolerance, while OpenPeppol 3.0.21 uses two hundredths throughout.
export function adjustmentMatches(amount: string, base: string, percent: string, hufXr: boolean, report?: Report) {
  const amounts = scaled([amount, base, percent]);
  if (!amounts) return amounts;
  const [a, b, p] = amounts.units as [bigint, bigint, bigint];
  const scale = 100n * amounts.cents;
  const diff = 100n * a * scale - b * p;
  const matches = (diff < 0n ? -diff : diff) <= (hufXr ? 50n : 2n) * scale * scale;
  if (!matches && a % amounts.cents === 0n) {
    report?.({ actual: a / amounts.cents, expected: roundedRatio(b * p, scale * scale), digits: 2 });
  }
  return matches;
}

// JSON preflight uses the decimals the generators emit. Avoid throwing
// for invalid operands, whose own rules supply the relevant diagnostics.
function rendered(n: number, format: (v: number) => string) {
  return Number.isFinite(n) && Math.abs(n) < 1e21 ? format(n) : String(n);
}

export function priceMatches(net: number, gross: number, discount: number, source?: XmlElement, report?: Report) {
  const cii = source?.namespace === ram;
  const group = child(source, cii ? ram : CAC, cii ? "SpecifiedLineTradeAgreement" : "Price");
  const netGroup = cii ? child(group, ram, "NetPriceProductTradePrice") : group;
  const grossGroup = child(group, cii ? ram : CAC, cii ? "GrossPriceProductTradePrice" : "AllowanceCharge");
  const allowance = cii ? child(grossGroup, ram, "AppliedTradeAllowanceCharge") : grossGroup;
  const amounts = scaled([
    text(netGroup, cii ? ram : CBC, cii ? "ChargeAmount" : "PriceAmount") ?? rendered(net, formatPrice),
    text(grossGroup, cii ? ram : CBC, cii ? "ChargeAmount" : "BaseAmount") ?? rendered(gross, formatPrice),
    text(allowance, cii ? ram : CBC, cii ? "ActualAmount" : "Amount") ?? rendered(discount, formatPrice),
  ]);
  if (!amounts) return amounts;
  const [n, g, d] = amounts.units as [bigint, bigint, bigint];
  if (n !== g - d) report?.({ actual: n, expected: g - d, digits: amounts.digits });
  return n === g - d;
}

export function lineMatches(line: InvoiceLine, stated: number, hufXr: boolean, source?: XmlElement, report?: Report) {
  const cii = source?.namespace === ram;
  const settlement = cii ? child(source, ram, "SpecifiedLineTradeSettlement") : source;
  const monetary = cii ? child(settlement, ram, "SpecifiedTradeSettlementLineMonetarySummation") : source;
  const price = cii ? child(child(source, ram, "SpecifiedLineTradeAgreement"), ram, "NetPriceProductTradePrice")
    : child(source, CAC, "Price");
  const quantity = cii ? text(child(source, ram, "SpecifiedLineTradeDelivery"), ram, "BilledQuantity")
    : text(source, CBC, source?.local === "CreditNoteLine" ? "CreditedQuantity" : "InvoicedQuantity");
  const charges = line.charges ?? [], allowances = line.allowances ?? [];
  const amounts: string[] = [];
  if (source && (charges.length || allowances.length)) {
    if (!settlement) return;
    const discounts: string[] = [];
    for (const node of childrenNamed(settlement,cii ? ram : CAC,cii ? "SpecifiedTradeAllowanceCharge" : "AllowanceCharge")) {
      const flag = cii ? text(child(node,ram,"ChargeIndicator"),CII_NAMESPACES.udt,"Indicator") : text(node,CBC,"ChargeIndicator");
      const raw = text(node,cii ? ram : CBC,cii ? "ActualAmount" : "Amount");
      if (!raw || !flag || !["true","false","1","0"].includes(flag)) return;
      (flag === "true" || flag === "1" ? amounts : discounts).push(raw);
    }
    if (amounts.length !== charges.length || discounts.length !== allowances.length) return;
    for (const raw of discounts) amounts.push(raw);
  } else {
    for (const entry of charges) amounts.push(rendered(entry?.amount ?? 0, formatAmount));
    for (const entry of allowances) amounts.push(rendered(entry?.amount ?? 0, formatAmount));
  }
  const values = scaled([
    text(monetary, cii ? ram : CBC, cii ? "LineTotalAmount" : "LineExtensionAmount") ?? rendered(stated, formatAmount),
    quantity ?? rendered(line.quantity ?? 1, formatInvoiceQuantity),
    text(price, cii ? ram : CBC, cii ? "ChargeAmount" : "PriceAmount") ?? rendered(line.unitPrice ?? 0, formatPrice),
    text(price, cii ? ram : CBC, cii ? "BasisQuantity" : "BaseQuantity") ?? rendered(line.baseQuantity ?? 1, formatInvoiceQuantity),
    ...amounts,
  ]);
  if (!values) return values;
  const [total, qty, unit, basis, ...adjustments] = values.units as [bigint, bigint, bigint, bigint, ...bigint[]];
  const { cents } = values;
  // XPath round() rounds halfway values toward positive infinity. Round
  // each group sum once, never the price, product or final difference.
  const sum = (entries: bigint[]) => {
    const value = entries.reduce((a, b) => a + b, 0n);
    const rest = ((value % cents) + cents) % cents;
    return value - rest + (2n * rest >= cents ? cents : 0n);
  };
  const base = basis || 100n * cents;
  const net = adjustments.length === 0 ? total :
    total - sum(adjustments.slice(0, charges.length)) + sum(adjustments.slice(charges.length));
  const difference = net * base - qty * unit;
  const abs = (n: bigint) => n < 0n ? -n : n;
  const matches = abs(difference) <= abs(base) * cents * (hufXr ? 50n : 2n);
  if (!matches && basis > 0n && total % cents === 0n && line.quantity != null && line.unitPrice != null) {
    report?.({ actual: total / cents, expected: roundedRatio(total * base - difference, base * cents), digits: 2 });
  }
  return matches;
}
