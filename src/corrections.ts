import {validate, type DocumentValidation, type DocumentFinding} from "./validate.js";
import type {Party} from "./types.js";

type Input = string | Uint8Array | ArrayBuffer;
type Failure = "unreadable" | "identity_missing";
type Snapshot = {key: string; scope: string; errors: Map<string,number>};
type Read = Snapshot | {reason: Failure;valid:boolean};

function party(p: Party) {
  return [p.name, p.legalName, p.tradingName, p.address?.countryCode, p.vatId, p.taxRegistrationId,
    p.legalRegistrationId, p.legalRegistrationSchemeId, p.identifier?.schemeId, p.identifier?.value];
}

// Never retain the parsed invoice, extracted text, snippets, paths or messages.
function snapshot(result: DocumentValidation): Read {
  const i = result.invoice;
  if (!i) return {reason:"unreadable",valid:false};
  if (!i.invoiceNumber?.trim() || !i.invoiceTypeCode?.trim() || !i.currency?.trim() ||
      !i.seller?.name?.trim() || !i.buyer?.name?.trim() || !result.customizationId?.trim() ||
      result.unmapped.some(e => e.kind === "unknown" && /(?:^|:)(?:ID|Name|RegistrationName|TypeCode|InvoiceTypeCode|CreditNoteTypeCode|CustomizationID|AccountingSupplierParty|AccountingCustomerParty|BuyerTradeParty|SellerTradeParty|ExchangedDocument)$/.test(e.name))) {
    return {reason:"identity_missing",valid:result.valid};
  }
  const key = JSON.stringify([i.invoiceNumber,i.invoiceTypeCode,i.currency,party(i.seller),party(i.buyer)]);
  const scope = JSON.stringify([result.syntax,result.profile,result.customizationId.trim()]);
  if (key.length + scope.length > 4096) return {reason:"identity_missing",valid:result.valid};
  const errors = new Map<string,number>();
  for (const {rule} of result.errors) errors.set(rule,(errors.get(rule) ?? 0)+1);
  return {key,scope,errors};
}

export interface InvoiceComparison {
  comparable: boolean;
  reason: "matched" | Failure | "different_invoice" | "profile_changed";
  previousValid: boolean;
  currentValid: boolean;
  resolved: string[];
  remaining: string[];
  newIssues: string[];
  recipientAcceptance: "unknown";
  nextAction: string;
}

const actions = {
  unreadable: "We couldn’t read both files. Export each invoice as XML and compare again.",
  identity_missing: "We couldn’t confirm the invoice details. Check the invoice number, parties, currency, type and specification before comparing again.",
  different_invoice: "These exports have different invoice details. Choose two versions of the same invoice to see what changed.",
  profile_changed: "These files use different formats or rule sets. Compare exports with the same format and specification.",
};

function compare(previous: Read, current: Read): InvoiceComparison {
  const result: InvoiceComparison = {
    comparable:false, reason:"matched", previousValid:"errors" in previous ? !previous.errors.size : previous.valid,
    currentValid:"errors" in current ? !current.errors.size : current.valid, resolved:[],remaining:[],newIssues:[],
    recipientAcceptance:"unknown", nextAction:"",
  };
  if ("reason" in previous || "reason" in current || previous.key !== current.key || previous.scope !== current.scope) {
    result.reason = "reason" in previous ? previous.reason : "reason" in current ? current.reason :
      previous.key !== current.key ? "different_invoice" : "profile_changed";
    result.nextAction = actions[result.reason];
    return result;
  }
  result.comparable = true;
  for (const id of new Set([...previous.errors.keys(),...current.errors.keys()])) {
    const a = previous.errors.get(id) ?? 0, b = current.errors.get(id) ?? 0;
    for (let n=0;n<Math.max(a,b);n++)
      (n>=a ? result.newIssues : n>=b ? result.resolved : result.remaining).push(id);
  }
  result.nextAction = result.currentValid ?
    "No blocking errors remain. Review any warnings and check the buyer’s reply for acceptance." :
    "Run validate on the latest export. Follow the first error’s fix in your invoicing software, export again and recheck.";
  return result;
}

/** Compare strict blocking rule counts. An occurrence dropping out does not prove a specific line was fixed. */
export function compareInvoices(previous: Input,current: Input): InvoiceComparison {
  return compare(snapshot(validate(previous)),snapshot(validate(current)));
}

