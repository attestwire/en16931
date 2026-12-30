import { compareSourceFacts, type SourceFacts } from "./source-facts.js";
import {validate, type DocumentValidation, type DocumentFinding} from "./validate.js";
import { deliveryReadiness } from "./outcome.js";
import type {Party} from "./types.js";

type Input = string | Uint8Array | ArrayBuffer;
type Failure = "unreadable" | "identity_missing" | "numeric_limit";
const trackingLimit = "We can’t track changes to this file because its amounts exceed the numeric invoice model. Keep each original XML file and check it separately.";
const keepAmounts = "Keep the exact amounts. KoSIT may round them differently. Ask the receiver to check the rule before sending.";
type Snapshot = {key: string; scope: string; errors: Map<string,number>; warnings: Map<string,number>};
type Read = Snapshot | {reason: Failure;valid:boolean};

function party(p: Party) {
  return [p.name, p.legalName, p.tradingName, p.address?.countryCode, p.vatId, p.taxRegistrationId,
    p.legalRegistrationId, p.legalRegistrationSchemeId, p.identifier?.schemeId, p.identifier?.value];
}

// Never retain the parsed invoice, extracted text, snippets, paths or messages.
function snapshot(result: DocumentValidation): Read {
  const i = result.invoice;
  if (!i) return {reason: result.syntax === null ? "unreadable" : "numeric_limit",valid:result.valid};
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
  const warnings = new Map<string,number>();
  for (const {rule} of result.warnings) warnings.set(rule,(warnings.get(rule) ?? 0)+1);
  return {key,scope,errors,warnings};
}

type Changes = {resolved:string[]; remaining:string[]; newIssues:string[]};

function changes(previous:Map<string,number>, current:Map<string,number>): Changes {
  const result: Changes = {resolved:[],remaining:[],newIssues:[]};
  for (const id of new Set([...previous.keys(),...current.keys()])) {
    const a = previous.get(id) ?? 0, b = current.get(id) ?? 0;
    for (let n=0;n<Math.max(a,b);n++)
      (n>=a ? result.newIssues : n>=b ? result.resolved : result.remaining).push(id);
  }
  return result;
}

export interface InvoiceComparison {
  comparable: boolean;
  reason: "matched" | Failure | "different_invoice" | "profile_changed";
  previousValid: boolean;
  currentValid: boolean;
  resolved: string[];
  remaining: string[];
  newIssues: string[];
  /** Matched exports only. Warning counts do not change the blocking verdict. */
  warnings?: Changes;
  recipientAcceptance: "unknown";
  nextAction: string;
}

const actions = {
  unreadable: "We couldn’t read both files. Export each invoice as XML and compare again.",
  numeric_limit: trackingLimit,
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
  Object.assign(result,changes(previous.errors,current.errors));
  result.warnings=changes(previous.warnings,current.warnings);
  result.nextAction = result.currentValid ?
    "No blocking errors remain. Review any warnings and check the buyer’s reply for acceptance." :
    "Run validate on the latest export. Follow the first error’s fix in your invoicing software, export again and recheck.";
  return result;
}

/** Compare blocking and warning rule counts separately. An occurrence dropping out does not prove a specific line was fixed. */
export function compareInvoices(previous: Input,current: Input): InvoiceComparison {
  return compare(snapshot(validate(previous)),snapshot(validate(current)));
}

