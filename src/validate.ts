import { wideEstimate } from "./exact-receiver.js";
import { exactDocument, type ExactTotals } from "./exact-document.js";
import { withholdAmounts } from "./amount-correction.js";
/**
 * `validate` — a file in, findings out.
 *
 * Checking an existing invoice used to be four decisions the caller had to
 * get right before any rule ran: is this a PDF (then `extractFacturX`), what
 * encoding is the XML in, is it UBL or CII (then `parseUbl` or
 * `parseCiiInvoice`), and only then `validateInput`. The command line made all
 * four, and the hosted API made them again in its own code, so the two could
 * drift. This is those decisions, once, for everyone.
 *
 * It never throws for anything about the document. A file that cannot be read
 * comes back as a result with one fatal finding saying what the file actually
 * is (a ZIP, an HTML login page, a PDF with no invoice inside) and `error`
 * holding the reader's own exception, whose `code` says why. It throws only
 * for a programming error, such as passing a number.
 *
 * Every rule finding carries a `location` in the caller's file: see locate.ts.
 * A Factur-X / ZUGFeRD PDF adds the container's own findings (`AW-PDF-*`,
 * never fatal, see facturx-findings.ts), which are about the PDF around the
 * XML and so have no line to carry.
 */

import {
  facturXLevel,
  facturXProfileFindings,
  sortFacturXFindings,
  type FacturXFinding,
} from "./facturx-findings.js";
import {
  extractFacturX,
  FacturXEncodingError,
  type FacturXExtraction,
  type PdfLimits,
} from "./facturx-pdf.js";
import { sumAmounts, MAX_MONETARY_AMOUNT } from "./totals.js";
import { CUSTOMIZATION_IDS } from "./generate.js";
import { CII_NAMESPACES } from "./generate-cii.js";
import { locateAmount, locateFinding } from "./locate.js";
import { parseCiiTree } from "./parse-cii.js";
import { parseUblTree, type ParsedInvoice, type UnmappedElement } from "./parse.js";
import { schemaError } from "./schema.js";
import { isIsoDate } from "./rule-kit.js";
import { runDocumentRules } from "./rules.js";
import type { BusinessTerm, InvoiceInput, Profile, TeachingError } from "./types.js";
import { decodeXml, type UndecodableXml } from "./xml-decode.js";
import { attr, childrenNamed, parseValidationXml, type XmlElement, type XmlLimits } from "./xml-parse.js";

import { localizeFinding } from "./localize.js";
export interface ValidateOptions {
  /** Language for supported explanations. Defaults to English. */
  locale?: string;
  /** Opt into both verdicts. Only XRechnung 3.0 XML has a KoSIT estimate. */
  mode?: "strict" | "kosit";
  /**
   * Judge the document against this profile instead of the one it declares.
   * A profile in the other syntax adds a warning, because the answer is then
   * about a document that could not exist.
   */
  profile?: Profile;
  /** Raise the XML reader's caps for a document that is genuinely this large. */
  limits?: Partial<XmlLimits>;
  /** Raise the PDF reader's caps. */
  pdfLimits?: Partial<PdfLimits>;
}

/**
 * A finding from `validate`. Rule findings are ordinary `TeachingError`s. A
 * document that could not be read at all gets one fatal finding whose rule
 * starts `AW-`, whose field is `"document"`, and which has no rules page. The
 * container findings of a Factur-X / ZUGFeRD PDF (`AW-PDF-*`) have the same
 * shape and are never fatal; they come with the result whether or not the XML
 * inside could be read.
 */
export type DocumentFinding = Omit<TeachingError, "field" | "docsUrl"> & {
  field: BusinessTerm | BusinessTerm[] | "document";
  docsUrl?: string;
  /** Compatibility estimate only. Do not suggest changing correct amounts. */
  receiverPrecision?: boolean;
};

