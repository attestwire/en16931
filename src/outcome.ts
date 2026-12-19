// Keep raw findings, filenames and customer identifiers out of every URL.
// Deliberately takes no document, key or result and never opens the link.
export function invoiceHelp() {
  return {
    check: "https://attestwire.com/playground#own",
    review: "https://attestwire.com/fix",
    feedback: "https://attestwire.com/invoice-feedback#npm",
  } as const;
}
