import { CURRENCY_CODES_SET } from "./codelists/index.js";
import type { FinancialFinding } from "./financial-review.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { sourceLines } from "./line-arithmetic.js";
import type { BusinessTerm, InvoiceInput } from "./types.js";
import { attr, childrenNamed, firstChild, type XmlElement as Node } from "./xml-parse.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, udt, rsm } = CII_NAMESPACES;
const one = (n: Node | undefined, ns: string, name: string) => n && firstChild(n, ns, name);
const text = (n: Node | undefined, ns: string, name: string) => one(n, ns, name)?.text.trim();
const location = ({ path, line, column }: Node) => ({ path, line, column, exact: true });

// Compare the original decimal digits. Rounding both amounts to a JS number
// can turn two different adjustments into an apparent duplicate.
function decimal(value: unknown): string | undefined {
  if (value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? String(value) : undefined;
  if (typeof value !== "string" || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return;
  const [whole, fraction = ""] = value.replace(/^\+/, "").split(".");
  let end = fraction.length;
  while (end && fraction[end - 1] === "0") end--;
  return (whole!.replace(/^0+/, "") || "0") + (end ? "." + fraction.slice(0, end) : "");
}

// A repeated amount alone is weak evidence. Keep each line independent,
// require matching terms and tax treatment, and never echo private reasons.
interface Adjustment {
  amount: unknown;
  baseAmount?: unknown;
  percentage?: unknown;
  reason?: unknown;
  reasonCode?: unknown;
  vatCategory: unknown;
  vatRate?: unknown;
  node?: Node;
  id?: string;
  sequence?: string;
}

function matcher(charge: boolean) {
  const header = new Set<string>();
  let duplicate: FinancialFinding | undefined;
  function add(line: Set<string> | undefined, adjustment: Adjustment) {
    const { amount, baseAmount: base, percentage: percent, reason, reasonCode: code,
      vatCategory: category, vatRate: rate, node, id, sequence } = adjustment;
    // A line can have many adjustments sharing one tax category and rate.
    // Avoid copying oversized inherited values into every comparison key.
    if (typeof category !== "string" || category.length > 16 || !category.trim() ||
        (typeof rate === "string" && rate.length > 100)) return;
    if (duplicate || (reason !== undefined && typeof reason !== "string") ||
        (code !== undefined && typeof code !== "string")) return;
    if (!node && [amount, base, percent, rate].some(n => n !== undefined && typeof n !== "number")) return;
    const label = reason?.trim().replace(/\s+/g, " ").toLowerCase();
    const value = decimal(amount), basis = decimal(base), percentage = decimal(percent), vat = decimal(rate);
    if (!value || value === "0" || basis === undefined || percentage === undefined || vat === undefined) return;
    const calculated = !!basis && basis !== "0" && !!percentage && percentage !== "0";
    if (!label && !code?.trim() && !calculated) return;
    const key = JSON.stringify([value, basis, percentage, label || "", code?.trim() || "", category.trim(), vat, id, sequence]);
    const scope = line ?? header;
    const overlap = line && header.has(key) && (id || calculated || (label && code?.trim()));
    if (scope.has(key) || overlap) {
      duplicate = charge ? {
        rule: "ATW-DUPLICATE-CHARGE", severity: "warning", field: line ? "BT-141" : "BT-99",
        message: (overlap ? "A line charge matches a charge on the whole invoice."
          : line ? "Two charges match on the same line." : "Two charges match on the whole invoice.") +
          " The same fee may have been added twice.",
        fix: "Compare the charges with the order and delivery records. If only one fee applies, remove the extra charge in your billing software and check the new export.",
        ...(node && { location: location(node) }),
      } : {
        rule: "ATW-DUPLICATE-DISCOUNT", severity: "warning", field: line ? "BT-136" : "BT-92",
        message: (overlap ? "A line discount matches a discount on the whole invoice."
          : line ? "Two discounts match on the same line." : "Two discounts match on the whole invoice.") +
          " The total may be too low.",
        fix: "Compare both discounts with the order. If you agreed to only one, remove the extra discount in your billing software. Export the invoice and check it again.",
        ...(node && { location: location(node) }),
      };
    }
    scope.add(key);
  }
  return { add, findings: (): FinancialFinding[] => duplicate ? [duplicate] : [] };
}

export function financialAdjustmentInput(invoice: InvoiceInput, includeCharges = false): FinancialFinding[] {
  const discounts = matcher(false);
  const fees = includeCharges ? matcher(true) : undefined;
  function collect(key: "allowances" | "charges", matches: ReturnType<typeof matcher>) {
    const header = invoice?.[key];
    if (Array.isArray(header)) {
      for (const a of header) {
        if (a) matches.add(undefined, {
          amount: a.amount, baseAmount: a.baseAmount, percentage: a.percentage,
          reason: a.reason, reasonCode: a.reasonCode, vatCategory: a.vatCategory, vatRate: a.vatRate,
        });
      }
    }
  }
  collect("allowances", discounts);
  if (fees) collect("charges", fees);
  if (Array.isArray(invoice?.lines)) {
    for (const line of invoice.lines) {
      const collectLine = (key: "allowances" | "charges", matches: ReturnType<typeof matcher>) => {
        const entries = line?.[key];
        if (!Array.isArray(entries) || !entries.length) return;
        const seen = new Set<string>();
        for (const a of entries) {
          if (a) matches.add(seen, {
            amount: a.amount, baseAmount: a.baseAmount, percentage: a.percentage,
            reason: a.reason, reasonCode: a.reasonCode, vatCategory: line.vatCategory, vatRate: line.vatRate,
          });
        }
      };
      collectLine("allowances", discounts);
      if (fees) collectLine("charges", fees);
    }
  }
  return discounts.findings().concat(fees?.findings() ?? []);
}

const totals = new Map<string, BusinessTerm>([
  ["LineExtensionAmount", "BT-106"], ["LineTotalAmount", "BT-106"], ["AllowanceTotalAmount", "BT-107"],
  ["ChargeTotalAmount", "BT-108"], ["TaxExclusiveAmount", "BT-109"], ["TaxBasisTotalAmount", "BT-109"],
  ["TaxInclusiveAmount", "BT-112"], ["GrandTotalAmount", "BT-112"], ["PrepaidAmount", "BT-113"],
  ["TotalPrepaidAmount", "BT-113"], ["RoundingAmount", "BT-114"], ["PayableRoundingAmount", "BT-114"],
  ["PayableAmount", "BT-115"], ["DuePayableAmount", "BT-115"],
]);

export function financialAdjustments(root: Node, invoice: InvoiceInput, includeCharges = false): FinancialFinding[] {
  const cii = root.namespace === rsm;
  const ns = cii ? ram : CBC;
  const header = cii ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement") : root;
  if (!header) return [];
  const discounts = matcher(false);
  const fees = includeCharges ? matcher(true) : undefined;
  const findings: FinancialFinding[] = [];
  // Visit only amounts in the invoice calculation. Payment instructions,
  // exchange rates and related documents can name other currencies.
  function check(node: Node | undefined, field: BusinessTerm) {
    if (!node || findings.length) return;
    const code = attr(node, "currencyID")?.trim();
    const accounting = field === "BT-111";
    const expected = accounting ? invoice.vatAccountingCurrency : invoice.currency;
    if (!expected || !code || code === expected || !CURRENCY_CODES_SET.has(code) || !CURRENCY_CODES_SET.has(expected)) return;
    findings.push({
      rule: "ATW-CURRENCY-MISMATCH", field, severity: "warning", location: location(node),
      message: accounting
        ? "The converted VAT total uses a different currency from the declared VAT accounting currency. Your VAT records may be wrong."
        : "An amount uses a different currency from the invoice. The figures can add up even if the payment amount is wrong.",
      fix: accounting
        ? "Check the VAT accounting currency and the converted VAT amount in your billing software. Export the invoice and check it again."
        : "Check the currency on the order. Verify the amount and any exchange rate before you change the currency code. Export the invoice and check it again.",
    });
  }
  function taxBreakdown(node: Node) {
    check(one(node, ns, cii ? "BasisAmount" : "TaxableAmount"), "BT-116");
    check(one(node, ns, cii ? "CalculatedAmount" : "TaxAmount"), "BT-117");
  }
  const total = cii ? one(header, ram, "SpecifiedTradeSettlementHeaderMonetarySummation")
    : one(header, CAC, "LegalMonetaryTotal");
  for (const child of total?.children ?? []) {
    const field = totals.get(child.local);
    if (field && child.namespace === ns) check(child, field);
  }
  if (cii) {
    for (const tax of childrenNamed(header, ram, "ApplicableTradeTax")) taxBreakdown(tax);
    if (total) {
      // The order of CII VAT totals is immaterial. When both use the same
      // currency the binding rules report the ambiguity, so avoid guessing.
      const amounts = childrenNamed(total, ram, "TaxTotalAmount");
      const primary = amounts.filter(t => attr(t, "currencyID")?.trim() === invoice.currency);
      for (const tax of amounts) {
        if (attr(tax, "currencyID")?.trim() === invoice.vatAccountingCurrency) continue;
        const secondary = invoice.vatAccountingCurrency && amounts.length === 2 && primary.length === 1 && tax !== primary[0];
        check(tax, secondary ? "BT-111" : "BT-110");
      }
    }
  } else {
    const amounts = childrenNamed(header, CAC, "TaxTotal");
    for (const tax of amounts) {
      const subtotals = childrenNamed(tax, CAC, "TaxSubtotal");
      const secondary = invoice.vatAccountingCurrency && amounts.length === 2 && !subtotals.length;
      check(one(tax, CBC, "TaxAmount"), secondary ? "BT-111" : "BT-110");
      for (const subtotal of subtotals) taxBreakdown(subtotal);
    }
  }

  function adjustments(parent: Node, line?: Node) {
    const entries = childrenNamed(parent, cii ? ram : CAC, cii ? "SpecifiedTradeAllowanceCharge" : "AllowanceCharge");
    if (!entries.length) return;
    const seen = line ? new Set<string>() : undefined;
    let seenFees: Set<string> | undefined;
    const inherited = cii ? one(parent, ram, "ApplicableTradeTax") : one(one(line, CAC, "Item"), CAC, "ClassifiedTaxCategory");
    const vatCategory = (tax?: Node) => text(tax, ns, cii ? "CategoryCode" : "ID");
    const vatRate = (tax?: Node) => text(tax, ns, cii ? "RateApplicablePercent" : "Percent");
    const inheritedCategory = vatCategory(inherited), inheritedRate = vatRate(inherited);
    for (const entry of entries) {
      const indicator = cii ? text(one(entry, ram, "ChargeIndicator"), udt, "Indicator") : text(entry, CBC, "ChargeIndicator");
      const amount = one(entry, ns, cii ? "ActualAmount" : "Amount");
      const basis = one(entry, ns, cii ? "BasisAmount" : "BaseAmount");
      const discount = indicator === "false" || indicator === "0";
      check(amount, line ? discount ? "BT-136" : "BT-141" : discount ? "BT-92" : "BT-99");
      check(basis, line ? discount ? "BT-137" : "BT-142" : discount ? "BT-93" : "BT-100");
      const matches = discount ? discounts : indicator === "1" || indicator === "true" ? fees : undefined;
      if (!matches || !amount || [amount, basis].some(n => n && (attr(n, "currencyID")?.trim() ?? invoice.currency) !== invoice.currency)) continue;
      const tax = line ? inherited : one(entry, cii ? ram : CAC, cii ? "CategoryTradeTax" : "TaxCategory");
      if (!discount && line) seenFees ??= new Set<string>();
      matches.add(discount ? seen : seenFees, {
        node: amount, amount: amount.text.trim(), baseAmount: basis?.text.trim(),
        percentage: text(entry, ns, cii ? "CalculationPercent" : "MultiplierFactorNumeric"),
        reason: text(entry, ns, cii ? "Reason" : "AllowanceChargeReason"),
        reasonCode: text(entry, ns, cii ? "ReasonCode" : "AllowanceChargeReasonCode"),
        vatCategory: line ? inheritedCategory : vatCategory(tax),
        vatRate: line ? inheritedRate : vatRate(tax),
        id: text(entry, ns, "ID"), sequence: text(entry, ns, "SequenceNumeric"),
      });
    }
  }
  adjustments(header);
  for (const line of sourceLines(root)) {
    if (cii) {
      const settlement = one(line, ram, "SpecifiedLineTradeSettlement");
      const agreement = one(line, ram, "SpecifiedLineTradeAgreement");
      check(one(one(settlement, ram, "SpecifiedTradeSettlementLineMonetarySummation"), ram, "LineTotalAmount"), "BT-131");
      check(one(one(agreement, ram, "NetPriceProductTradePrice"), ram, "ChargeAmount"), "BT-146");
      const gross = one(agreement, ram, "GrossPriceProductTradePrice");
      check(one(gross, ram, "ChargeAmount"), "BT-148");
      check(one(one(gross, ram, "AppliedTradeAllowanceCharge"), ram, "ActualAmount"), "BT-147");
      if (settlement) adjustments(settlement, line);
    } else {
      check(one(line, CBC, "LineExtensionAmount"), "BT-131");
      const price = one(line, CAC, "Price");
      check(one(price, CBC, "PriceAmount"), "BT-146");
      const discount = one(price, CAC, "AllowanceCharge");
      check(one(discount, CBC, "Amount"), "BT-147");
      check(one(discount, CBC, "BaseAmount"), "BT-148");
      adjustments(line, line);
    }
  }
  return findings.concat(discounts.findings(), fees?.findings() ?? []);
}
