/**
 * Offline object preflight for domestic French B2B. Checks represented facts
 * only. The full XML-level FNFE checks live in the optional proof module.
 * Source and version are documented in proof/FRANCE.md.
 */
import type { InvoiceInput } from "../types.js";
import { isValidSiren, isValidSiret } from "../identifiers.js";
import { isIsoDate } from "../rule-kit.js";

export type FrenchInput = Pick<InvoiceInput, "seller" | "buyer"> & Partial<InvoiceInput>;
export interface FrenchFinding { field: string; rule: string; message: string }
const contexts = new Set("B1 S1 M1 B2 S2 M2 S3 B4 S4 M4 S5 S6 B7 S7 B8 S8 M8 B9 S9 M9".split(" "));
const types = new Set("380 389 393 501 386 500 384 471 472 473 261 262 381 396 502 503".split(" "));
const rates = new Set([0, 0.9, 1.05, 1.75, 2.1, 5.5, 7, 8.5, 9.2, 9.6, 10, 13, 19.6, 20, 20.6]);
const attachments = new Set("RIB LISIBLE FEUILLE_DE_STYLE PJA BORDEREAU_SUIVI DOCUMENT_ANNEXE BON_LIVRAISON BON_COMMANDE BORDEREAU_SUIVI_VALIDATION ETAT_ACOMPTE FACTURE_PAIEMENT_DIRECT RECAPITULATIF_COTRAITANCE".split(" "));

