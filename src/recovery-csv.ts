/**
 * Offline, read-only CSV comparison. Use one store, period and currency basis.
 * Order references are exact strings (including # and leading zeroes). Never
 * infer a match from a name, date or amount. Only aggregate counts are suitable
 * for analytics. Reports and downloads contain local order/document references.
 */
type Locale = "en" | "de";
type OrderField = "order" | "total" | "currency" | "refunded" | "test" | "status" | "cancelled";
type DocumentField = "order" | "number" | "total" | "currency" | "kind";

export interface XeroRecoveryOptions {
  /** Confirm that each document covers a single order. Summary and payout postings are unsupported. */
  posting: "per-order";
  /** Document totals include tax and may repeat across distinct items.
   * Line totals must already include tax, discounts and any rounding adjustments. */
  basis: "document" | "line";
  /** Optional separate export of issued sales credit notes for the same orders. */
  credits?: string;
  creditDocuments?: Partial<Record<DocumentField, string>>;
  /** The main CSV includes all issued invoices and credits. Requires a type column. */
  combined?: boolean;
}

export interface RecoveryOptions {
  /** Explicit Xero sales export handling. Otherwise supply one row per issued document. */
  xero?: XeroRecoveryOptions;
  /** Exact CSV column headings. Empty string disables an optional column. */
  orders?: Partial<Record<OrderField, string>>;
  documents?: Partial<Record<DocumentField, string>>;
  locale?: Locale;
}

export type RecoveryCode =
  | "missing_invoice"
  | "orphan_document"
  | "multiple_invoices"
  | "duplicate_document"
  | "test_order"
  | "excluded_order"
  | "currency"
  | "amount"
  | "missing_credit"
  | "credit_amount"
  | "unexpected_credit"
  | "credit_unchecked"
  | "status_unchecked";

export interface RecoveryFinding {
  code: RecoveryCode;
  order: string;
  documents: string[];
  message: string;
  action: string;
}

export interface RecoveryReport {
  /** Unique order references in the orders export, before exclusions. */
  orders: number;
  /** Document rows in the ledger, including duplicate rows. */
  documents: number;
  /** Order references present on both sides, regardless of findings. */
  linked: number;
  /** Linked orders with paid/refunded status and no known exclusion. Check
   * checks.testOrders before treating absent test flags as confirmed live. */
  liveLinked?: number;
  /** Potential line-item rows. Check the format before counting an activation or offering a report. */
  ambiguous?: boolean;
  /** At least one usable overlap and a concrete review item. Not a payment or access check. */
  eligible: boolean;
  matched: number;
  /** Distinct references requiring review, including orphans outside the orders export. */
  review: number;
  excluded: number;
  counts: Partial<Record<RecoveryCode, number>>;
  findings: RecoveryFinding[];
  warnings: string[];
  /** Available source columns, not a guarantee every row could be checked. */
  checks: { refunds: boolean; testOrders: boolean; status: boolean };
  /** Kept locally for rechecks. Never send this array to analytics. */
  matchedOrders: string[];
  /** Source columns needed to avoid claiming a fix when a field disappears. */
  coverage: { cancellations: boolean; refundAmounts: boolean; documentType: boolean };
  locale: Locale;
}

export class RecoveryCsvError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RecoveryCsvError";
  }
}

const say = (locale: Locale, en: string, de: string) => (locale === "de" ? de : en);
function fail(locale: Locale, code: string, en: string, de: string): never {
  throw new RecoveryCsvError(code, say(locale, en, de));
}

const ORDER = {
  order: ["Name", "Order", "Order number", "Order name", "Bestellung", "Bestellnummer"],
  total: ["Total", "Order total", "Gesamt", "Gesamtbetrag"],
  currency: ["Currency", "Currency code", "Währung", "Waehrung"],
  refunded: ["Refunded Amount", "Refunded", "Erstatteter Betrag"],
  test: ["Test", "Test order", "Testbestellung"],
  status: ["Financial Status", "Payment status", "Zahlungsstatus"],
  cancelled: ["Cancelled at", "Canceled at", "Storniert am"],
};
const DOC = {
  order: [
    "Order",
    "Order number",
    "Order name",
    "Order reference",
    "Shopify order",
    "Shopify order number",
    "Bestellung",
    "Bestellnummer",
  ],
  number: [
    "Invoice Number",
    "Invoice",
    "Document number",
    "Document",
    "Number",
    "Rechnungsnummer",
    "Belegnummer",
  ],
  total: [
    "Total",
    "Invoice total",
    "Gross total",
    "Amount",
    "Gross amount",
    "Gesamt",
    "Gesamtbetrag",
    "Bruttobetrag",
  ],
  currency: ORDER.currency,
  kind: ["Type", "Kind", "Document type", "Invoice type", "Typ", "Belegart"],
};
const key = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[ _-]+/g, " ");

