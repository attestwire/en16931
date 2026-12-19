import type { RuleContext } from "./rule-kit.js";
import type { TeachingError } from "./types.js";

/** Zero-based paths into the JSON invoice supplied to validateInput. */
export type DateInputPath =
  | "issueDate" | "dueDate" | "taxPointDate" | "deliveryDate"
  | `precedingInvoices[${number}].issueDate`
  | `invoicingPeriod.${"startDate" | "endDate"}`
  | `lines[${number}].period.${"startDate" | "endDate"}`;

export interface DateFieldError {
  inputPath: DateInputPath;
  shortMessage: string;
  docsUrl: string;
}

export const DATE_HELP = "https://github.com/attestwire/en16931#date-errors-in-forms";

const months = "January February March April May June July August September October November December".split(" ");

function label(path: DateInputPath): string {
  switch (path) {
    case "issueDate": return "invoice issue date";
    case "dueDate": return "payment due date";
    case "taxPointDate": return "VAT tax point date";
    case "deliveryDate": return "delivery date";
    case "invoicingPeriod.startDate": return "start date of the billing period";
    case "invoicingPeriod.endDate": return "end date of the billing period";
  }
  // The user sees one-based positions. The input path retains the array index.
  const position = Number(path.slice(path.indexOf("[") + 1, path.indexOf("]"))) + 1;
  if (path.startsWith("precedingInvoices")) return `issue date on previous invoice ${position}`;
  return `period ${path.endsWith("startDate") ? "start" : "end"} date on line ${position}`;
}

function explain(path: DateInputPath, value: unknown, cii: boolean): string {
  const name = label(path);
  const match = typeof value === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return cii
    ? `Enter the ${name} as YYYYMMDD, for example 20260731.`
    : `Enter the ${name} as YYYY-MM-DD, for example 2026-07-31.`;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 100) return `Check the year in the ${name}. Attestwire supports years 0100 to 9999.`;
  if (month < 1 || month > 12) return `Enter a month from 01 to 12 for the ${name}.`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1) return `Enter a day from 01 to ${last} for the ${name}.`;
  return `${months[month - 1]} ${match[1]} has only ${last} days. Check the ${name} and enter it again.`;
}

/** File diagnostics use the source syntax and XPath instead of an invoice object path. */
export function dateFeedback(inputPath: DateInputPath, value: unknown, document: RuleContext["document"]) {
  const shortMessage = explain(inputPath, value, document?.root.local === "CrossIndustryInvoice");
  // CII stores format 102 as eight digits even when the common model
  // uses an ISO date. Never send a reader back to the UBL representation.
  if (document?.root.local === "CrossIndustryInvoice") {
    return {
      shortMessage,
      message: shortMessage + " A CII checker can accept eight digits even when the day does not exist.",
      fix: "Confirm the " + label(inputPath) + " in the source records. Export it as YYYYMMDD with format 102.",
      example: "20260731",
    };
  }
  return document ? { shortMessage } : { inputPath, shortMessage };
}

/** One message per missing issue date or malformed date field. The detailed findings stay intact. */
export function dateFieldErrors(result: { errors: readonly Pick<TeachingError, "inputPath" | "shortMessage">[] }): DateFieldError[] {
  const fields = new Map<DateInputPath, DateFieldError>();
  for (const { inputPath, shortMessage } of result.errors) {
    if (inputPath && shortMessage && !fields.has(inputPath)) {
      fields.set(inputPath, { inputPath, shortMessage, docsUrl: DATE_HELP });
    }
  }
  return [...fields.values()];
}