function prevention(rule: string) {
  switch (rule) {
    case "AW-PARSE": return "Export the original invoice as UBL or CII XML and check that the file opens.";
    case "AW-PDF": return "Ask for the invoice XML or a Factur-X PDF that includes it.";
    case "AW-SIZE": return "Remove unnecessary attachments in the source software and export the invoice again.";
    case "AW-PROFILE-SUBSET": return "Export a complete EN 16931 or EXTENDED invoice so all required fields can be checked.";
    case "BR-01": return "Confirm the specification your buyer requires and include its identifier in the export settings.";
    case "BR-02": return "Use the invoice number assigned in your accounting software.";
    case "BR-03": return "Check the issue date against the original invoice and save it before export.";
    case "BR-05": return "Set the invoice currency to the three-letter code for the agreed currency.";
    case "BR-06": return "Save the seller’s registered name in your business settings.";
    case "BR-07": return "Confirm the buyer’s registered name and save it in the customer record.";
    case "BR-08": return "Save the seller’s postal address in your business settings.";
    case "BR-10": return "Confirm the buyer’s postal address and save it in the customer record.";
    case "BR-09":
    case "BR-11": return "Check that the postal address has a two-letter country code.";
    case "BR-12": return "Include the sum of the net line amounts in the invoice totals.";
    case "BR-13": return "Include the invoice total before VAT in the export.";
    case "BR-14": return "Include the invoice total with VAT in the export.";
    case "BR-15": return "Include the amount due after prepayments and rounding in the export.";
    case "BR-16": return "Include at least one line for the goods or services invoiced.";
    case "BR-CO-10": return "Check that the sum of the line totals equals the net line total on the invoice.";
    case "BR-CO-13": return "Check that the total before VAT includes all invoice charges and deducts all invoice allowances.";
    case "BR-CO-14": return "Add the VAT amounts for each category and compare the sum with the invoice VAT total.";
    case "BR-CO-15": return "Check that the export states VAT once in the invoice currency and adds it to the total before VAT.";
    case "BR-CO-16": return "Check the amount due against the total including VAT, less prepayments, plus any rounding adjustment.";
    case "BR-S-09":
    case "BR-CO-17": return "Check the VAT calculation and rounding for each taxable subtotal.";
    case "BR-DE-1": return "Include the agreed payment instructions in the invoice.";
    case "BR-DE-2":
    case "BR-DE-5":
    case "BR-DE-6":
    case "BR-DE-7": return "Include the seller’s contact name, phone number and email address so the buyer can ask about the invoice.";
    case "BR-DE-3":
    case "BR-DE-4": return "Save the seller’s city and postal code in the business address.";
    case "BR-DE-8":
    case "BR-DE-9": return "Save the buyer’s city and postal code in the customer record.";
    case "BR-DE-10":
    case "BR-DE-11": return "Check that the delivery address includes a city and postal code.";
    case "BR-DE-15": return "Ask the buyer for their reference and require it before exporting an XRechnung invoice.";
    case "BR-DE-19": return "Confirm the IBAN against the seller’s verified payment instructions before exporting again.";
    case "ATW-XSD-CII-SEQUENCE":
    case "ATW-XSD-UBL-STRUCTURE": return "Check the XML line in the finding. Verify the element’s parent, position and required attributes in your export template.";
    case "UBL-SR-26": return "Check the payment instructions and keep at most one PaymentID per PaymentMeans group.";
    case "DE-R-007": return "Include the seller’s contact email in Contact/ElectronicMail when the buyer and seller both have German postal addresses.";
    case "DE-R-009": return "Include the buyer’s postcode in PostalAddress/PostalZone when the buyer and seller both have German postal addresses.";
    case "DE-R-010": return "Include the delivery city in CityName when the buyer and seller both have German postal addresses.";
    case "DE-R-011": return "Include the delivery postcode in PostalZone when the buyer and seller both have German postal addresses.";
    case "PEPPOL-EN16931-R008": return "For an empty CII delivery group, check the ram prefix. For other fields, supply the value or omit the element if optional.";
    case "PEPPOL-EN16931-R130": return "Confirm the price and billed quantity use the same unit on this line.";
    case "PEPPOL-EN16931-R040": return "Multiply the base amount by the percentage and divide by 100. Compare the result with the discount or charge.";
    case "PEPPOL-EN16931-R041": return "Include the base amount used to calculate the discount or charge.";
    case "PEPPOL-EN16931-R042": return "Include the percentage used to calculate the discount or charge.";
    case "UBL-SR-53": return "Complete the tax registration in the seller’s details before exporting.";
    case "CII-SR-453": return "Combine the payment terms into one description.";
    case "PEPPOL-EN16931-R120": return "Check each line’s quantity, net price and price base quantity. Deduct line discounts and add line charges.";
    case "PEPPOL-EN16931-R001":
    case "PEPPOL-EN16931-R007": return "Confirm the billing process with your buyer and save it in the Peppol export settings.";
    case "PEPPOL-EN16931-R010": return "Confirm the buyer’s electronic address and scheme before exporting.";
    case "PEPPOL-EN16931-R020": return "Add your electronic address and scheme to the seller profile before exporting.";
    case "ATW-DATE-NOT-A-CALENDAR-DATE":
    case "PEPPOL-EN16931-F001": return "Check dates against the calendar before saving the invoice.";
    case "BR-CL-23": return "Check the unit code in each product record before exporting.";
    case "BR-CL-14": return "Choose the two-letter country code for the address.";
    default:
      if (/^BR-DEC-\d+/.test(rule)) return "Check the number of decimal places in the indicated amount and the rounding settings in your export.";
      if (/^BR-CL-\d+/.test(rule)) return "Confirm the code for this field against the list allowed by the invoice specification.";
      return "Check the indicated field against the original record. Correct it in your invoicing software, export again and recheck.";
  }
}

