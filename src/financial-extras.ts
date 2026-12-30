import { isCreditNote } from "./document-type.js";
import { financialAdjustments, financialAdjustmentInput } from "./financial-adjustments.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { type RuleContext, totalsOutcomeOf } from "./rule-kit.js";
import { at, cents, modelCents, one } from "./financial-tax.js";
import type { InvoiceInput, TeachingError } from "./types.js";
import type { XmlElement } from "./xml-parse.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, rsm } = CII_NAMESPACES;
const docsUrl = "https://github.com/attestwire/en16931#financial-checks";

/** Review the signed balance adjustments and match both types of fee in one XML pass. */
export function financialExtras(invoice: InvoiceInput, root?: XmlElement, ctx?: RuleContext): TeachingError[] {
  const adjustments = root ? financialAdjustments(root, invoice, true) : financialAdjustmentInput(invoice, true);
  const out: TeachingError[] = adjustments.map(f => ({ ...f, docsUrl }));
  const currency = invoice?.currency;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return out;
  const cii = root?.namespace === rsm;
  const ns = cii ? ram : CBC;
  const header = cii ? one(one(root, rsm, "SupplyChainTradeTransaction"), ram, "ApplicableHeaderTradeSettlement") : root;
  if (root && one(header, ns, cii ? "InvoiceCurrencyCode" : "DocumentCurrencyCode")?.text.trim() !== currency) return out;
  const summary = cii ? one(header, ram, "SpecifiedTradeSettlementHeaderMonetarySummation")
    : one(header, CAC, "LegalMonetaryTotal");
  const rounding = one(summary, ns, cii ? "RoundingAmount" : "PayableRoundingAmount");
  const adjustment = root ? cents(rounding, currency) : modelCents(invoice.roundingAmount);
  // One whole invoice currency unit is a review threshold, not a legal limit.
  if (adjustment !== undefined && (adjustment <= -100n || adjustment >= 100n)) {
    out.push({
      rule: "ATW-LARGE-ROUNDING", severity: "warning", field: "BT-114", docsUrl,
      message: "Rounding changes the balance by at least one whole currency unit. It may hide a missing charge or discount.",
      fix: "Check the rounding policy for this currency. Compare the balance with the order and payment records before you change it.",
      ...at(rounding),
    });
  }
  const payment = one(summary, ns, cii ? "TotalPrepaidAmount" : "PrepaidAmount");
  const paid = root ? cents(payment, currency) : modelCents(invoice.paidAmount);
  if (!paid || paid >= 0n || root?.local === "CreditNote" ||
      (invoice.invoiceTypeCode !== undefined && typeof invoice.invoiceTypeCode !== "string") ||
      isCreditNote(invoice)) return out;
  const gross = root ? cents(one(summary, ns, cii ? "GrandTotalAmount" : "TaxInclusiveAmount"), currency)
    : modelCents(totalsOutcomeOf(invoice, ctx).totals?.taxInclusiveAmount);
  if (gross !== undefined && gross >= 0n) {
    out.push({
      rule: "ATW-NEGATIVE-PREPAYMENT", severity: "warning", field: "BT-113", docsUrl,
      message: "The prepayment is negative. Subtracting it increases the amount due.",
      fix: "Check the deposit and any payment reversal in your ledger. Confirm the sign in your billing software before collecting payment.",
      ...at(payment),
    });
  }
  return out;
}