function prevention(rule: string) {
  switch (rule) {
    case "ATW-DE-VAT-RATE": return "Check which VAT rate applied to this item at the time and place of supply.";
    case "ATW-EARLY-DUE-DATE": return "Check the agreed payment date before sending an overdue notice.";
    case "ATW-NEGATIVE-PREPAYMENT": return "Match the prepayment to your ledger and confirm whether it was reversed.";
    case "ATW-LARGE-ROUNDING": return "Check the rounding amount against your agreed payment terms.";
    case "ATW-DUPLICATE-CHARGE": return "Match each charge to a separate service or delivery.";
    case "ATW-VAT-SIGN": return "Check the signs of the taxable amount and VAT against the original sale or credit.";
    case "ATW-OVERPAYMENT": return "Match each prepayment to your ledger before you collect or refund money.";
    case "ATW-CURRENCY-MISMATCH": return "Check the agreed currency and any exchange rate before you recalculate the invoice.";
    case "ATW-DUPLICATE-DISCOUNT": return "Compare each discount with the order. Confirm whether the buyer qualifies for both.";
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
    case "BR-CO-16": return "Check the payment ledger first. If a deposit is disputed, wait for proof. Compare the amount due with the total including VAT less prepayments plus rounding.";
    case "ATW-CREDIT-NOTE-NEGATIVE-AMOUNTS": return "Confirm the direction of the credit and any amount already applied before changing signs.";
    case "ATW-CREDIT-NOTE-NO-PRECEDING-INVOICE": return "If the buyer needs the original invoice number, wait for a verified match. Never guess from nearby invoice numbers.";
    case "BR-DE-TMP-32": return "Confirm the actual delivery date or service period with the source record.";
    case "BR-S-08": return "Group the lines, charges and discounts by VAT rate. Check the taxable amount for each group.";
    case "BR-S-09":
    case "BR-CO-17": return "Check the VAT calculation and rounding for each taxable subtotal.";
    case "BR-DE-1": return "Include the agreed payment instructions in the invoice.";
    case "BR-DE-2":
    case "BR-DE-6": return "Ask the seller for a verified contact phone number. Save it in the seller record and export again.";
    case "BR-DE-5":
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
    case "DE-R-001": return "Confirm how the buyer should pay and add PaymentMeans to the German domestic invoice.";
    case "DE-R-023-1": return "Check the receiving account and include PayeeFinancialAccount in each transfer.";
    case "DE-R-024-1": return "Verify that payment is by card and include masked card details in CardAccount.";
    case "DE-R-025-1": return "Check the signed mandate and add PaymentMandate to the direct debit.";
    case "DE-R-023-2":
    case "DE-R-024-2":
    case "DE-R-025-2": return "Confirm the payment method before removing any conflicting payment details.";
    case "DE-R-030": return "Add the verified SEPA creditor identifier to the seller or payee record.";
    case "DE-R-031": return "Confirm the payer account on the mandate and include PayerFinancialAccount/ID.";
    case "CII-SR-461": return "Include the VAT point date in only one header VAT breakdown.";
    case "CII-SR-462": return "Confirm the VAT point event and use one DueDateTypeCode value throughout.";
    case "CII-SR-463": return "Include ChargeIndicator with true for a charge or false for an allowance.";
    case "CII-SR-472": return "Split adjustments by VAT category and keep one VAT group per adjustment.";
    case "CII-SR-473": return "Keep one ActualAmount per adjustment.";
    case "CII-SR-469": return "Confirm the payment reference and keep at most one PaymentReference in the settlement.";
    case "CII-SR-470": return "Verify each payee account and include IBANID or ProprietaryID on every transfer.";
    case "IT-R-001": return "Confirm the seller’s tax registration number. Use 11 to 16 uppercase letters or digits.";
    case "IT-R-002": return "Add the street and building number to the first line of the seller’s address.";
    case "IT-R-003": return "Add the city to the seller’s address.";
    case "IT-R-004": return "Add the postcode to the seller’s address.";
    case "NL-R-001": return "Add the original invoice number so the buyer can match this credit note.";
    case "NL-R-002": return "Confirm the Dutch seller’s street, city and postcode. Include all three in the seller address.";
    case "NL-R-004": return "Confirm the Dutch buyer’s street, city and postcode. Include all three in the buyer address.";
    case "NL-R-005": return "Check the buyer’s registration. Use scheme 0106 for a KVK number or 0190 for an OIN.";
    case "NL-R-006": return "Include the Dutch tax representative’s street, city and postcode in their address.";
    case "NL-R-007": return "Specify how the buyer should pay the amount due. Confirm the payment method before exporting.";
    case "NL-R-008": return "Confirm the domestic payment method and use its matching code from 30, 48, 49, 57, 58 or 59.";
    case "NL-R-003": return "Check the seller’s registration. Use scheme 0106 for a KVK number or 0190 for an OIN.";
    case "NL-R-009": return "Add the buyer’s purchase order number to the header so the buyer can match the order line.";
    case "UBL-DT-07": return "Add the original file name and extension to the attachment’s filename attribute.";
    case "UBL-DT-01": return "Export monetary amounts with up to two decimal places and no trailing spaces. Keep full precision on unit prices.";
    case "UBL-SR-16": return "Keep only the identifier agreed with the buyer.";
    case "UBL-SR-20": return "Keep one payee identifier. A separate SEPA creditor identifier is allowed.";
    case "UBL-SR-34": return "Combine the notes for this line into one Note.";
    case "UBL-SR-35": return "Keep the matching purchase order line ID. Split the charge if it covers separate order lines.";
    case "UBL-SR-36": return "Keep one billing period per line. Put charges for separate periods on separate lines.";
    case "UBL-SR-37": return "Show one total discount per unit. Check the gross price minus that discount against the net price.";
    case "UBL-SR-50": return "Combine the item details into one Description under Item.";
    case "UBL-SR-52": return "Keep one invoiced object reference per line. Move supporting documents to the invoice header.";
    case "UBL-SR-54": return "Check the card used and keep only one CardAccount across the invoice.";
    case "UBL-SR-55": return "Confirm the mandate and keep only one PaymentMandate across the invoice.";
    case "UBL-SR-26": return "Check the payment instructions and keep at most one PaymentID per PaymentMeans group.";
    case "CII-SR-455": return "Keep the seller’s contact details together in one DefinedTradeContact group.";
    case "CII-SR-456": return "Keep the buyer’s contact details together in one DefinedTradeContact group.";
    case "CII-SR-459": return "Confirm the seller’s electronic address and keep one URIUniversalCommunication group for the seller.";
    case "CII-SR-460": return "Confirm the buyer’s electronic address and keep one URIUniversalCommunication group for the buyer.";
    case "DE-R-002": return "Include the seller’s Contact group with a name, telephone number and email address when the buyer and seller both have German postal addresses.";
    case "DE-R-003": return "Include the seller’s city in PostalAddress/CityName when the buyer and seller both have German postal addresses.";
    case "DE-R-004": return "Include the seller’s postcode in PostalAddress/PostalZone when the buyer and seller both have German postal addresses.";
    case "DE-R-005": return "Include the seller’s contact name in Contact/Name when the buyer and seller both have German postal addresses.";
    case "DE-R-006": return "Include the seller’s contact telephone number in Contact/Telephone when the buyer and seller both have German postal addresses.";
    case "DE-R-007": return "Include the seller’s contact email in Contact/ElectronicMail when the buyer and seller both have German postal addresses.";
    case "DE-R-008": return "Include the buyer’s city in PostalAddress/CityName when the buyer and seller both have German postal addresses.";
    case "DE-R-009": return "Include the buyer’s postcode in PostalAddress/PostalZone when the buyer and seller both have German postal addresses.";
    case "DE-R-010": return "Include the delivery city in CityName when the buyer and seller both have German postal addresses.";
    case "DE-R-011": return "Include the delivery postcode in PostalZone when the buyer and seller both have German postal addresses.";
    case "DE-R-014": return "Check the rate in each VAT breakdown and add it to TaxCategory/Percent, even if it is zero.";
    case "DE-R-015": return "Add the reference supplied by the buyer to BuyerReference, even if the order number is already present.";
    case "DE-R-016": return "Provide the seller’s VAT or tax registration number or the tax representative’s details.";
    case "DE-R-018": return "Use the German Skonto format for each discount line and end it with a line break.";
    case "DE-R-022": return "Give each supporting attachment a unique filename before exporting.";
    case "PEPPOL-EN16931-R008": return "For an empty CII delivery group, check the ram prefix. For other fields, supply the value or omit the element if optional.";
    case "PEPPOL-EN16931-R130": return "Confirm the price and billed quantity use the same unit on this line.";
    case "PEPPOL-EN16931-R040": return "Multiply the base amount by the percentage and divide by 100. Compare the result with the discount or charge.";
    case "PEPPOL-EN16931-R041": return "Include the base amount used to calculate the discount or charge.";
    case "PEPPOL-EN16931-R042": return "Include the percentage used to calculate the discount or charge.";
    case "UBL-SR-53": return "Complete the tax registration in the seller’s details before exporting.";
    case "CII-SR-453": return "Combine the payment terms into one description.";
    case "PEPPOL-EN16931-R120": return "Verify the quantity, price, discounts and charges against the order and delivery record before changing the line total.";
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
function issue(finding: DocumentFinding, includeAmounts: boolean) {
  const {rule,field,severity,location}=finding;
  return {
    rule, field:Array.isArray(field) ? field.join(", ") : field, severity,
    fix:finding.receiverPrecision ? keepAmounts : prevention(rule),
    ...(includeAmounts && finding.correction ? { correction: finding.correction } : {}),
    ...(location?.exact ? {line:location.line} : {}),
  };
}

const maxIssues=50;

function describe(result: DocumentValidation, tracked: TrackResult & {checks:number|null}, includeAmounts = false) {
  const issues=result.errors.slice(0,maxIssues).map(f => issue(f,includeAmounts));
  for (const warning of result.warnings) {
    if (issues.length===maxIssues) break;
    issues.push(issue(warning,includeAmounts));
  }
  let truncated=result.errors.length+result.warnings.length>maxIssues;
  const comparison=tracked.comparison;
  if (comparison) {
    for (const key of ["resolved","remaining","newIssues"] as const) {
      for (const group of [comparison,comparison.warnings]) {
        if (group && group[key].length>maxIssues) {
          truncated=true;
          group[key].length=maxIssues;
        }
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
    numeric_limit: trackingLimit,
    identity_missing:"We couldn’t match this invoice. Check the invoice number, parties, currency, type and specification.",
    unreadable:"We couldn’t read this file. Your session history is unchanged.",
    profile_changed:"The format or rules changed. Use the same export settings to compare both versions.",
  }[tracked.reason];
  return {
    readiness:deliveryReadiness(result),
    // The full explanation may quote dates from the invoice.
    ...(result.verdicts ? {verdicts:{
      mode:result.verdicts.mode, strictValid:result.verdicts.strictValid,
      kositAccepted:result.verdicts.kositAccepted, configuration:result.verdicts.configuration,
    }} : {}),
    ...tracked, trackingNote, valid:result.valid, issues,
    errorCount:result.errors.length, warningCount:result.warnings.length, truncated,
    nextAction, recipientAcceptance:"unknown" as const,
  };
}

function sessionState(mode?: "strict" | "kosit") {
  const history=createHistory();
  let checks=0, untracked=0, rechecks=0;
  function assess(document: Input, includeAmounts = false) {
    const result=validate(document,mode ? {mode} : {});
    const tracked=history.track(result);
    checks++;
    if (!tracked.tracked) untracked++;
    if (tracked.comparison) rechecks++;
    return {result,insights:describe(result,tracked,includeAmounts)};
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

/** Free, local checks. Strict by default. Use one session per business and invoice series.
 * Check each export in chronological order. A recheck counts even if the
 * file was unchanged. All state is in memory until clear() or process exit. */
export function createValidationSession(options: {mode?: "strict" | "kosit"} = {}) {
  const {mode}=options;
  if (mode !== undefined && mode !== "strict" && mode !== "kosit") throw new TypeError("Choose strict or kosit.");
  const {assess,report,clear}=sessionState(mode);
  return {check:(document:Input, details?: {includeAmounts?: boolean})=>
    assess(document,details?.includeAmounts === true).insights,report,clear};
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

/** One local review. Facts come from the caller, never from the draft itself.
 * Keep rule counts separate from the number of amounts to review. */
export function reviewDraft(xml: string, options: {
  facts?: SourceFacts; unresolved?: boolean; includeAmounts?: boolean;
} = {}) {
  const evidence=options.facts===undefined ? undefined : compareSourceFacts(xml,options.facts);
  return summarizeDraft(validate(xml),options,evidence);
}

/** Internal projection for the CLI and SDK. Read the original bytes once. */
export function summarizeDraft(result: DocumentValidation, options: {
  unresolved?: boolean; includeAmounts?: boolean;
}, evidence?: ReturnType<typeof compareSourceFacts>) {
  const blocked=!result.valid || evidence?.matches===false || options.unresolved===true;
  const nextAction=options.unresolved===true
    ? "Hold this draft until the source owner resolves the conflicting or missing records."
    : evidence?.matches===false
    ? "Hold this draft. Verify the fields that did not match, correct the source and recheck the export."
    : result.errors.some(f => f.receiverPrecision) && result.verdicts?.strictValid ? keepAmounts
    : !result.valid ? "Review the blocking errors against the original records. Correct the source and recheck."
    : "Review any warnings and advisories. Confirm the order, payments and buyer requirements before sending.";
  const findings=[...result.errors,...result.warnings,...result.information];
  const items: (ReturnType<typeof issue> & {rules:string[]})[]=[];
  const groups=new Map<string,number>();
  for (const f of findings) {
    const c=f.correction;
    const key=c && c.index!==undefined && (c.bt==="BT-117" || c.bt==="BT-116")
      ? [f.severity,c.bt,c.index,c.actual,c.expected,c.currency].join("/") : undefined;
    const prior=key && groups.get(key);
    if (typeof prior==="number") {
      const rules=items[prior]!.rules;
      if (!rules.includes(f.rule)) rules.push(f.rule);
      continue;
    }
    if (key) groups.set(key,items.length);
    items.push({...issue(f,options.includeAmounts===true),rules:[f.rule]});
  }
  return {
    decision:blocked ? "hold" as const : "review" as const, nextAction,
    formatValid:result.valid, evidence:evidence?.checks ?? null,
    errorCount:result.errors.length, warningCount:result.warnings.length,
    advisoryCount:result.information.length, unmappedCount:result.unmapped.length,
    items:items.slice(0,maxIssues),truncated:items.length>maxIssues,
    recipientAcceptance:"unknown" as const,
  };
}