export function checkFrenchInvoice(invoice: FrenchInput, billingContext: string) {
  const findings: FrenchFinding[] = [];
  function add(rule: string, field: string, message: string) {
    findings.push({ field, rule, message });
  }
  if (!contexts.has(billingContext))
    add("BR-FR-08", "BT-23", "Provide a French billing context, such as S1 for an ordinary service.");
  // Keep the original party-only contract when callers have no document yet.
  const document = invoice?.invoiceNumber !== undefined || invoice?.lines !== undefined || invoice?.issueDate !== undefined;
  const type = invoice?.invoiceTypeCode ?? "380";
  const selfBilled = ["389","501","500","471","473","261","502"].includes(type);
  for (const role of ["seller", "buyer"] as const) {
    const party = invoice?.[role];
    const seller = role === "seller";
    const field = seller ? "BT-30" : "BT-47";
    const endpointField = seller ? "BT-34" : "BT-49";
    if (party?.address?.countryCode !== "FR")
      throw new TypeError("French domestic B2B checks require two French parties.");
    const id = party.legalRegistrationId;
    if (typeof id !== "string" || !/^[0-9]{9}$/.test(id) || !isValidSiren(id) || id === "000000000") {
      add(seller ? "BR-FR-10" : "BR-FR-11", field, "Supply the nine-digit SIREN with valid check digits.");
      continue;
    }
    if (party.legalRegistrationSchemeId !== "0002")
      add(seller ? "BR-FR-10" : "BR-FR-11", field + "-1", "Use scheme 0002 for a SIREN.");
    const vat = String(party.vatId ?? "").replace(/\s/g, "").toUpperCase();
    if (vat.startsWith("FR") && (!/^FR[A-Z0-9]{2}\d{9}$/.test(vat) || vat.slice(4) !== id ||
        (/^FR\d{11}$/.test(vat) && Number(vat.slice(2,4)) !== (12 + 3 * (Number(id) % 97)) % 97)))
      add("ATW-FR-VAT", seller ? "BT-31" : "BT-48", "Check the French VAT number against the SIREN.");
    const identifier = party.identifier;
    if (identifier?.schemeId === "0009" && (typeof identifier.value !== "string" || !identifier.value.startsWith(id) || !isValidSiret(identifier.value)))
      add("BR-FR-09", seller ? "BT-29" : "BT-46", "Check the SIRET and its nine-digit SIREN prefix.");
    const endpoint = party.electronicAddress;
    if (document && (typeof endpoint?.value !== "string" || !endpoint.value.trim()))
      add(seller ? "BR-FR-13" : "BR-FR-12", endpointField, "Supply the electronic invoicing address for this party.");
    if (endpoint) {
      if (endpoint.value?.length > 125)
        add("BR-FR-25", endpointField, "An electronic invoice address is limited to 125 characters.");
      if (document && seller === selfBilled && endpoint.schemeId !== "0225")
        add(seller ? "BR-FR-22" : "BR-FR-21", endpointField, "Use scheme 0225 for the receiving party on a domestic B2B invoice.");
      if (endpoint.schemeId === "0225") {
        if (!/^[A-Za-z0-9+_.-]+$/.test(endpoint.value))
          add("BR-FR-23", endpointField, "Use letters, digits, plus signs, hyphens, dots or underscores in a 0225 address.");
        if (!String(endpoint.value).startsWith(id))
          add("ATW-FR-ROUTING", endpointField, "The French routing address must start with the party SIREN.");
      }
    }
  }
  const number = (value: string | undefined, field: string) => {
    if (value && value.length > 35) add("BR-FR-01", field, "An invoice number is limited to 35 characters.");
    if (!value || !/^[A-Za-z0-9+_/-]+$/.test(value))
      add("BR-FR-02", field, "Use an invoice number containing letters, digits, plus signs, hyphens, underscores or slashes.");
  };
  const date = (value: string | undefined, field: string) => {
    if (value === undefined || (isIsoDate(value) && value.startsWith("20"))) return;
    const leapDay = /^(20[0-9]{2})-02-29$/.exec(value);
    add("BR-FR-03", field, leapDay
      ? leapDay[1] + " is not a leap year. February ends on the 28th. Confirm the actual date on the source invoice."
      : "Supply a real date from 2000 through 2099 in YYYY-MM-DD format.");
  };
  if (document) {
    number(invoice.invoiceNumber, "BT-1");
    date(invoice.issueDate ?? "", "BT-2");
  }
  date(invoice.taxPointDate, "BT-7");
  date(invoice.dueDate, "BT-9");
  date(invoice.deliveryDate, "BT-72");
  date(invoice.invoicingPeriod?.startDate, "BT-73");
  date(invoice.invoicingPeriod?.endDate, "BT-74");
  const refs = invoice.precedingInvoices ?? [];
  for (const ref of refs) {
    number(ref.invoiceNumber, "BT-25");
    date(ref.issueDate, "BT-26");
  }
  if (!types.has(type)) add("BR-FR-04", "BT-3", "Choose a document type supported by the French invoice profile.");
  if (type === "262" && (!invoice.contractReference || !invoice.invoicingPeriod?.startDate || !invoice.invoicingPeriod?.endDate))
    add("BR-FR-CO-03", "BT-12", "A global discount credit note needs a contract reference and a complete billing period.");
  if (["384","471","472","473"].includes(type) && refs.length !== 1)
    add("BR-FR-CO-04", "BT-25", "A corrective invoice must reference exactly one previous invoice.");
  const advance = ["386","500","503"].includes(type);
  const settled = ["B2","S2","M2"].includes(billingContext);
  if (!advance && !settled && invoice.issueDate && invoice.dueDate && invoice.dueDate < invoice.issueDate)
    add("BR-FR-CO-07", "BT-9", "The due date cannot precede the issue date for this billing context.");
  if (advance && ["B4","S4","M4"].includes(billingContext))
    add("BR-FR-CO-08", "BT-23", "A final invoice after a deposit cannot itself be an advance invoice.");
  if (document && settled) {
    const totals = invoice.declaredTotals;
    if (!invoice.dueDate || invoice.paidAmount == null ||
        (totals?.payableAmount != null && totals.payableAmount !== 0) ||
        (totals?.taxInclusiveAmount != null && totals.taxInclusiveAmount !== invoice.paidAmount))
      add("BR-FR-CO-09", "BT-23", "For a paid invoice supply a due date, full paid amount and a zero outstanding balance.");
  }
  if (invoice.currency && invoice.currency !== "EUR" &&
      (invoice.vatAccountingCurrency !== "EUR" || !Number.isFinite(invoice.taxAmountInAccountingCurrency)))
    add("BR-FR-CO-12", "BT-6", "For a non-euro invoice, supply the VAT accounting currency EUR and the VAT amount in euros.");
  for (const [items, categoryField, rateField, label] of [
    [invoice.lines, "BT-151", "BT-152", "Line"],
    [invoice.allowances, "BT-95", "BT-96", "Allowance"],
    [invoice.charges, "BT-102", "BT-103", "Charge"],
  ] as const) {
    items?.forEach((item, i) => {
      if (item.vatCategory != null && !["S","E","AE","K","G","O","Z"].includes(item.vatCategory))
        add("BR-FR-15", categoryField, label + " " + (i + 1) + " has an unsupported French VAT category.");
      if (item.vatRate != null && !rates.has(item.vatRate))
        add("BR-FR-16", rateField, label + " " + (i + 1) + " has a VAT rate outside the French list. Confirm the applicable rate.");
    });
  }
  let readable = 0;
  for (const doc of invoice.supportingDocuments ?? []) {
    if (doc.description === "LISIBLE") readable++;
    if (doc.description && !attachments.has(doc.description))
      add("BR-FR-17", "BT-123", "Use a French attachment code, such as BON_COMMANDE for a purchase order.");
  }
  if (readable > 1) add("BR-FR-18", "BT-123", "Only one readable copy may be marked LISIBLE.");
  return { passed: findings.length === 0, findings };
}