type RecordState = {slot:number; last:Snapshot; seen:Set<string>; checks:number};
export type TrackResult = {tracked:true; reason:"tracked"; comparison:InvoiceComparison|null}
  | {tracked:false; reason:Failure|"capacity"|"profile_changed"; comparison:null};

// The legacy tracker and the session share the same matching logic. Keep raw
// validation results outside the map, and never reparse a file just to track it.
function createHistory() {
  const records = new Map<string,RecordState>();
  let nextSlot=0;
  return {
    track(result: DocumentValidation): TrackResult & {checks:number|null} {
      const item=snapshot(result);
      if ("reason" in item) return {tracked:false,checks:null,reason:item.reason,comparison:null};
      const existing=records.get(item.key);
      if (!existing && records.size>=250) return {tracked:false,checks:null,reason:"capacity",comparison:null};
      if (existing && existing.last.scope!==item.scope) return {tracked:false,checks:null,reason:"profile_changed",comparison:null};
      const comparison=existing ? compare(existing.last,item) : null;
      const seen=existing?.seen ?? new Set<string>();
      for (const id of item.errors.keys()) seen.add(id);
      const checks=(existing?.checks ?? 0)+1;
      records.set(item.key,{slot:existing?.slot ?? ++nextSlot,last:item,seen,checks});
      return {tracked:true,reason:"tracked",comparison,checks};
    },
    /** Check the local grouping and current counts. This does not authenticate a file. */
    status(document: Input) {
      const item=snapshot(validate(document));
      if ("reason" in item) return null;
      const record=records.get(item.key);
      if (!record || record.last.scope!==item.scope || record.last.errors.size!==item.errors.size) return null;
      for(const [id,n] of item.errors) if(record.last.errors.get(id)!==n) return null;
      return {slot:record.slot,cleared:[...record.seen].filter(id=>!item.errors.has(id)),open:[...item.errors.keys()]};
    },
    report() {
      let currentlyValid=0,corrected=0;
      const byRule=new Map<string,{rule:string;affected:number;cleared:number;open:number;recommendation:string}>();
      for (const {last,seen} of records.values()) {
        if (!last.errors.size) {
          currentlyValid++;
          if (seen.size) corrected++;
        }
        for (const id of seen) {
          const row=byRule.get(id) ?? {rule:id,affected:0,cleared:0,open:0,recommendation:prevention(id)};
          row.affected++;
          if (last.errors.has(id)) row.open++; else row.cleared++;
          byRule.set(id,row);
        }
      }
      const rules=[...byRule.values()].sort((a,b)=>b.open-a.open || b.affected-a.affected || a.rule.localeCompare(b.rule));
      return {invoices:records.size,currentlyValid,corrected,open:records.size-currentlyValid,rules};
    },
    clear() { records.clear(); },
  };
}