// CSV text is bounded before splitting. Parsing is linear, including quoted
// newlines and doubled quotes. No external parser or file/network access.
function readCsv(text: string, locale: Locale, headerOnly = false): string[][] {
  if (
    typeof text !== "string" ||
    text.length > 10_000_000 ||
    new TextEncoder().encode(text).length > 10_000_000
  )
    fail(
      locale,
      "size",
      "Use UTF-8 CSV files up to 10 MB each. Export a shorter period if needed.",
      "Verwenden Sie UTF-8-CSV-Dateien bis 10 MB pro Datei. Wählen Sie bei Bedarf einen kürzeren Zeitraum.",
    );
  if (/[\u0000\ufffd]/.test(text))
    fail(
      locale,
      "encoding",
      "The file contains unreadable characters. Export it again as UTF-8 CSV.",
      "Die Datei enthält unlesbare Zeichen. Exportieren Sie sie erneut als UTF-8-CSV.",
    );
  text = text.replace(/^\uFEFF/, "").replace(/^(?:[ ]*[\r\n])+/, "");
  const malformed = (): never =>
    fail(
      locale,
      "syntax",
      "Check the quotation marks in the CSV. Export the original data again with quoted fields.",
      "Prüfen Sie die Anführungszeichen in der CSV-Datei. Exportieren Sie die Originaldaten erneut mit Textbegrenzern.",
    );
  const limit = (): never =>
    fail(
      locale,
      "limit",
      "Use up to 25,000 rows, 200 columns and 500,000 cells per CSV. Remove unused columns or shorten the period.",
      "Verwenden Sie pro CSV bis zu 25.000 Zeilen, 200 Spalten und 500.000 Zellen. Entfernen Sie ungenutzte Spalten oder verkürzen Sie den Zeitraum.",
    );
  let quoted = false,
    sep = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === "\r" || c === "\n") break;
    if (c === "," || c === ";" || c === "\t") {
      if (sep && sep !== c) malformed();
      sep = c;
    }
  }
  if (!sep)
    fail(
      locale,
      "header",
      "Use a CSV with column names on the first row. Separate columns with commas, semicolons or tabs.",
      "Verwenden Sie eine CSV mit Spaltennamen in der ersten Zeile. Trennen Sie Spalten mit Kommas, Semikolons oder Tabulatoren.",
    );

  const rows: string[][] = [];
  let row: string[] = [],
    start = 0,
    closed = false,
    cells = 0;
  quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) malformed();
      if (c === '"') {
        if (text[i + 1] === '"') i++;
        else {
          closed = true;
          quoted = false;
        }
      }
      continue;
    }
    if (c === '"' && start === i) {
      quoted = true;
      continue;
    }
    if (c !== undefined && c !== sep && c !== "\n" && c !== "\r") {
      if (c === '"' || closed) malformed();
      continue;
    }
    const raw = closed ? text.slice(start + 1, i - 1).replace(/""/g, '"') : text.slice(start, i);
    row.push(raw.trim());
    if (row.length > 200 || ++cells > 500_200) limit();
    closed = false;
    if (c === "\r" && text[i + 1] === "\n") i++;
    start = i + 1;
    if (c === sep) continue;
    if (row.some(Boolean)) {
      if (!rows.length) {
        if (
          row.some((h) => !h || h.length > 160 || /[\r\n]/.test(h)) ||
          new Set(row.map(key)).size !== row.length
        )
          fail(
            locale,
            "header",
            "Give each CSV column a short, unique name before comparing files.",
            "Geben Sie jeder CSV-Spalte vor dem Vergleich einen kurzen, eindeutigen Namen.",
          );
        if (headerOnly) return [row];
      } else if (row.length !== rows[0]!.length) {
        fail(
          locale,
          "width",
          `CSV record ${rows.length + 1} has a different number of columns. Check the separators and quoted amounts.`,
          `CSV-Datensatz ${rows.length + 1} hat eine abweichende Spaltenzahl. Prüfen Sie Trennzeichen und Beträge in Anführungszeichen.`,
        );
      }
      rows.push(row);
      if (rows.length > 25_001 || (rows.length - 1) * row.length > 500_000) limit();
    }
    row = [];
  }
  if (rows.length < 2)
    fail(
      locale,
      "empty",
      "This export has no records. Choose a CSV with a header and at least one record.",
      "Der Export enthält keine Einträge. Wählen Sie eine CSV mit Kopfzeile und mindestens einem Datensatz.",
    );
  return rows;
}

/** For local mapping controls. Always render untrusted headers as plain text. */
export function recoveryHeaders(csv: string, locale: Locale = "en"): string[] {
  return readCsv(csv, locale, true)[0]!;
}

function columns<K extends string>(
  header: string[],
  aliases: Record<K, string[]>,
  mapping: Partial<Record<K, string>> | undefined,
  required: K[],
  locale: Locale,
): Record<K, number> {
  const keys = header.map(key),
    result = {} as Record<K, number>,
    used = new Set<number>();
  for (const field of Object.keys(aliases) as K[]) {
    const choice = mapping?.[field];
    const names =
      choice === undefined ? aliases[field].map(key) : typeof choice === "string" ? [key(choice)] : [];
    const candidates = keys.flatMap((k, i) => (names.includes(k) ? [i] : []));
    const idx = candidates[0] ?? -1;
    if (
      (idx === -1 && (required.includes(field) || (choice !== undefined && choice !== ""))) ||
      candidates.length > 1 ||
      used.has(idx)
    ) {
      const de = {
        order: "Bestellnummer",
        currency: "Währung",
        total: "Gesamtbetrag",
        refunded: "Erstatteter Betrag",
        status: "Zahlungsstatus",
        test: "Testbestellung",
        cancelled: "Storniert am",
        number: "Belegnummer",
        kind: "Belegart",
      };
      const label = locale === "de" ? de[field as keyof typeof de] : aliases[field][0];
      fail(
        locale,
        "mapping",
        `Choose a single column for “${label}”. Use a different column for each field.`,
        `Wählen Sie für „${label}“ genau eine Spalte. Verwenden Sie für jedes Feld eine eigene Spalte.`,
      );
    }
    if (idx !== -1) used.add(idx);
    result[field] = idx;
  }
  return result;
}

