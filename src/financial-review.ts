import type { RuleContext } from "./rule-kit.js";
import type { InvoiceInput, BusinessTerm, TeachingError } from "./types.js";
import type { XmlElement } from "./xml-parse.js";
import { financialTax, financialTaxInput } from "./financial-tax.js";
import { financialExtras } from "./financial-extras.js";
import { financialTerms } from "./financial-terms.js";

export type FinancialFinding = {
  rule: "ATW-DUPLICATE-CHARGE" | "ATW-VAT-SIGN" | "ATW-OVERPAYMENT" | "ATW-DUPLICATE-DISCOUNT" | "ATW-CURRENCY-MISMATCH";
  field: BusinessTerm;
  message: string;
  fix: string;
  severity: "warning";
  location?: TeachingError["location"];
};

export function requiresFinancialReview(finding: TeachingError): boolean {
  return finding.rule === "ATW-LARGE-ROUNDING" || finding.rule === "ATW-NEGATIVE-PREPAYMENT" ||
    finding.rule === "ATW-DUPLICATE-CHARGE" || finding.rule === "ATW-DE-VAT-RATE" ||
    finding.rule === "ATW-VAT-SIGN" || finding.rule === "ATW-OVERPAYMENT" ||
    finding.rule === "ATW-DUPLICATE-DISCOUNT" || finding.rule === "ATW-CURRENCY-MISMATCH";
}

export function financialReview(invoice: InvoiceInput, root?: XmlElement, ctx?: RuleContext): TeachingError[] {
  const tax = root ? financialTax(root, invoice) : financialTaxInput(invoice, ctx);
  return [
    ...tax.map(f => ({ ...f, docsUrl: "https://github.com/attestwire/en16931#financial-checks" })),
    ...financialExtras(invoice, root, ctx),
    ...financialTerms(invoice, root),
  ];
}
