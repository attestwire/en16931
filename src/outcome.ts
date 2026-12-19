// Keep raw findings, filenames and customer identifiers out of every URL.
// Deliberately takes no document, key or result and never opens the link.
export function invoiceHelp() {
  return {
    check: "https://attestwire.com/playground#own",
    review: "https://attestwire.com/fix",
    feedback: "https://attestwire.com/invoice-feedback#npm",
  } as const;
}

import type { DocumentValidation } from "./validate.js";

/** A local checklist. Only the invoice is inspected. Never queries a directory. */
export function deliveryReadiness(result: DocumentValidation) {
  const endpoint = result.invoice?.buyer?.electronicAddress;
  const address = endpoint?.schemeId?.trim() && endpoint.value?.trim() ? "present" : "missing";
  const blocked = !result.invoice || !result.valid || result.verdicts?.strictValid === false;
  const nextAction = blocked ? "Review the blocking errors in strict mode. Correct the source invoice and export it again."
    : result.warnings.length || result.unmapped.length ? "Review the warnings and any fields we could not check before sending."
    : address === "missing" ? "For Peppol, ask the buyer for their address and scheme before sending."
    : "For Peppol, confirm the buyer’s address and document support with your access point. Keep the delivery receipt and the buyer’s reply.";
  return {
    document: blocked ? "blocked" : result.warnings.length || result.unmapped.length ? "review" : "passed",
    buyerAddress: result.invoice ? address : "unknown",
    registration: "unchecked", delivery: "unknown", recipientAcceptance: "unknown", payment: "unknown", nextAction,
  } as const;
}
