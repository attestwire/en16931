import { looksLikeFractionRate } from "./rule-kit.js";
import { isCreditNote } from "./document-type.js";
import { at, one } from "./financial-tax.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { sourceLines } from "./line-arithmetic.js";
import { roundTo, VAT_RATE_DECIMALS } from "./totals.js";
import { childrenNamed, type XmlElement } from "./xml-parse.js";
import type { BusinessTerm, InvoiceInput, TeachingError } from "./types.js";

const docsUrl = "https://github.com/attestwire/en16931#financial-checks";

function calendar(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

// Narrow plausibility check for ordinary domestic sales. No inference about
// the legal place of supply or eligibility for a particular rate.
function domesticSale(inv: InvoiceInput) {
  if (inv.seller?.address?.countryCode !== "DE" || inv.buyer?.address?.countryCode !== "DE" ||
      (inv.deliverTo && inv.deliverTo.countryCode !== "DE") ||
      [inv.seller.vatId, inv.buyer.vatId].some(id => id && !/^DE\d{9}$/.test(id)) ||
      inv.invoiceTypeCode && inv.invoiceTypeCode !== "380") return false;
  if (Array.isArray(inv.lines) && inv.lines.some(line => line?.period &&
      [line.period.startDate, line.period.endDate].some(d => d !== undefined && (!calendar(d) || d < "2021-01-01")))) return false;
  return [inv.issueDate, inv.taxPointDate, inv.deliveryDate, inv.invoicingPeriod?.startDate,
    inv.invoicingPeriod?.endDate].every(d => d === undefined || (calendar(d) && d >= "2021-01-01"));
}

function unusual(category: unknown, rate: unknown) {
  return category === "S" && typeof rate === "number" && Number.isFinite(rate) && rate > 0 && !looksLikeFractionRate(category, rate) && rate !== 7 && rate !== 19;
}

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, rsm, udt } = CII_NAMESPACES;

// Check the rate that will actually be written. Imported rates, including
// rates in a stated breakdown, retain their original precision.
function modelRate(inv: InvoiceInput): BusinessTerm | undefined {
  const groups = inv.declaredTotals?.subtotals;
  if (Array.isArray(groups) && groups.some(g => unusual(g?.category, g?.rate))) return "BT-119";
  for (const [key, field] of [["lines", "BT-152"], ["allowances", "BT-96"], ["charges", "BT-103"]] as const) {
    const entries = inv[key];
    if (Array.isArray(entries) && entries.some(e => typeof e?.vatRate === "number" &&
        Number.isFinite(e.vatRate) && unusual(e.vatCategory, roundTo(e.vatRate, VAT_RATE_DECIMALS)))) return field;
  }
}

function sourceRate(root: XmlElement, header: XmlElement, cii: boolean) {
  const ns = cii ? ram : CBC;
  function rate(tax?: XmlElement) {
    const scheme = cii ? one(tax, ram, "TypeCode") : one(one(tax, CAC, "TaxScheme"), CBC, "ID");
    if (scheme?.text.trim().toUpperCase() !== "VAT") return;
    const category = one(tax, ns, cii ? "CategoryCode" : "ID")?.text.trim();
    const node = one(tax, ns, cii ? "RateApplicablePercent" : "Percent");
    if (!node || node.children.length || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(node.text.trim())) return;
    return unusual(category, Number(node.text)) ? node : undefined;
  }
  for (const total of cii ? [header] : childrenNamed(header, CAC, "TaxTotal")) {
    for (const group of childrenNamed(total, cii ? ram : CAC, cii ? "ApplicableTradeTax" : "TaxSubtotal")) {
      const node = rate(cii ? group : one(group, CAC, "TaxCategory"));
      if (node) return { field: "BT-119", ...at(node) } as const;
    }
  }
  for (const line of sourceLines(root)) {
    const node = rate(cii ? one(one(line, ram, "SpecifiedLineTradeSettlement"), ram, "ApplicableTradeTax")
      : one(one(line, CAC, "Item"), CAC, "ClassifiedTaxCategory"));
    if (node) return { field: "BT-152", ...at(node) } as const;
  }
  for (const entry of childrenNamed(header, cii ? ram : CAC, cii ? "SpecifiedTradeAllowanceCharge" : "AllowanceCharge")) {
    const node = rate(cii ? one(entry, ram, "CategoryTradeTax") : one(entry, CAC, "TaxCategory"));
    if (!node) continue;
    const flag = (cii ? one(one(entry, ram, "ChargeIndicator"), udt, "Indicator")
      : one(entry, CBC, "ChargeIndicator"))?.text.trim();
    if (flag === "true" || flag === "1") return { field: "BT-103", ...at(node) } as const;
    if (flag === "false" || flag === "0") return { field: "BT-96", ...at(node) } as const;
  }
}

export function financialTerms(inv: InvoiceInput, root?: XmlElement): TeachingError[] {
  const findings: TeachingError[] = [];
  if (root?.local === "CreditNote" || !calendar(inv.issueDate) ||
      (inv.invoiceTypeCode !== undefined && typeof inv.invoiceTypeCode !== "string") || isCreditNote(inv)) return findings;
  const cii = root?.namespace === rsm;
  const header = cii ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement") : root;
  if (calendar(inv.dueDate) && inv.dueDate < inv.issueDate) {
    const due = cii ? one(one(one(header, ram, "SpecifiedTradePaymentTerms"), ram, "DueDateDateTime"), udt, "DateTimeString")
      : one(header, CBC, "DueDate") ?? one(one(header, CAC, "PaymentMeans"), CBC, "PaymentDueDate");
    findings.push({
      rule: "ATW-EARLY-DUE-DATE", field: "BT-9", severity: "warning", docsUrl,
      ...at(due?.text.trim() === (cii ? inv.dueDate.replace(/-/g, "") : inv.dueDate) ? due : undefined),
      message: "Payment is due before the invoice date. The buyer may see the invoice as overdue.",
      fix: "Check both dates against the agreed payment terms. Keep the earlier date if you agreed to payment in advance.",
    });
  }
  if (!domesticSale(inv)) return findings;
  const source = root && header ? sourceRate(root, header, cii) : undefined;
  const field = root ? source?.field : modelRate(inv);
  if (field) {
    findings.push({
      rule: "ATW-DE-VAT-RATE", field, ...source, severity: "warning", docsUrl,
      message: "The VAT rate differs from the usual German rates of 19% and 7%. This can change the amount due.",
      fix: "Check where and when the supply was taxable and which rate applies to the item. Special rates can be correct.",
    });
  }
  return findings;
}
