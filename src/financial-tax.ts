import { invoiceTaxTotal } from "./amount-correction.js";
import { isCreditNote } from "./document-type.js";
import type { FinancialFinding } from "./financial-review.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { type RuleContext, totalsOutcomeOf } from "./rule-kit.js";
import { MAX_MONETARY_AMOUNT, toCents } from "./totals.js";
import type { InvoiceInput } from "./types.js";
import { attr, childrenNamed, type XmlElement } from "./xml-parse.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, rsm } = CII_NAMESPACES;
const taxable = new Set(["S", "L", "M"]);
const extension = "#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0";

export function at(node?: XmlElement) {
  if (!node) return {};
  const { line, column, path } = node;
  return { location: { line, column, path, exact: true } };
}

// Compare each group's signs independently. Mixed sales and credits can give
// the invoice total a different sign from either group's VAT.
function checkSign(out: FinancialFinding[], base?: bigint, vat?: bigint, node?: XmlElement) {
  if (!base || !vat || (base < 0n) === (vat < 0n)) return;
  out.push({
    rule: "ATW-VAT-SIGN", field: "BT-117", severity: "warning",
    message: "The VAT and taxable amount in this group have opposite signs. This can change the amount due.",
    fix: "Compare this VAT group with the original sale or credit. Check both signs in your invoicing software before sending.",
    ...at(node),
  });
}

function checkPayment(out: FinancialFinding[], paid: bigint, gross: bigint, adjustment: bigint, node?: XmlElement) {
  if (gross < 0n || gross + adjustment < 0n || paid <= gross + adjustment) return;
  out.push({
    rule: "ATW-OVERPAYMENT", field: "BT-113", severity: "warning",
    message: "The recorded prepayment exceeds the adjusted invoice total. The buyer may have a credit.",
    fix: "Check deposits and payments against your ledger. Confirm any remaining credit before collecting or refunding money.",
    ...at(node),
  });
}

export function one(parent: XmlElement | undefined, ns: string, name: string) {
  const nodes = parent && childrenNamed(parent, ns, name);
  return nodes?.length === 1 ? nodes[0] : undefined;
}

function value(node?: XmlElement) {
  return node && !node.children.length ? node.text.trim() : "";
}

// Read the original cents even when the number-based model has lost precision.
// Bound operands as in exact-document and skip ambiguous or malformed amounts.
export function cents(node: XmlElement | undefined, currency: string) {
  if (!node || (attr(node, "currencyID")?.trim() ?? currency) !== currency) return;
  const raw = value(node);
  if (raw.length > 100) return;
  const m = /^([+-]?)(\d*)(?:\.(\d{0,2}))?$/.exec(raw);
  if (!m || !(m[2] || m[3])) return;
  return BigInt((m[2] || "0") + (m[3] ?? "").padEnd(2, "0")) * (m[1] === "-" ? -1n : 1n);
}

export function financialTax(root: XmlElement, invoice: InvoiceInput): FinancialFinding[] {
  const out: FinancialFinding[] = [];
  const cii = root.namespace === rsm;
  const ns = cii ? ram : CBC;
  const header = cii
    ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement")
    : root;
  const currency = invoice.currency;
  if (!header || !/^[A-Z]{3}$/.test(currency) ||
      value(one(header, ns, cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode")) !== currency) return out;
  const tax = cii ? header : invoiceTaxTotal(root, currency, invoice.vatAccountingCurrency, "review")?.primary;
  if (tax) for (const group of childrenNamed(tax, cii ? ram : CAC, cii ? "ApplicableTradeTax" : "TaxSubtotal")) {
    const category = cii ? group : one(group, CAC, "TaxCategory");
    const scheme = cii ? one(group, ram, "TypeCode") : one(one(category, CAC, "TaxScheme"), CBC, "ID");
    const code = value(one(category, ns, cii ? "CategoryCode" : "ID"));
    const rate = value(one(category, ns, cii ? "RateApplicablePercent" : "Percent"));
    if (value(scheme).toUpperCase() !== "VAT" || !taxable.has(code) || rate.length > 100 ||
        !/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(rate) || !/[1-9]/.test(rate)) continue;
    const base = one(group, ns, cii ? "BasisAmount" : "TaxableAmount");
    const vat = one(group, ns, cii ? "CalculatedAmount" : "TaxAmount");
    checkSign(out, cents(base, currency), cents(vat, currency), vat);
  }

  if (root.local === "CreditNote" || isCreditNote(invoice)) return out;
  const summary = cii ? one(header, ram, "SpecifiedTradeSettlementHeaderMonetarySummation")
    : one(header, CAC, "LegalMonetaryTotal");
  const payment = one(summary, ns, cii ? "TotalPrepaidAmount" : "PrepaidAmount");
  const paid = cents(payment, currency);
  if (!summary || !paid || paid < 0n) return out;
  const gross = cents(one(summary, ns, cii ? "GrandTotalAmount" : "TaxInclusiveAmount"), currency);
  const rounding = childrenNamed(summary, ns, cii ? "RoundingAmount" : "PayableRoundingAmount");
  let adjustment = rounding.length ? cents(rounding[0], currency) : 0n;
  if (gross === undefined || adjustment === undefined || rounding.length > 1) return out;
  // BR-DEX-09 adds the extension's signed third-party payments to the balance.
  if (!cii) for (const extra of childrenNamed(root, CAC, "PrepaidPayment")) {
    if (!invoice.declaredTotals?.specificationIdentifier?.endsWith(extension)) return out;
    const amount = cents(one(extra, CBC, "PaidAmount"), currency);
    if (amount === undefined) return out;
    adjustment += amount;
  }
  checkPayment(out, paid, gross, adjustment, payment);
  return out;
}

export function modelCents(n: number | undefined) {
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > MAX_MONETARY_AMOUNT ||
      Number(n.toFixed(2)) !== n) return;
  return toCents(n);
}

export function financialTaxInput(invoice: InvoiceInput, ctx?: RuleContext): FinancialFinding[] {
  const out: FinancialFinding[] = [];
  const groups = invoice.declaredTotals?.subtotals;
  if (Array.isArray(groups)) for (const group of groups) {
    if (taxable.has(group?.category ?? "") && typeof group.rate === "number" &&
        Number.isFinite(group.rate) && group.rate > 0) {
      checkSign(out, modelCents(group.taxableAmount), modelCents(group.taxAmount));
    }
  }
  const profile = invoice.declaredTotals?.specificationIdentifier;
  const paid = modelCents(invoice.paidAmount);
  if (!paid || paid < 0n || (invoice.invoiceTypeCode !== undefined && typeof invoice.invoiceTypeCode !== "string") ||
      isCreditNote(invoice) || !Array.isArray(invoice.lines) || !invoice.lines.length ||
      (profile !== undefined && (typeof profile !== "string" || profile.endsWith(extension)))) return out;
  const rounding = modelCents(invoice.roundingAmount === undefined ? 0 : invoice.roundingAmount);
  const gross = modelCents(totalsOutcomeOf(invoice, ctx).totals?.taxInclusiveAmount);
  if (gross !== undefined && rounding !== undefined) checkPayment(out, paid, gross, rounding);
  return out;
}
