import {validate} from "./validate.js";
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
function snapshot(input: Input): Read {
  const result = validate(input);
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
  return compare(snapshot(previous),snapshot(current));
}

function prevention(rule: string) {
  switch (rule) {
    case "BR-DE-15": return "Ask the buyer for their reference and require it before exporting an XRechnung invoice.";
    case "PEPPOL-EN16931-R001":
    case "PEPPOL-EN16931-R007": return "Confirm the billing process with your buyer and save it in the Peppol export settings.";
    case "PEPPOL-EN16931-R010": return "Confirm the buyer’s electronic address and scheme before exporting.";
    case "PEPPOL-EN16931-R020": return "Add your electronic address and scheme to the seller profile before exporting.";
    case "ATW-DATE-NOT-A-CALENDAR-DATE":
    case "PEPPOL-EN16931-F001": return "Check dates against the calendar before saving the invoice.";
    case "BR-CL-23": return "Check the unit code in each product record before exporting.";
    default: return "Run validate before sending. Use the matching rule’s fix to check the source field.";
  }
}

type RecordState = {slot:number; last:Snapshot; seen:Set<string>};
export type TrackResult = {tracked:true; reason:"tracked"; comparison:InvoiceComparison|null}
  | {tracked:false; reason:Failure|"capacity"|"profile_changed"; comparison:null};

/** One tracker per business and invoice series. No global state, storage or automatic network access. */
export function createInvoiceTracker() {
  const records = new Map<string,RecordState>();
  let nextSlot=0;
  return {
    track(document: Input): TrackResult {
      const item=snapshot(document);
      if ("reason" in item) return {tracked:false,reason:item.reason,comparison:null};
      const existing=records.get(item.key);
      if (!existing && records.size>=250) return {tracked:false,reason:"capacity",comparison:null};
      if (existing && existing.last.scope!==item.scope) return {tracked:false,reason:"profile_changed",comparison:null};
      const comparison=existing ? compare(existing.last,item) : null;
      const seen=existing?.seen ?? new Set<string>();
      for (const id of item.errors.keys()) seen.add(id);
      records.set(item.key,{slot:existing?.slot ?? ++nextSlot,last:item,seen});
      return {tracked:true,reason:"tracked",comparison};
    },
    /** Check the local grouping and current counts. This does not authenticate a file. */
    status(document: Input) {
      const item=snapshot(document);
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