// Two decimal places, no grouping or scientific notation. "1,234" is
// deliberately rejected rather than interpreted as 1.234 or 1234.
function cents(value: string, n: number, locale: Locale, credit = false): bigint {
  const m = /^(-?)(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!m || (m[1] && !credit))
    fail(
      locale,
      "amount",
      `Check the amount in record ${n}. Use a number such as 1234.56 or 1234,56 without a thousands separator. Only credit notes can be negative.`,
      `Prüfen Sie den Betrag in Datensatz ${n}. Verwenden Sie z. B. 1234,56 ohne Tausendertrennzeichen. Nur Gutschriften dürfen negativ sein.`,
    );
  return BigInt(m[2]!) * 100n + BigInt((m[3] ?? "").padEnd(2, "0"));
}
function amountText(amount: bigint, locale: Locale): string {
  return String(amount / 100n) + (locale === "de" ? "," : ".") + String(amount % 100n).padStart(2, "0");
}
function currency(value: string, n: number, locale: Locale) {
  if (!/^[a-zA-Z]{3}$/.test(value))
    fail(
      locale,
      "currency",
      `Check the currency in record ${n}. Use a three-letter code such as EUR.`,
      `Prüfen Sie die Währung in Datensatz ${n}. Verwenden Sie einen dreistelligen Code wie EUR.`,
    );
  return value.toUpperCase();
}
function reference(value: string, n: number, locale: Locale) {
  if (!value || value.length > 128 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value))
    fail(
      locale,
      "reference",
      `Check record ${n}. Supply the complete order or document number on one line, up to 128 characters.`,
      `Prüfen Sie Datensatz ${n}. Geben Sie die vollständige Bestell- oder Belegnummer in einer Zeile mit bis zu 128 Zeichen an.`,
    );
  return value;
}
function inFile<T>(locale: Locale, order: boolean, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof RecoveryCsvError) {
      const file = order ? say(locale, "Orders", "Bestellungen") : say(locale, "Documents", "Belege");
      throw new RecoveryCsvError(e.code, file + " · " + e.message);
    }
    throw e;
  }
}
type Sale = {
  total: bigint;
  currency: string;
  refunded?: bigint;
  refundExpected: boolean;
  test?: boolean;
  excluded: boolean;
  unknown: boolean;
  id?: string;
};
type Entry = { number: string; credit: boolean; total: bigint; currency: string };
const paid = ["paid", "bezahlt", "refunded", "erstattet", "partially refunded", "teilweise erstattet"];
const pending = [
  "pending",
  "authorized",
  "voided",
  "expired",
  "unpaid",
  "cancelled",
  "canceled",
  "ausstehend",
  "autorisiert",
  "storniert",
  "unbezahlt",
];

function readOrders(csv: string, options: RecoveryOptions, locale: Locale) {
  const rows = readCsv(csv, locale);
  const header = rows[0]!;
  const col = columns<OrderField>(header, ORDER, options.orders, ["order", "currency", "total"], locale);
  const id = header.findIndex((h) => key(h) === "id");
  const lineColumns = header.flatMap((h, i) =>
    /^lineitem (name|quantity|sku|price)$/.test(key(h)) ? [i] : [],
  );
  const sales = new Map<string, Sale>();
  let previous = "";
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!,
      n = i + 1;
    const order = row[col.order]!;
    const isLine = lineColumns.some((idx) => row[idx]);
    const base = sales.get(order || previous);
    if (isLine && base && !row[col.total] && (!order || order === previous)) {
      // Shopify repeats Name for additional line items and leaves order
      // fields blank. Refuse contradictory partial rows instead of guessing.
      if (
        (!row[id] || row[id] === base.id) &&
        (!row[col.currency] || row[col.currency]!.toUpperCase() === base.currency) &&
        !row[col.refunded] &&
        !row[col.status] &&
        !row[col.test] &&
        !row[col.cancelled]
      )
        continue;
    }
    reference(order, n, locale);
    if (sales.has(order))
      fail(
        locale,
        "duplicate_order",
        `Order totals repeat in record ${n}. Use one store and one total per order. Keep the original Shopify line items together.`,
        `In Datensatz ${n} wiederholt sich die Bestellung. Verwenden Sie einen Shop und einen Gesamtbetrag pro Bestellung. Lassen Sie die Positionen zusammen.`,
      );
    const status = key(row[col.status] ?? "");
    const flag = key(row[col.test] ?? "");
    const test = ["true", "1", "yes", "ja"].includes(flag)
      ? true
      : ["false", "0", "no", "nein"].includes(flag)
        ? false
        : undefined;
    const refundExpected = paid.slice(2).includes(status);
    sales.set(order, {
      currency: currency(row[col.currency]!, n, locale),
      total: cents(row[col.total]!, n, locale),
      refunded: row[col.refunded] ? cents(row[col.refunded]!, n, locale) : undefined,
      refundExpected,
      test,
      id: row[id],
      excluded: !!row[col.cancelled] || pending.includes(status),
      unknown:
        (col.test >= 0 && test === undefined) ||
        (col.status >= 0 && !paid.includes(status) && !pending.includes(status)),
    });
    previous = order;
  }
  return { sales, col };
}
/** Xero sales exports have one row per line. Keep the exact Shopify reference.
 * Never sum a repeated document total. Never infer tax from a unit price.
 * See https://central.xero.com/0/article/Export-invoices-and-bills */