export interface DocumentValidation {
  /** Only on explicit mode selection for readable documents. Never an official validation report. */
  verdicts?: {
    mode: "strict" | "kosit";
    strictValid: boolean;
    kositAccepted: boolean | null;
    configuration: string;
    explanation: string;
  };
  /** False when any finding is fatal, including "this could not be read". */
  valid: boolean;
  /** Null when the document could not be read. */
  syntax: "ubl" | "cii" | null;
  profile: Profile | null;
  /** The attachment's name, when the XML came out of a Factur-X / ZUGFeRD PDF. */
  container: string | null;
  errors: DocumentFinding[];
  warnings: DocumentFinding[];
  information: DocumentFinding[];
  /** Decimal strings from the XML when its amounts exceed the numeric model.
   * Always check valid before relying on the document's declared values. */
  exactTotals?: ExactTotals;
  /** BT-3 when the number-based invoice cannot be returned safely. */
  invoiceTypeCode?: string;
  /** The invoice as read. Null if unreadable or unsafe to regenerate from numbers. */
  invoice: InvoiceInput | null;
  /** Elements the reader did not map, and which no rule therefore saw. */
  unmapped: UnmappedElement[];
  /** BT-24 exactly as the document states it. */
  customizationId?: string;
  /**
   * BT-23 exactly as the document states it. Like BT-24 it is not part of the
   * input model, so a caller who reads a file here, and not with `parseUbl`,
   * would otherwise have no way to see it.
   */
  profileId?: string;
  /** Why the document could not be read: the reader's exception, with its `code`. */
  error?: Error & { code: string };
}

/**
 * The message for a programming error: something that is not a document at all.
 *
 * The two mistakes worth naming are the other entry point's input (an invoice
 * object, which `validateInput` checks) and a browser `File` or `Blob`, whose
 * bytes have to be read before this synchronous function can see them.
 */
function notADocument(value: unknown): string {
  const accepted = "validate() takes the document as a string, a Uint8Array or an ArrayBuffer.";
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return `${accepted} This is a File or Blob: pass new Uint8Array(await file.arrayBuffer()).`;
  }
  // Bytes in another view (a DataView, a Uint16Array) are still a file's
  // bytes, not an invoice object: say how to view them as a Uint8Array.
  if (ArrayBuffer.isView(value)) {
    return `${accepted} This is a ${value.constructor?.name ?? "typed array"}: pass new Uint8Array(view.buffer, view.byteOffset, view.byteLength).`;
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return `${accepted} This is an object: to check an invoice object (InvoiceInput), call validateInput(invoice).`;
  }
  return accepted;
}

/**
 * Validate an e-invoice as a file: UBL or CII XML, or a Factur-X / ZUGFeRD PDF.
 *
 * Pass the bytes (a `Uint8Array`, which a Node `Buffer` is) when you have a
 * file, so the encoding the document declares is honoured and a PDF is
 * recognised. A string is taken as XML text that is already decoded.
 *
 * ```ts
 * const result = validate(await readFile("invoice.xml"));
 * for (const f of result.errors) console.log(f.location?.line, f.rule, f.fix);
 * ```
 */