/** One tracker per business and invoice series. No global state, storage or automatic network access. */
export function createInvoiceTracker() {
  const history=createHistory();
  return {
    track(document: Input): TrackResult {
      const {checks,...result}=history.track(validate(document));
      return result;
    },
    status:history.status, report:history.report, clear:history.clear,
  };
}

/** Only engine-defined fields and static guidance. Raw messages, document
 * values, file names and element paths can contain untrusted invoice text. */
function issue(finding: DocumentFinding) {
  const {rule,field,severity,location}=finding;
  return {
    rule, field:Array.isArray(field) ? field.join(", ") : field, severity,
    fix:prevention(rule),
    ...(location?.exact ? {line:location.line} : {}),
  };
}

const maxIssues=50;

function describe(result: DocumentValidation, tracked: TrackResult & {checks:number|null}) {
  const issues=result.errors.slice(0,maxIssues).map(issue);
  for (const warning of result.warnings) {
    if (issues.length===maxIssues) break;
    issues.push(issue(warning));
  }
  let truncated=result.errors.length+result.warnings.length>maxIssues;
  const comparison=tracked.comparison;
  if (comparison) {
    for (const key of ["resolved","remaining","newIssues"] as const) {
      if (comparison[key].length>maxIssues) {
        truncated=true;
        comparison[key].length=maxIssues;
      }
    }
  }
  const nextAction = !result.valid
    ? issues[0]?.fix ?? "Review the blocking errors before sending."
    : result.warnings.length
      ? "No blocking errors remain. Review the warnings before sending."
      : "No blocking errors remain. Check the buyer’s reply for acceptance.";
  if (comparison) comparison.nextAction=nextAction;
  const trackingNote = {
    tracked:null,
    capacity:"This session already holds 250 invoices. Start a new session to track another invoice.",
    identity_missing:"We couldn’t match this invoice. Check the invoice number, parties, currency, type and specification.",
    unreadable:"We couldn’t read this file. Your session history is unchanged.",
    profile_changed:"The format or rules changed. Use the same export settings to compare both versions.",
  }[tracked.reason];
  return {
    ...tracked, trackingNote, valid:result.valid, issues,
    errorCount:result.errors.length, warningCount:result.warnings.length, truncated,
    nextAction, recipientAcceptance:"unknown" as const,
  };
}

function sessionState() {
  const history=createHistory();
  let checks=0, untracked=0, rechecks=0;
  function assess(document: Input) {
    const result=validate(document);
    const tracked=history.track(result);
    checks++;
    if (!tracked.tracked) untracked++;
    if (tracked.comparison) rechecks++;
    return {result,insights:describe(result,tracked)};
  }
  function report() {
    const summary=history.report();
    // Count invoice identities rather than repeated calls or repeated lines.
    const recurring=summary.rules.find(row=>row.affected>=2);
    const priority=recurring && {
      rule:recurring.rule, affected:recurring.affected, open:recurring.open,
      recommendation:recurring.recommendation,
    };
    return {...summary,checks,untracked,rechecks,priority:priority ?? null};
  }
  function clear() {
    checks=untracked=rechecks=0;
    history.clear();
  }
  return {assess,report,clear};
}

/** Free, local, strict checks. Use one session per business and invoice series.
 * Check each export in chronological order. A recheck counts even if the
 * file was unchanged. All state is in memory until clear() or process exit. */
export function createValidationSession() {
  const {assess,report,clear}=sessionState();
  return {check:(document:Input)=>assess(document).insights,report,clear};
}

export type SessionCheck = ReturnType<ReturnType<typeof createValidationSession>["check"]>;
export type SessionReport = ReturnType<ReturnType<typeof createValidationSession>["report"]>;

/** A callable strict validator that retains local correction history. The
 * normal result includes invoice data. Use only .insights for an agent. */
export function createValidator(options: {insights:true}) {
  if (options?.insights!==true) throw new TypeError("Use createValidator({ insights: true }) for local history or validate() for a single check.");
  const {assess,report,clear}=sessionState();
  function check(document: Input) {
    const {result,insights}=assess(document);
    return {...result,insights};
  }
  return Object.assign(check,{report,clear});
}