function readXero(csv: string, options: RecoveryOptions, locale: Locale) {
  const x = options.xero!;
  if (!x || x.posting !== "per-order")
    fail(
      locale, "xero_posting",
      "Daily and payout totals combine orders. Export issued invoices with a separate Shopify order reference for each one.",
      "Tages- und Auszahlungssummen fassen Bestellungen zusammen. Exportieren Sie ausgestellte Rechnungen mit je einer Shopify-Bestellnummer.",
    );
  if (
    !["document", "line"].includes(x.basis) ||
    (x.combined !== undefined && typeof x.combined !== "boolean") ||
    (x.combined && x.credits !== undefined)
  )
    fail(
      locale, "xero_format",
      "Choose gross totals per document or per line. Include credit notes in the same file or a separate file, never both.",
      "Wählen Sie Bruttobeträge je Beleg oder je Position. Geben Sie Gutschriften nur einmal an, in derselben oder einer separaten Datei.",
    );

  type Group = {
    entry: Entry;
    order: string;
    sign: boolean;
    identity: string;
    lines: Set<string>;
  };
  const groups = new Map<string, Group>();
  function readFile(text: string, separateCredits: boolean) {
    const rows = readCsv(text, locale);
    const head = rows[0]!;
    const names = head.map((s) => key(s).replace(/^\*/, "").replace(/ /g, ""));
    const mapping = separateCredits ? x.creditDocuments : options.documents;
    // Accept the starred column names used by Xero templates as well as exports.
    const aliases = {
      ...DOC,
      order: [...DOC.order, "Reference"],
      number: [...DOC.number, "InvoiceNumber", "*InvoiceNumber", "CreditNoteNumber", "Credit Note Number"],
      currency: [...DOC.currency, "CurrencyCode"],
      total: x.basis === "line"
        ? ["Gross line total", "Line gross", "Line total incl tax", "LineGross", "Total", "Amount"]
        : [...DOC.total, "InvoiceTotal", "CreditNoteTotal", "Credit Note Total"],
    };
    const required: DocumentField[] = ["order", "number", "currency", "total"];
    if (x.combined) required.push("kind");
    const col = columns<DocumentField>(head, aliases, mapping, required, locale);
    const totalName = names[col.total]!;
    if (
      /^(?:lineamount|unitamount|subtotal|totalnet|taxamount|taxtotal|amountpaid|amountdue|invoiceamountpaid|invoiceamountdue|amountcredited|balance|discount|quantity|netamount|tax|unitprice)$/.test(totalName) ||
      (x.basis === "line" && totalName === "total" && names.includes("lineamount")) ||
      (x.basis === "line" && /^(?:invoicetotal|creditnotetotal|grosstotal)$/.test(totalName)) ||
      (x.basis === "document" && /^(?:grosslinetotal|linegross|linetotalincltax)$/.test(totalName))
    )
      fail(
        locale, "xero_amount",
        "Choose the invoice total including tax or a verified gross line total. For a Xero sales export, select the whole document and use Total.",
        "Wählen Sie die Gesamtsumme einschließlich Steuern oder einen geprüften Bruttobetrag je Position. Für den Xero-Verkaufsexport wählen Sie den ganzen Beleg und die Spalte Total.",
      );
    if (x.basis === "line" && totalName === "total" && names.includes("lineamount"))
      fail(
        locale, "xero_amount",
        "Total can repeat for every item in a Xero invoice. Choose the document format or select a separate gross line amount.",
        "Total kann für jede Rechnungsposition denselben Betrag enthalten. Wählen Sie das Belegformat oder einen separaten Bruttobetrag je Position.",
      );
    if (!separateCredits && names[col.number] === "creditnotenumber")
      fail(
        locale, "xero_type",
        "This looks like a credit note file. Choose the invoice export first and add credit notes separately.",
        "Diese Datei enthält offenbar Gutschriften. Wählen Sie zuerst den Rechnungsexport und ergänzen Sie die Gutschriften separat.",
      );
    const statuses = names.flatMap((s, i) => ["status", "invoicestatus", "documentstatus"].includes(s) ? [i] : []);
    const types = names.flatMap((s, i) => ["type", "invoicetype", "documenttype"].includes(s) || i === col.kind ? [i] : []);
    const identity = names.flatMap((s, i) =>
      ["invoiceid", "creditnoteid", "invoicedate", "creditnotedate", "contactname", "status"].includes(s) ? [i] : [],
    );
    const lineId = names.findIndex((s) => ["lineitemid", "linenumber", "lineid"].includes(s));
    const fields = names.flatMap((s, i) =>
      ["lineitemid", "linenumber", "lineid", "description", "inventoryitemcode", "quantity", "unitamount", "discount", "lineamount", "taxamount", "accountcode", "taxtype"].includes(s) ? [i] : [],
    );
    const creditTypes = ["salescreditnote", "accreccredit", "creditnote", "credit", "creditmemo", "381", "gutschrift"];
    const invoiceTypes = ["salesinvoice", "accrec", "invoice", "380", "rechnung"];
    const initial = groups.size;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]!, n = i + 1;
      const order = reference(row[col.order]!, n, locale);
      const number = reference(row[col.number]!, n, locale);
      if (
        /\b(?:summary|daily|payout|settlement|journal|sammelrechnung|tagesumsatz|auszahlung)\b/i.test(order) ||
        /^\d{4}-\d\d-\d\d$/.test(order) || /#\d+.+#\d+/.test(order)
      )
        fail(
          locale, "xero_summary",
          `Record ${n} looks like a combined posting. Use the exact Shopify order number for one order per invoice.`,
          `Datensatz ${n} sieht nach einer Sammelbuchung aus. Verwenden Sie pro Rechnung die genaue Shopify-Bestellnummer einer einzelnen Bestellung.`,
        );
      if (statuses.some((idx) =>
        !["paid", "authorised", "authorized", "awaiting payment", "partially paid", "bezahlt", "teilweise bezahlt"].includes(key(row[idx]!))))
        fail(
          locale, "xero_status",
          `Check the status in record ${n}. Export only issued sales invoices and credit notes. Exclude drafts and voided documents.`,
          `Prüfen Sie den Status in Datensatz ${n}. Exportieren Sie nur ausgestellte Ausgangsrechnungen und Gutschriften ohne Entwürfe oder stornierte Belege.`,
        );
      const kinds = types.map((idx) => key(row[idx]!).replace(/ /g, ""));
      const credit = separateCredits || (!!x.combined && creditTypes.includes(kinds[0]!));
      if (kinds.some((k) => !(credit ? creditTypes : invoiceTypes).includes(k)))
        fail(
          locale, "xero_type",
          `Check the document type in record ${n}. If the file includes sales invoices and credit notes, choose the combined file option and select the Type column.`,
          `Prüfen Sie die Belegart in Datensatz ${n}. Enthält die Datei Rechnungen und Gutschriften, wählen Sie die gemeinsame Datei und die Spalte Type.`,
        );
      const raw = row[col.total]!;
      // Xero US exports monetary values at four decimal places. Strip
      // only redundant zeros. Never round a sub-cent amount or reinterpret
      // a three-digit thousands group as a decimal fraction.
      const total = cents(raw.replace(/^(-?\d{1,12}[.,]\d{2})00$/, "$1"), n, locale, credit);
      const unit = currency(row[col.currency]!, n, locale);
      const signature = JSON.stringify(identity.map((j) => row[j]));
      const detail = fields.map((j) => row[j]);
      const line = row[lineId]
        ? JSON.stringify(row[lineId])
        : JSON.stringify([x.basis === "line" ? String(total) : "", ...detail]);
      const sign = raw.startsWith("-");
      const previous = groups.get(number);
      if (!previous) {
        groups.set(number, {
          entry: { number, credit, total, currency: unit },
          order, identity: signature, lines: new Set([line]), sign,
        });
        if (groups.size - initial >= 500)
          fail(
            locale, "xero_limit",
            "Xero can stop at 500 transactions. Choose a shorter period in both systems and export fewer than 500 documents per file.",
            "Xero kann den Export bei 500 Vorgängen beenden. Wählen Sie in beiden Systemen einen kürzeren Zeitraum mit weniger als 500 Belegen pro Datei.",
          );
        continue;
      }
      const entry = previous.entry;
      if (
        previous.order !== order || previous.identity !== signature || previous.sign !== sign ||
        entry.credit !== credit || entry.currency !== unit || previous.lines.has(line) ||
        (x.basis === "document" && (entry.total !== total || !detail.some(Boolean)))
      )
        fail(
          locale, "xero_ambiguous",
          `We can’t tell whether record ${n} is another item or a repeated document. Check the original and use one gross total per document.`,
          `Bei Datensatz ${n} ist unklar, ob eine weitere Position oder ein doppelter Beleg vorliegt. Prüfen Sie das Original und verwenden Sie einen Bruttobetrag je Beleg.`,
        );
      previous.lines.add(line);
      if (x.basis === "line") entry.total += total;
    }
  }
  readFile(csv, false);
  if (x.credits !== undefined) {
    try {
      readFile(x.credits, true);
    } catch (error) {
      if (error instanceof RecoveryCsvError)
        throw new RecoveryCsvError(error.code, say(locale, "Credit notes", "Gutschriften") + " · " + error.message);
      throw error;
    }
  }
  const ledger = new Map<string, Entry[]>();
  for (const { order, entry } of groups.values()) {
    const entries = ledger.get(order) ?? [];
    entries.push(entry);
    ledger.set(order, entries);
  }
  return {
    ledger,
    duplicates: new Set<string>(),
    col: { kind: x.credits !== undefined || x.combined ? 0 : -1 },
    documents: groups.size,
  };
}