export function validate(
  document: string | Uint8Array | ArrayBuffer,
  options: ValidateOptions = {},
): DocumentValidation {
  if (options.locale && options.locale !== "en") {
    const result = validate(document, {...options, locale: "en"});
    for (const key of ["errors","warnings","information"] as const)
      result[key] = result[key].map(issue => localizeFinding(issue, options.locale));
    return result;
  }
  if (options.mode !== undefined && options.mode !== "strict" && options.mode !== "kosit")
    throw new TypeError("Validation mode must be strict or kosit.");
  let xml: string;
  let container: string | null = null;
  let extracted: FacturXExtraction | undefined;

  if (typeof document === "string") {
    if (document.startsWith("%PDF")) {
      return unreadable(
        "AW-PDF",
        "This is a PDF passed as text. A PDF's bytes do not survive being decoded to a string.",
        "Pass the file's bytes: validate(await readFile(path)) in Node, or new Uint8Array(await file.arrayBuffer()) in a browser.",
      );
    }
    xml = document;
  } else {
    let bytes: Uint8Array;
    if (document instanceof Uint8Array) bytes = document;
    else if (document instanceof ArrayBuffer) bytes = new Uint8Array(document);
    else throw new TypeError(notADocument(document));

    // A PDF is recognised by its first bytes, not its name: a Factur-X saved as
    // .xml by a mail client is still a Factur-X.
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      try {
        extracted = extractFacturX(bytes, options.pdfLimits);
        xml = extracted.xml;
        container = extracted.attachmentName ?? "embedded XML";
      } catch (err) {
        if (!isReadFailure(err)) throw err;
        if (SIZE_CODES.has(err.code)) return tooLarge(err);
        if (err instanceof FacturXEncodingError) {
          // The PDF was read and the attachment found; what failed is its
          // text. So this is the XML's finding, and it says which attachment,
          // as a parse failure of the XML inside a PDF does.
          return {
            ...unreadable(
              "AW-PARSE",
              err.message,
              "Export the invoice again with its XML attachment in UTF-8, and declared as UTF-8, which is what Factur-X and ZUGFeRD require.",
              err,
            ),
            container: err.attachmentName,
          };
        }
        return unreadable(
          "AW-PDF",
          err.code === "facturx_no_xml_attachment"
            ? "This is a PDF with no invoice XML inside, so it is not a Factur-X / ZUGFeRD e-invoice."
            : `This could not be read as a Factur-X / ZUGFeRD PDF: ${err.message}`,
          err.code === "facturx_no_xml_attachment"
            ? "A plain PDF is not an e-invoice. Export a Factur-X / ZUGFeRD PDF, or the XRechnung XML, from your invoicing tool."
            : "Check the file is a PDF/A-3 with an EN 16931 CII attachment, or validate the XML payload directly.",
          err,
        );
      }
    } else {
      const kind = notXml(bytes);
      if (kind) return unreadable("AW-PARSE", `This is ${kind.what}.`, kind.fix);
      const decoded = decodeXml(bytes);
      if ("problem" in decoded) return unreadable("AW-PARSE", ...undecodable(decoded));
      xml = decoded.text;
    }
  }

  let root: XmlElement;
  let syntax: "ubl" | "cii";
  let parsed: ParsedInvoice;
  try {
    root = parseValidationXml(xml, options.limits);
    syntax = root.namespace === CII_NAMESPACES.rsm && root.local === "CrossIndustryInvoice" ? "cii" : "ubl";
    parsed = syntax === "cii" ? parseCiiTree(root) : parseUblTree(root);
  } catch (err) {
    if (!isReadFailure(err)) throw err;
    const result = SIZE_CODES.has(err.code)
      ? tooLarge(err)
      : unreadable(
          "AW-PARSE",
          `This is not an invoice this validator can read: ${err.message}`,
          "Supply a UBL 2.1 Invoice or CreditNote, or a UN/CEFACT CrossIndustryInvoice (XRechnung, Peppol, Factur-X).",
          err,
        );
    // The PDF was read, so what it says about itself still holds, and one of
    // its findings may be the explanation: an attachment that is not CII.
    return withContainer({ ...result, container }, extracted?.findings ?? []);
  }

  const invoice = options.profile ? { ...parsed.invoice, profile: options.profile } : parsed.invoice;
  const rules = runDocumentRules(invoice, { root, customizationId: parsed.customizationId?.trim(), profileId: parsed.profileId });
  const wide = rules.some(f => f.rule === "ATW-AMOUNT-OUT-OF-RANGE" || f.rule === "ATW-NUMBER-TOO-LARGE");
  const exact = wide ? exactDocument(root, invoice) : undefined;
  // A successful source check replaces only the number-model limitations.
  // Quantity, percentage and other independent errors remain authoritative.
  const checked = exact ? rules.filter(f => f.rule !== "ATW-AMOUNT-OUT-OF-RANGE" &&
    f.rule !== "ATW-NUMBER-TOO-LARGE" && f.rule !== "PEPPOL-EN16931-R120")
    .concat(exact.findings.filter(f => f.rule !== "PEPPOL-EN16931-R040" ||
      !rules.some(old => old.rule === f.rule))) : rules;
  const findings: DocumentFinding[] = checked.map((f) => {
    const sourcePosition = f.location;
    const { location, xpath } = sourcePosition
      ? { location: sourcePosition, xpath: sourcePosition.exact ? sourcePosition.path : f.xpath }
      : (f.correction && locateAmount(f.correction, root, syntax)) ?? locateFinding(f.xpath, root, syntax);
    const out: DocumentFinding = { ...f, location: container === null ? location : { ...location, attachment: container } };
    if (xpath === undefined) delete out.xpath;
    else out.xpath = xpath;
    return out;
  });

  // A USD deposit on a EUR invoice can produce an arithmetically correct
  // number with a misleading currency label. Cover both arithmetic paths.
  if (findings.some(f => f.rule === "ATW-CURRENCY-MISMATCH")) {
    for (const finding of findings) {
      if (!/^BR-CO-1[0-7]$|^BR-[A-Z]+-0[89]$|^PEPPOL-EN16931-R(040|120)$/.test(finding.rule)) continue;
      finding.message = "The figures for " + finding.field + " do not reconcile. The invoice also has a currency conflict, so the difference may be misleading.";
      finding.fix = "Confirm the agreed currency and any conversion in the original records. Export the invoice again and recheck the totals before changing any payment.";
      delete finding.example;
      delete finding.correction;
    }
  }

  // Check the source before flattening repeated XML fields loses information.
  // Use BT-24, not the caller override or inferred profile. Other Peppol
  // documents and CII release families can use different schemas.
  const xr = CUSTOMIZATION_IDS["xrechnung-ubl"];
  const declared = parsed.customizationId?.trim();
  const peppol = declared === CUSTOMIZATION_IDS["peppol-bis-3"];
  if (peppol || declared === xr || declared?.startsWith(xr + "#")) {
    const issue = schemaError(root, container);
    // A duplicate amount may already have been flattened to the first value.
    if (issue) withholdAmounts(findings);
    // Keep the more specific calendar diagnosis for the same element.
    if (issue && !findings.some(f => f.rule === issue.rule ||
        (f.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" && f.location?.path === issue.location?.path)))
      findings.push(issue);
  }

  // The container's findings, about the PDF around the XML: after the engine's
  // findings about the profile and before the rules, as findings about the
  // whole file come first. The ones that set the PDF against the XML's BT-24
  // are made here, from the BT-24 just read, so the XML is parsed once.
  if (extracted) {
    const aboutThePdf = sortFacturXFindings([
      ...extracted.findings,
      ...facturXProfileFindings(extracted, parsed.customizationId),
    ]);
    findings.unshift(...aboutThePdf.map(asDocumentFinding));
  }

  const sub = subInvoiceProfile(parsed.customizationId);
  if (sub) {
    findings.unshift({
      rule: "AW-PROFILE-SUBSET",
      field: "BT-24",
      severity: "fatal",
      message: `This is a Factur-X ${sub} document. ${sub} carries too little to be an EN 16931 invoice, which is why the rules below fail; it is a booking aid, not a valid e-invoice in Germany or France.`,
      fix: "Export at the EN 16931 (COMFORT) or EXTENDED profile instead.",
    });
  }
  const expected = options.profile ? PROFILE_SYNTAX[options.profile] : undefined;
  if (expected && expected !== syntax) {
    findings.unshift({
      rule: "AW-PROFILE-SYNTAX",
      field: "BT-24",
      severity: "warning",
      message: `The profile asked for, ${options.profile}, is a ${expected.toUpperCase()} profile, but this document is ${syntax.toUpperCase()}.`,
      fix: `Leave the profile out to use the one the document declares, or pick a ${syntax.toUpperCase()} profile.`,
    });
  }

  const verdicts = options.mode === undefined ? undefined : assess(
    findings, options.mode, root, invoice, syntax,
    container === null && invoice.profile === parsed.invoice.profile, exact,
  );
  return {
    ...(verdicts ? { verdicts } : {}),
    valid: findings.every((f) => f.severity !== "fatal"),
    syntax,
    profile: invoice.profile,
    container,
    errors: findings.filter((f) => f.severity === "fatal"),
    warnings: findings.filter((f) => f.severity === "warning"),
    information: findings.filter((f) => f.severity === "information"),
    invoice: wide ? null : invoice,
    ...(wide ? {invoiceTypeCode: invoice.invoiceTypeCode} : {}),
    ...(exact ? {exactTotals: exact.exactTotals} : {}),
    unmapped: parsed.unmapped,
    customizationId: parsed.customizationId,
    profileId: parsed.profileId,
  };
}

// ---------------------------------------------------------------------------

// Only relax a calendar finding when the source identifies one unambiguous
// format-102 date. A parsed ISO value alone can hide malformed source text.
function ciiCalendarField(root: XmlElement, invoice: InvoiceInput, f: DocumentFinding) {
  const prior = f.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" && f.field === "BT-26";
  const period = f.rule === "BR-29" && (f.field === "BT-73" || f.field === "BT-74");
  const delivery = f.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" && f.field === "BT-72";
  if (!prior && !period && !delivery) return;
  if (prior && invoice.precedingInvoices?.length !== 1) return;
  const { rsm, ram, udt, qdt } = CII_NAMESPACES;
  const one = (node: XmlElement | undefined, ns: string, local: string) => {
    const matches = node?.children.filter(c => c.namespace === ns && c.local === local);
    return matches?.length === 1 ? matches[0] : undefined;
  };
  const transaction = one(root, rsm, "SupplyChainTradeTransaction");
  const settlement = one(transaction, ram, "ApplicableHeaderTradeSettlement");
  const group = delivery
    ? one(one(transaction, ram, "ApplicableHeaderTradeDelivery"), ram, "ActualDeliverySupplyChainEvent")
    : one(settlement, ram, prior ? "InvoiceReferencedDocument" : "BillingSpecifiedPeriod");
  const read = (name: string, iso: string | undefined) => {
    const node = one(one(group, ram, name), prior ? qdt : udt, "DateTimeString");
    if (!node || node.children.length || attr(node, "format") !== "102" ||
        !/^(?!00)\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(node.text) ||
        iso?.replace(/-/g, "") !== node.text) return;
    return iso;
  };
  if (delivery) {
    const iso = read("OccurrenceDateTime", invoice.deliveryDate);
    if (iso && !isIsoDate(iso)) return { label: "delivery date" };
    return;
  }
  if (prior) {
    const iso = read("FormattedIssueDateTime", invoice.precedingInvoices?.[0]?.issueDate);
    if (iso && !isIsoDate(iso)) return { label: "issue date of the preceding invoice" };
    return;
  }
  // CII BR-29 still rejects a reversed range even if one day is impossible.
  // Require an ordered pair and a real calendar day at the other endpoint.
  const start = read("StartDateTime", invoice.invoicingPeriod?.startDate);
  const end = read("EndDateTime", invoice.invoicingPeriod?.endDate);
  if (!start || !end || start > end) return;
  const first = f.field === "BT-73";
  const iso = first ? start : end;
  if (!isIsoDate(iso) && isIsoDate(first ? end : start))
    return { label: first ? "billing period start date" : "billing period end date" };
}

// XRechnung 3.0.2, scenarios.xml and CII-DT-097. Keep strict findings
// intact unless the caller explicitly selects the compatibility estimate.
// KoSIT validator-configuration-xrechnung 3.0.2, scenarios.xml. Match
// direct children on the scenario paths. Profile inference sees only the
// first ID, so it cannot detect a second conflicting scenario by itself.
function kositScenario(root: XmlElement, syntax: "cii" | "ubl") {
  const xr = CUSTOMIZATION_IDS["xrechnung-ubl"];
  const extension = xr + "#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0";
  const cvd = xr + "#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9";
  const { rsm, ram } = CII_NAMESPACES;
  const ids = syntax === "ubl"
    ? childrenNamed(root, "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2", "CustomizationID")
    : childrenNamed(root, rsm, "ExchangedDocumentContext")
      .flatMap(c => childrenNamed(c, ram, "GuidelineSpecifiedDocumentContextParameter"))
      .flatMap(p => childrenNamed(p, ram, "ID"));
  if (!ids.length || ids.some(id => id.children.length || ![xr, extension, cvd].includes(id.text))) return;
  const scenarios = new Set(ids.map(id => id.text));
  if (scenarios.size > 1 && (syntax === "cii" || root.local === "Invoice"))
    return "conflict";
  if (ids.length !== 1) return;
  if (syntax === "ubl" && root.local === "CreditNote" && scenarios.has(extension)) return "unsupported-credit";
  if (scenarios.has(xr)) return "base";
}

// In CII BR-CO-10 this KoSIT configuration sums untyped line values as
// doubles before casting to decimal. Keep that estimate out of corrections.
function ciiSumDifference(invoice: InvoiceInput) {
  const lines = invoice.declaredTotals?.lineNetAmounts;
  const stated = invoice.declaredTotals?.lineExtensionAmount;
  if (!lines || lines.length < 2 || typeof stated !== "number" ||
      lines.length !== invoice.lines.length || Number(stated.toFixed(2)) !== stated) return;
  let approximate = 0;
  for (const n of lines) {
    if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > MAX_MONETARY_AMOUNT || Number(n.toFixed(2)) !== n) return;
    approximate += n;
  }
  // XPath round breaks exact half-cent ties toward positive infinity.
  const rounded = approximate < 0 && Math.abs(approximate) % 0.25 === 0.125
    ? Math.round(approximate * 100) / 100 : Number(approximate.toFixed(2));
  let exact: number;
  try { exact = sumAmounts(lines as number[]); } catch { return; }
  if (exact === rounded || (stated !== rounded && stated !== exact)) return;
  return { exact, stated, rounded };
}

function assess(findings: DocumentFinding[], mode: "strict" | "kosit", root: XmlElement,
  invoice: InvoiceInput, syntax: "cii" | "ubl", declared: boolean, exact: ReturnType<typeof exactDocument>): NonNullable<DocumentValidation["verdicts"]> {
  const strictValid = !findings.some(f => f.severity === "fatal");
  const configuration = "KoSIT 1.6.3 / XRechnung 3.0.2";
  const scenario = declared && invoice.profile === "xrechnung-" + syntax ? kositScenario(root, syntax) : undefined;
  // A scenario mismatch is a routing failure, not a generic invoice error.
  // Keep strict findings and the strict verdict independent of the estimate.
  if (scenario === "conflict" || scenario === "unsupported-credit")
    return { mode: "strict", configuration, strictValid, kositAccepted: false,
      explanation: scenario === "conflict"
        ? "KoSIT finds more than one XRechnung profile. Confirm the required profile with the buyer and export a single specification identifier (BT-24)."
        : "KoSIT has no XRechnung Extension scenario for UBL credit notes. Ask the buyer which credit note profile to use, then export the credit note again." };
  if (!scenario)
    return { mode: "strict", configuration, strictValid, kositAccepted: null,
      explanation: "Only standalone XRechnung 3.0 UBL or CII XML supports this estimate. Strict validation applies." };

  const difference = !exact && syntax === "cii" &&
    !findings.some(f => f.severity === "fatal" && (f.rule === "BR-DEC-23" || f.rule === "BR-DEC-09"))
    ? ciiSumDifference(invoice) : undefined;
  const reasons = new Set<string>();
  let kositAccepted = true;
  let blockingDate = "";
  let missingBreakdown = "";
  for (const f of findings) {
    if (f.severity !== "fatal") continue;
    let reason = "";
    if (f.rule === "BR-CL-23")
      reason = "The unit code is outside the permitted list. Strict validation rejects it. KoSIT treats BR-CL-23 as a warning. Use the code for the actual unit, such as HUR for hours.";
    if (f.rule === "BR-CL-21")
      reason = "The item identifier uses an unrecognised scheme. Strict validation rejects it. KoSIT treats BR-CL-21 as a warning. Check the scheme against ISO 6523.";
    if (f.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" && f.field === "BT-2") {
      const child = (el: XmlElement | undefined, ns: string, name: string) =>
        el?.children.find(c => c.namespace === ns && c.local === name);
      const { rsm, ram, udt } = CII_NAMESPACES;
      const date = child(child(child(root, rsm, "ExchangedDocument"), ram, "IssueDateTime"), udt, "DateTimeString");
      // Check the original lexical form. The normalised model alone cannot
      // distinguish 20260229 from a malformed, hyphenated CII date.
      const issue = syntax === "ubl" ? invoice.issueDate.replace(/-/g, "") : date?.text.trim() ?? "";
      if ((syntax === "ubl" || (date && attr(date, "format") === "102")) && /^[0-9]{4}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/.test(issue) && /^\d{4}-\d{2}-\d{2}$/.test(invoice.issueDate)) {
        const [year = 0, month = 0, day = 0] = invoice.issueDate.split("-").map(Number);
        const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
        const last = [0,31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31][month] ?? 31;
        if (year > 0 && day > last) {
          const name = "January February March April May June July August September October November December".split(" ")[month - 1];
          const why = month === 2 && !leap ? year + " is not a leap year, so February has only 28 days." :
            name + " " + year + " has only " + last + " days.";
          const detail = name + " " + day + ", " + year + " does not exist. " + why;
          if (syntax === "ubl") {
            kositAccepted = false;
            blockingDate = detail + " UBL requires a real calendar date. Both checks reject it.";
            f.message = blockingDate;
            f.fix = "Confirm the issue date on the original invoice and enter it as YYYY-MM-DD.";
            continue;
          }
          reason = detail +
            " Strict validation checks the calendar. KoSIT’s CII rule checks the eight digits and allows days 01 through 31 in every month. Confirm the actual issue date before sending.";
          f.message = reason;
          f.fix = "Check the source invoice and enter its actual issue date in YYYYMMDD format.";
        }
      }
    }
    if (syntax === "cii" && !reason) {
      const field = ciiCalendarField(root, invoice, f);
      if (field) {
        reason = (f.shortMessage ?? "Check the " + field.label + ".") +
          " Strict validation rejects this date. KoSIT can accept the eight digits even when the day does not exist.";
        f.message = reason;
        f.fix = "Confirm the " + field.label + " on the original invoice and enter it as YYYYMMDD.";
      }
    }
    if (syntax === "cii" && f.rule === "BR-S-01" &&
        invoice.lines.filter(line => line.vatCategory === "S").length >= 2 &&
        !invoice.declaredTotals?.subtotals?.some(group => group.category === "S")) {
      // KoSIT 1.6.3 / CII BR-S-01 sums line and header counts. Do not
      // silently approve a missing VAT group on the strength of that count.
      missingBreakdown = "The standard-rate VAT breakdown is missing. KoSIT can count two standard-rated lines and overlook the missing group. Both Attestwire modes still require it, even when the total is zero.";
      f.message = missingBreakdown;
    }
    if (difference && f.rule === "BR-CO-10" && difference.stated === difference.rounded) {
      reasons.add("KoSIT may accept this CII line total because it loses precision when adding large amounts. Both Attestwire modes still require the exact sum of " + difference.exact.toFixed(2) + ".");
      continue;
    }
    if (!reason) { kositAccepted = false; continue; }
    if (reasons.size < 5) reasons.add(reason);
    if (f.message !== reason) f.message = reason + " " + f.message;
    if (mode === "kosit") f.severity = "warning";
  }
  if (missingBreakdown) reasons.add(missingBreakdown);
  if (blockingDate) reasons.add(blockingDate);
  else if (!missingBreakdown && reasons.size && !kositAccepted) reasons.add("Other errors still block acceptance.");
  if (difference && difference.stated === difference.exact) {
    const message = "The lines add up to " + difference.exact.toFixed(2) +
      ". KoSIT may reject this CII invoice because its calculation rounds the sum to " + difference.rounded.toFixed(2) + ".";
    const fix = "Keep the exact total. Ask the receiver to check BR-CO-10 before sending.";
    reasons.add(message + " " + fix);
    kositAccepted = false;
    findings.push({rule:"BR-CO-10", field:"BT-106", receiverPrecision:true, severity:mode === "kosit" ? "fatal" : "warning", message, fix});
  }
  // Never use a receiver's floating-point behaviour to waive an actual
  // decimal inconsistency or to generate altered cents.
  if (exact && kositAccepted) {
    const likely = wideEstimate(exact.linesForEstimate, exact.taxesForEstimate, exact.allowancesForEstimate,
      exact.chargesForEstimate, exact.exactTotals, syntax === "cii");
    if (likely.length) {
      kositAccepted = false;
      const message = "The amounts pass the decimal checks. KoSIT may lose precision when checking large values and reject this invoice.";
      const fix = "Keep the exact amounts. Ask the receiver to check " + likely.map(f => f.rule).join(", ") + " before sending.";
      reasons.add(message + " " + fix);
      for (const f of likely) findings.push({...f,receiverPrecision:true,severity:mode==="kosit"?"fatal":"warning",message,fix});
    }
  }
  return { mode, strictValid, kositAccepted, configuration,
    explanation: reasons.size ? [...reasons].join(" ") : "The strict verdict and the KoSIT estimate agree." };
}

function unreadable(rule: string, message: string, fix: string, error?: Error & { code: string }): DocumentValidation {
  const result: DocumentValidation = {
    valid: false,
    syntax: null,
    profile: null,
    container: null,
    errors: [{ rule, field: "document", severity: "fatal", message, fix }],
    warnings: [],
    information: [],
    invoice: null,
    unmapped: [],
  };
  if (error) result.error = error;
  return result;
}

/**
 * A container finding as `validate` reports it: the `TeachingError` fields and
 * nothing else. The observation's `id` stays on `extractFacturX`'s result; the
 * hosted API passes these findings through verbatim, and its schema admits no
 * other key.
 */
function asDocumentFinding(f: FacturXFinding): DocumentFinding {
  return { rule: f.rule, field: f.field, severity: f.severity, message: f.message, fix: f.fix };
}

/** A result with the container's findings added, each under its severity. */
function withContainer(result: DocumentValidation, aboutThePdf: readonly FacturXFinding[]): DocumentValidation {
  if (aboutThePdf.length === 0) return result;
  const found = aboutThePdf.map(asDocumentFinding);
  return {
    ...result,
    warnings: [...found.filter((f) => f.severity === "warning"), ...result.warnings],
    information: [...found.filter((f) => f.severity === "information"), ...result.information],
  };
}

function tooLarge(err: Error & { code: string }): DocumentValidation {
  return unreadable(
    "AW-SIZE",
    `This is larger than the default limits: ${err.message.split(". ")[0]}.`,
    "If a document this size is expected, raise the limit it names through the limits (XML) or pdfLimits (PDF) option.",
    err,
  );
}

/** Does this error come from the engine's own readers (ParseError, PdfError)? */
function isReadFailure(err: unknown): err is Error & { code: string } {
  const code = (err as { code?: unknown } | null)?.code;
  return /^(xml_|unsupported_|pdf_|facturx_)/.test(String(code ?? ""));
}

/** Reader codes that mean "too big", not "broken". */
export const SIZE_CODES: ReadonlySet<string> = new Set([
  "xml_too_large",
  "xml_too_many_elements",
  "pdf_stream_too_large",
  "pdf_total_inflated_too_large",
  "pdf_attachment_too_large",
]);

/**
 * What a file that is not an invoice actually is, from its first bytes, so
 * the answer is "this is a ZIP archive" rather than an XML parser's complaint
 * about character 0. Null when it looks like it could be XML.
 */
export function notXml(bytes: Uint8Array): { what: string; fix: string } | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 512));
  if (bytes.length === 0) return { what: "an empty file", fix: "Export the invoice again. Check that the new file is larger than 0 bytes before retrying." };
  if (head.startsWith("PK\x03\x04")) {
    return { what: "a ZIP archive", fix: "Extract the archive. Check each invoice XML or Factur-X PDF separately." };
  }
  const text = head.replace(/^﻿|^\xEF\xBB\xBF/, "").trimStart();
  if (text.startsWith("{") || text.startsWith("[")) {
    return {
      what: "JSON, not XML",
      fix: "This reads UBL or CII XML. If the JSON is an invoice object for this library, call validateInput() on it from code.",
    };
  }
  // Advance only past complete leading comments. Never reconsider a delimiter.
  let offset = 0;
  while (text.startsWith("<!--", offset)) {
    const end = text.indexOf("-->", offset + 4);
    if (end === -1) break;
    offset = end + 3;
    while (offset < text.length && /\s/.test(text.charAt(offset))) offset++;
  }
  if (/^<(!doctype\s+html|html[\s>])/i.test(text.slice(offset))) {
    return { what: "an HTML page", fix: "You may have saved a login page. Download the invoice XML or Factur-X PDF from the original source and check the new file." };
  }
  if (head.includes("\0") && !(bytes[0] === 0xff && bytes[1] === 0xfe) && !(bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return { what: "a binary file, not XML", fix: "Pass the invoice's .xml file, or a Factur-X / ZUGFeRD .pdf." };
  }
  return null;
}