function readDocuments(csv: string, options: RecoveryOptions, locale: Locale) {
  if (options.xero !== undefined) return readXero(csv, options, locale);
  const rows = readCsv(csv, locale);
  const col = columns<DocumentField>(
    rows[0]!,
    DOC,
    options.documents,
    ["order", "number", "currency", "total"],
    locale,
  );
  const ledger = new Map<string, Entry[]>(),
    seen = new Set<string>(),
    duplicates = new Set<string>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!,
      n = i + 1;
    const order = reference(row[col.order]!, n, locale);
    const number = reference(row[col.number]!, n, locale);
    const kind = col.kind === -1 ? "invoice" : key(row[col.kind]!);
    const credit = [
      "credit",
      "credit note",
      "credit memo",
      "creditnote",
      "381",
      "gutschrift",
      "stornorechnung",
    ].includes(kind);
    if (!credit && !["invoice", "rechnung", "380"].includes(kind))
      fail(
        locale,
        "kind",
        `Check the document type in record ${n}. Use Invoice or Credit Note and include only issued documents.`,
        `Prüfen Sie die Belegart in Datensatz ${n}. Verwenden Sie Rechnung oder Gutschrift und nur ausgestellte Belege.`,
      );
    const entries = ledger.get(order) ?? [];
    entries.push({
      number,
      credit,
      total: cents(row[col.total]!, n, locale, credit),
      currency: currency(row[col.currency]!, n, locale),
    });
    ledger.set(order, entries);
    if (seen.has(number)) duplicates.add(number);
    seen.add(number);
  }
  return { ledger, duplicates, col, documents: rows.length - 1 };
}