/**
 * The finding for a file whose bytes are not the text it says they are, as
 * `[message, fix]`. The engine takes a string and does not read the
 * declaration, so the decoding is done here (xml-decode.ts), and strictly: a
 * file that does not decode is a finding, not a replacement character.
 */
function undecodable({ problem, label }: UndecodableXml): [message: string, fix: string] {
  const fix = "Save the file as UTF-8, or declare the encoding it is actually in.";
  switch (problem) {
    case "unsupported":
      return [`This could not be decoded: it declares encoding "${label}", which this runtime cannot decode.`, fix];
    case "invalid":
      return [`This could not be decoded: it contains bytes that are not valid ${label}.`, fix];
    case "mislabelled":
      return [
        `This declares encoding "${label}", but its bytes are UTF-8: it was converted to UTF-8 and its ` +
          "declaration was not. Read as it declares, which is how an XML processor reads it, every " +
          "non-ASCII character in it comes out as two or more wrong ones.",
        `Change the declaration to encoding="UTF-8", which is what the file is; or, if it is meant to ` +
          `be ${label}, save it in ${label} again.`,
      ];
  }
}

/** Profiles that exist in only one syntax. en16931 is either. */
const PROFILE_SYNTAX: Partial<Record<Profile, "ubl" | "cii">> = {
  "xrechnung-ubl": "ubl",
  "xrechnung-cii": "cii",
  "facturx-en16931": "cii",
};

/**
 * Factur-X / ZUGFeRD profiles below EN 16931: they are not full invoices.
 * Read by the classifier the container's metadata checks use, so this finding
 * and those can never disagree about what a BT-24 declares.
 */
function subInvoiceProfile(customizationId: string | undefined): string | null {
  const level = facturXLevel(customizationId);
  return level === "MINIMUM" || level === "BASIC WL" ? level : null;
}