/**
 * Compare order totals before refunds with issued invoice totals, then compare
 * refunds separately with credits. Use one row per document or specify the Xero format.
 * A missing column limits coverage and is listed in warnings. A processor
 * payout, payment settlement, tax treatment or invoice delivery is never inferred.
 */
export function reconcileShopifyCsv(
  ordersCsv: string,
  documentsCsv: string,
  options: RecoveryOptions = {},
): RecoveryReport {
  const locale = options.locale === "de" ? "de" : "en";
  const { sales, col } = inFile(locale, true, () => readOrders(ordersCsv, options, locale));
  const {
    ledger,
    duplicates,
    col: doc,
    documents,
  } = inFile(locale, false, () => readDocuments(documentsCsv, options, locale));
  const msg = (en: string, de: string) => say(locale, en, de);
  const checks = {
    refunds: col.refunded >= 0 && doc.kind >= 0,
    testOrders: col.test >= 0,
    status: col.status >= 0,
  };
  const warnings: string[] = [];
  const ambiguous = duplicates.size > 0;
  if (ambiguous)
    warnings.push(
      msg(
        "A document number repeats. Separate line items can look like duplicate invoices. Check the export format and use one row per issued document before you rely on these results.",
        "Eine Belegnummer kommt mehrfach vor. Einzelne Positionen können wie doppelte Rechnungen aussehen. Prüfen Sie das Exportformat und verwenden Sie eine Zeile je ausgestelltem Beleg.",
      ),
    );
  if (!checks.status)
    warnings.push(
      msg(
        "No payment status column. Check that each order in this export needed an invoice.",
        "Der Zahlungsstatus fehlt. Prüfen Sie, für welche Bestellungen eine Rechnung nötig war.",
      ),
    );
  if (!checks.testOrders)
    warnings.push(
      msg(
        "No test order column. Remove test orders before relying on the counts.",
        "Die Spalte für Testbestellungen fehlt. Entfernen Sie Testbestellungen, bevor Sie die Zahlen verwenden.",
      ),
    );
  if (options.xero && doc.kind < 0)
    warnings.push(msg(
      "Only invoices were supplied. Add the credit note export to compare refunds.",
      "Es liegen nur Rechnungen vor. Ergänzen Sie den Gutschriftenexport, um Erstattungen zu vergleichen.",
    ));
  else if (doc.kind < 0)
    warnings.push(
      msg(
        "No document type column. We treated all rows as invoices. Add a Type column to check credit notes.",
        "Die Belegart fehlt. Wir zählen jede Zeile als Rechnung. Ergänzen Sie die Spalte Belegart, um Gutschriften zu prüfen.",
      ),
    );
  if (col.refunded < 0)
    warnings.push(
      msg(
        "No refunded amounts. Include Refunded Amount to compare refunds with credit notes.",
        "Die Erstattungsbeträge fehlen. Ergänzen Sie die Spalte Erstatteter Betrag, um Erstattungen mit Gutschriften zu vergleichen.",
      ),
    );
  let linked = 0, usable = 0;
  for (const k of ledger.keys()) {
    const sale = sales.get(k);
    if (!sale) continue;
    linked++;
    if (!sale.excluded && !sale.test && !sale.unknown) usable++;
  }
  const liveLinked = checks.status ? usable : 0;
  if (!linked)
    warnings.push(
      msg(
        "No order numbers match across the files. Check the store, dates, columns and any prefix such as # before taking action.",
        "Keine Bestellnummer stimmt überein. Prüfen Sie zuerst Shop, Zeitraum, Spalten und Präfixe wie #.",
      ),
    );
  const report: RecoveryReport = {
    orders: sales.size,
    documents,
    linked,
    liveLinked,
    eligible: false,
    ...(ambiguous ? { ambiguous: true } : {}),
    matched: 0,
    review: 0,
    excluded: 0,
    counts: {},
    findings: [],
    warnings,
    checks,
    matchedOrders: [],
    locale,
    coverage: {
      cancellations: col.cancelled >= 0,
      refundAmounts: col.refunded >= 0,
      documentType: doc.kind >= 0,
    },
  };
  for (const order of new Set([...sales.keys(), ...ledger.keys()])) {
    const sale = sales.get(order),
      entries = ledger.get(order) ?? [];
    const ids = entries.map((d) => d.number);
    const initial = report.findings.length;
    const flag = (code: RecoveryCode, message: string, action: string) => {
      report.findings.push({ code, order, documents: ids, message, action });
      report.counts[code] = (report.counts[code] ?? 0) + 1;
    };
    const invoices = entries.filter((d) => !d.credit),
      credits = entries.filter((d) => d.credit);
    if (ids.some((id) => duplicates.has(id)))
      flag(
        "duplicate_document",
        msg("A document number appears more than once.", "Eine Belegnummer kommt mehrfach vor."),
        msg(
          "Check for repeated rows, shared numbers or a combined invoice before importing again.",
          "Prüfen Sie vor einem erneuten Import doppelte Zeilen, gleiche Nummern oder eine Sammelrechnung.",
        ),
      );
    if (!sale) {
      flag(
        "orphan_document",
        msg("No matching order in this export.", "Keine passende Bestellung in diesem Export."),
        msg(
          "Check the order number and date range. A credit may relate to an earlier sale.",
          "Prüfen Sie Bestellnummer und Zeitraum. Eine Gutschrift kann zu einem früheren Verkauf gehören.",
        ),
      );
    } else if (sale.test || sale.excluded) {
      if (!entries.length) {
        report.excluded++;
        continue;
      }
      if (sale.test)
        flag(
          "test_order",
          msg("A test order has a document.", "Für eine Testbestellung liegt ein Beleg vor."),
          msg(
            "Check whether the document belongs in your books.",
            "Prüfen Sie, ob der Beleg in Ihre Buchhaltung gehört.",
          ),
        );
      else
        flag(
          "excluded_order",
          msg(
            "A canceled or unpaid order has a document.",
            "Für eine stornierte oder unbezahlte Bestellung liegt ein Beleg vor.",
          ),
          msg(
            "Check the order status and any reversal before reissuing anything.",
            "Prüfen Sie Bestellstatus und Stornierung, bevor Sie einen neuen Beleg ausstellen.",
          ),
        );
    } else {
      if (sale.unknown)
        flag(
          "status_unchecked",
          msg(
            "The order status or test flag needs review.",
            "Bestellstatus oder Testkennzeichen ist unklar.",
          ),
          msg(
            "Check whether this order needed a full invoice.",
            "Prüfen Sie, ob diese Bestellung eine vollständige Rechnung benötigt.",
          ),
        );
      if (!invoices.length && !sale.unknown)
        flag(
          "missing_invoice",
          msg("No invoice found in these files.", "Keine Rechnung in diesen Dateien gefunden."),
          msg(
            "Check the dates and order number before creating or importing another invoice.",
            "Prüfen Sie Zeitraum und Bestellnummer, bevor Sie eine weitere Rechnung erstellen oder importieren.",
          ),
        );
      if (new Set(invoices.map((d) => d.number)).size > 1)
        flag(
          "multiple_invoices",
          msg("Several invoices refer to this order.", "Mehrere Rechnungen gehören zu dieser Bestellung."),
          msg(
            "Check for split deliveries, replacements or duplicates.",
            "Prüfen Sie Teillieferungen, Ersatzrechnungen und mögliche Duplikate.",
          ),
        );
      const comparable = entries.every((e) => e.currency === sale.currency);
      if (!comparable)
        flag(
          "currency",
          msg(
            "The currencies differ. We skipped the amounts.",
            "Die Währungen unterscheiden sich. Wir haben die Beträge ausgelassen.",
          ),
          msg(
            "Use the same currency for both exports.",
            "Verwenden Sie dieselbe Währung für beide Exporte.",
          ),
        );
      const figures = (a: bigint, b: bigint, invoice: boolean) => {
        const money = (v: bigint) => sale.currency + " " + amountText(v, locale);
        const delta = a > b ? a - b : b - a;
        return msg(
          `${invoice ? "Order" : "Refund"} ${money(a)} · ${invoice ? "invoice" : "credits"} ${money(b)} · difference ${money(delta)}.`,
          `${invoice ? "Bestellung" : "Erstattung"} ${money(a)} · ${invoice ? "Rechnung" : "Gutschriften"} ${money(b)} · Differenz ${money(delta)}.`,
        );
      };
      if (comparable && invoices.length === 1 && invoices[0]!.total !== sale.total)
        flag(
          "amount",
          figures(sale.total, invoices[0]!.total, true),
          msg(
            "Compare the original amounts including tax, discounts and shipping before any refunds.",
            "Vergleichen Sie die ursprünglichen Beträge mit Steuern, Rabatten und Versand vor Erstattungen.",
          ),
        );
      if (
        (sale.refundExpected && !sale.refunded) ||
        (sale.refunded && doc.kind < 0) ||
        (sale.refunded === undefined && (col.refunded >= 0 || credits.length))
      ) {
        flag(
          "credit_unchecked",
          msg(
            "We could not verify the refund and credit amounts.",
            "Wir konnten Erstattung und Gutschriften nicht vergleichen.",
          ),
          msg(
            "Check the refunded amount and document type in the exports.",
            "Prüfen Sie Erstattungsbetrag und Belegart in den Exporten.",
          ),
        );
      } else if (sale.refunded && !credits.length) {
        flag(
          "missing_credit",
          msg(
            "The order shows a refund. No credit note was found in this export.",
            "Die Bestellung zeigt eine Erstattung. Im Export fehlt eine passende Gutschrift.",
          ),
          msg(
            "Check the refund status and credit date. Include the next period if needed.",
            "Prüfen Sie Erstattungsstatus und Belegdatum. Berücksichtigen Sie bei Bedarf auch den Folgezeitraum.",
          ),
        );
      } else if (credits.length && sale.refunded === 0n) {
        flag(
          "unexpected_credit",
          msg(
            "A credit note appears without a recorded refund.",
            "Eine Gutschrift liegt ohne erfasste Erstattung vor.",
          ),
          msg(
            "Check store credit, replacements and pending refunds.",
            "Prüfen Sie Shop-Guthaben, Ersatzlieferungen und ausstehende Erstattungen.",
          ),
        );
      } else if (
        credits.length &&
        sale.refunded &&
        comparable &&
        !credits.some((c) => duplicates.has(c.number))
      ) {
        const sum = credits.reduce((a, c) => a + c.total, 0n);
        if (sum !== sale.refunded)
          flag(
            "credit_amount",
            figures(sale.refunded, sum, false),
            msg(
              "Check partial refunds and credits outside this period.",
              "Prüfen Sie Teilerstattungen und Gutschriften außerhalb dieses Zeitraums.",
            ),
          );
      }
    }
    if (report.findings.length > initial) report.review++;
    else {
      report.matched++;
      report.matchedOrders.push(order);
    }
  }
  report.eligible =
    !ambiguous &&
    usable > 0 &&
    report.findings.some((f) => f.code !== "credit_unchecked" && f.code !== "status_unchecked");
  return report;
}

/** Distinct order references, not the number of warnings. A disappeared or
 * excluded order cannot count as resolved, nor can a narrower recheck. */
export function compareRecoveryReports(before: RecoveryReport, after: RecoveryReport) {
  const prior = new Set(before.findings.map((x) => x.order));
  const current = new Set(after.findings.map((x) => x.order));
  const matched = new Set(after.matchedOrders);
  const narrower =
    after.ambiguous === true ||
    (Object.keys(before.checks) as (keyof RecoveryReport["checks"])[]).some(
      (k) => before.checks[k] && !after.checks[k],
    ) ||
    (Object.keys(before.coverage) as (keyof RecoveryReport["coverage"])[]).some(
      (k) => before.coverage[k] && !after.coverage[k],
    );
  let resolved = 0,
    remaining = 0;
  for (const order of prior) {
    if (current.has(order)) remaining++;
    else if (!narrower && matched.has(order)) resolved++;
  }
  return {
    resolved,
    remaining,
    added: current.size - remaining,
    unverified: prior.size - resolved - remaining,
  };
}

function cell(text: string): string {
  const single = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ");
  // Double quoting alone cannot stop a spreadsheet from executing formulas.
  const protect = /^[\s\p{Cf}]*[=+@-]/u.test(single.normalize("NFKC"));
  return '"' + (protect ? "'" : "") + single.replace(/"/g, '""') + '"';
}

/** Download as UTF-8 text/csv. One row per finding with scope notes and
 * counts so a clean or incomplete export is never a silent empty file. */
export function recoveryCsv(report: RecoveryReport): string {
  const de = report.locale === "de";
  const rows = [
    de
      ? ["Bestellung", "Belege", "Code", "Ergebnis", "Nächster Schritt"]
      : ["Order", "Documents", "Code", "Finding", "Next step"],
    [
      "",
      "",
      "summary",
      de
        ? `${report.orders} Bestellungen · ${report.documents} Belege · ${report.matched} passend · ${report.review} zu prüfen · ${report.excluded} ausgenommen`
        : `${report.orders} orders · ${report.documents} documents · ${report.matched} matched · ${report.review} to review · ${report.excluded} excluded`,
      de
        ? "Nur die gewählten Exporte wurden verglichen. Prüfen Sie vor einem erneuten Import die Originalbelege."
        : "Only the selected exports were compared. Check the originals before importing again.",
    ],
    ...report.warnings.map((message) => ["", "", "scope", message, ""]),
    ...report.findings.map((f) => [f.order, f.documents.join(" | "), f.code, f.message, f.action]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
