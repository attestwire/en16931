/**
 * The command line: `npx @attestwire/en16931 invoice.xml`.
 *
 * The one file in this package that touches the platform. The library itself
 * uses nothing beyond the JavaScript standard library and runs in a browser;
 * this module reads files and writes to a terminal, so it is reachable only
 * through the `bin` entry (src/bin.ts) and is deliberately NOT exported from
 * index.ts. Importing the package never loads it.
 *
 * It is the GitHub Action's local mode without the runner: the same syntax
 * probe (root element by namespace, never by extension or substring), the same
 * rule that a file it could not read is a FATAL finding rather than a skip, and
 * the same exit semantics. A validator that exits 0 on an unreadable file
 * reports green for a document nobody looked at.
 *
 * `main` takes its argv and its output streams as arguments and returns the
 * exit code, so the test drives it without spawning a process.
 */

import { FINDING_LANGUAGES, localizeFinding } from "./localize.js";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import { compareSourceFactsWithLimits, type SourceFacts } from "./source-facts.js";
import { summarizeDraft } from "./corrections.js";
import { deliveryReadiness } from "./outcome.js";
import { notXml, validate } from "./validate.js";
import type { Profile, TeachingError } from "./types.js";

/** The version is injected by bin.ts from package.json, so it is stated once. */
export interface CliIo {
  interactive?: boolean;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  color: boolean;
  version: string;
}

const PROFILES: readonly Profile[] = [
  "en16931",
  "xrechnung-ubl",
  "xrechnung-cii",
  "facturx-en16931",
  "peppol-bis-3",
];

/** Exit codes. 1 is "the invoices fail", 2 is "the command was used wrongly". */
export const EXIT = { ok: 0, findings: 1, usage: 2 } as const;

const HELP = `Check an electronic invoice for errors before you send it.
See which rules failed, correct the source and check the new export.

With Node.js 18 or later, replace invoice.xml with your file name.
  npx @attestwire/en16931 invoice.xml

The check is free and runs on your computer. npm may download the checker.
A pass cannot confirm the buyer’s identity or guarantee acceptance.

Supported formats include XRechnung, Peppol BIS 3.0 and Factur-X / ZUGFeRD.

Usage:
  npx @attestwire/en16931 <file|directory>... [options]

Reads UBL 2.1 and UN/CEFACT CII XML, and the CII payload inside a Factur-X /
ZUGFeRD PDF, whose attachment and XMP metadata it checks too (the AW-PDF-*
findings; not a PDF/A verdict). A directory is searched recursively for .xml
and .pdf files. File checks need no account or API key.

Options:
  --facts <file.json>  Compare one UTF-8 XML draft with verified facts in --review
                       Use orderTotal for the total including VAT and amountDue
                       for the balance after prepayments and rounding.
  --review             Group issues for review. May show amounts and line numbers.
                       Check the order and payments separately. Add --json for agents.
  --short              One line per finding: rule, business term, the problem
  -q, --quiet          Print only failing documents and the summary
  --json               Print the results as JSON instead of text
  --fail-on <level>    error (default), or warning to fail on warnings too
  --profile <name>     Judge every document against this profile instead of
                       the one it declares: ${PROFILES.join(", ")}
  --lang CODE          Read rule guidance in 24 EU languages. Some technical details stay in English.
                       German XML: en16931 --lang de invoice.xml
                       French PDF: en16931 --lang fr facture.pdf
                       Text follows your system language. JSON stays in English unless you set --lang.
  --mode strict|kosit  Show both XRechnung estimates. The selected mode sets the exit status.
  --large              Accept documents past the default size limits
                       (about 3,000 invoice lines or 8 MB of XML)
  -v, --version        Print the version

Local production tools:
  readiness [--adapter trusted.mjs]       Exercise eight synthetic checks
  regression bad.xml fixed.xml new.test.mjs
  impact trusted-old-package-dir files...
  migrate pdf-lib|e-invoice-eu|other source.js invoice.xml valid|invalid

Optional upgrade checks:
  --check-updates [version]   Fetch public advisories only. No file is sent.
  --check-records <invoice.xml> <records.json>   Check prices and bank details locally.
  --compare <old-package-dir> <file>...   Compare trusted local versions offline.
  -h, --help           Print this help

Exit status: 0 when every document passes, 1 when any fails, 2 on a usage error.
Rule reference: https://attestwire.com/rules/`;

export interface CliOptions {
  lang?: string;
  mode?: "strict" | "kosit";
  paths: string[];
  profile: Profile | null;
  failOn: "error" | "warning";
  facts?: string;
  review?: boolean;
  json: boolean;
  quiet: boolean;
  short: boolean;
  large: boolean;
  help: boolean;
  version: boolean;
}

export class UsageError extends Error {}

/**
 * Names people type for a profile, mapped to the profile. A bare "xrechnung"
 * is deliberately absent: it is ambiguous between UBL and CII, and the error
 * for it names both.
 */
const PROFILE_ALIASES: Record<string, Profile> = {
  peppol: "peppol-bis-3",
  "peppol-bis": "peppol-bis-3",
  "peppol-bis-3.0": "peppol-bis-3",
  facturx: "facturx-en16931",
  "factur-x": "facturx-en16931",
  zugferd: "facturx-en16931",
  "en-16931": "en16931",
};

const BOOLEAN_FLAGS: Record<string, keyof CliOptions> = {
  "-h": "help",
  "--help": "help",
  "-v": "version",
  "--version": "version",
  "--json": "json",
  "--review": "review",
  "-q": "quiet",
  "--quiet": "quiet",
  "--short": "short",
  "--large": "large",
};
const VALUE_FLAGS = ["--lang", "--facts", "--profile", "--fail-on", "--mode"];
const ALL_FLAGS = [...Object.keys(BOOLEAN_FLAGS), ...VALUE_FLAGS];

/** Levenshtein distance, for "did you mean". Inputs here are a few characters. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/** " Did you mean X?" when one candidate is close, or nothing. */
function suggest(input: string, candidates: readonly string[]): string {
  const scored = candidates
    .map((c) => ({ c, d: c.startsWith(input) || input.startsWith(c) ? 1 : distance(input, c) }))
    .sort((x, y) => x.d - y.d);
  const best = scored[0];
  return best && best.d <= Math.max(2, Math.floor(input.length / 3)) ? ` Did you mean ${best.c}?` : "";
}

function parseProfile(raw: string): Profile {
  const value = raw.trim().toLowerCase();
  if ((PROFILES as readonly string[]).includes(value)) return value as Profile;
  const alias = PROFILE_ALIASES[value];
  if (alias) return alias;
  if (value === "xrechnung") {
    throw new UsageError(
      '--profile: XRechnung comes in two syntaxes. Use "xrechnung-ubl" for a UBL Invoice or ' +
        '"xrechnung-cii" for a CrossIndustryInvoice (or leave --profile out: the document says which).',
    );
  }
  throw new UsageError(
    `--profile: "${raw}" is not a profile.${suggest(value, PROFILES)} Use one of ${PROFILES.join(", ")}.`,
  );
}

/** Parse argv (without node and the script path). Throws UsageError. */
export function parseArgs(argv: readonly string[]): CliOptions {
  const opts: CliOptions = {
    paths: [],
    profile: null,
    failOn: "error",
    json: false,
    quiet: false,
    short: false,
    large: false,
    help: false,
    version: false,
  };

  // "validate" is accepted as a leading verb so that both
  // `npx @attestwire/en16931 validate x.xml` and `... x.xml` work. It is the
  // only verb, and only in first position: a FILE called "validate" elsewhere
  // in the list is still a file.
  const args = argv[0] === "validate" ? argv.slice(1) : [...argv];

  const valueOf = (i: number, flag: string, inline: string | undefined): [string, number] => {
    if (inline !== undefined) return [inline, i];
    const next = args[i + 1];
    if (next === undefined || next.startsWith("-")) {
      throw new UsageError(`${flag} needs a value.`);
    }
    return [next, i + 1];
  };

  let onlyPaths = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (onlyPaths || !arg.startsWith("-") || arg === "-") {
      opts.paths.push(arg);
      continue;
    }
    if (arg === "--") {
      onlyPaths = true;
      continue;
    }
    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);

    const boolKey = BOOLEAN_FLAGS[flag];
    if (boolKey) {
      // --json=false must mean false, not "present, so true".
      const v = inline?.toLowerCase();
      if (v !== undefined && !["true", "false", "1", "0", "yes", "no"].includes(v)) {
        throw new UsageError(`${flag} takes no value (or true/false), not "${inline}".`);
      }
      (opts[boolKey] as boolean) = v === undefined || v === "true" || v === "1" || v === "yes";
      continue;
    }
    switch (flag) {
      case "--facts": {
        const [path, j] = valueOf(i, flag, inline);
        if (!path || opts.facts) throw new UsageError("Supply one JSON file with --facts.");
        opts.facts = path;
        i = j;
        break;
      }
      case "--lang": {
        const [value, j] = valueOf(i, flag, inline);
        const code = value.toLowerCase();
        if (opts.lang || !FINDING_LANGUAGES.some(lang => lang === code))
          throw new UsageError("Use --lang once with one of " + FINDING_LANGUAGES.join(", ") + ".");
        opts.lang = code;
        i = j;
        break;
      }
      case "--mode": {
        const [mode, j] = valueOf(i, flag, inline);
        if (opts.mode || (mode !== "strict" && mode !== "kosit")) {
          throw new UsageError("Use --mode once with strict or kosit.");
        }
        opts.mode = mode;
        i = j;
        break;
      }
      case "--profile": {
        const [value, j] = valueOf(i, flag, inline);
        i = j;
        opts.profile = parseProfile(value);
        break;
      }
      case "--fail-on": {
        const [raw, j] = valueOf(i, flag, inline);
        i = j;
        // "fatal" is the engine's word for an error; the plurals are what
        // people type.
        const value = raw.trim().toLowerCase();
        if (["error", "errors", "fatal"].includes(value)) opts.failOn = "error";
        else if (["warning", "warnings", "warn"].includes(value)) opts.failOn = "warning";
        else throw new UsageError(`--fail-on: "${raw}" is not valid. Use error or warning.`);
        break;
      }
      default: {
        const hint = flag === "-j" ? " Did you mean --json?" : suggest(flag, ALL_FLAGS);
        throw new UsageError(`Unknown option ${flag}.${hint} Run with --help for the list.`);
      }
    }
  }
  if (opts.facts && (!opts.review || opts.paths.length!==1 || !/\.xml$/i.test(opts.paths[0]!))) {
    throw new UsageError("Use --review --facts records.json with one XML file. Check each invoice separately against its own confirmed details.");
  }
  if (opts.review && (opts.short || opts.quiet || opts.mode==="kosit")) {
    throw new UsageError("--review needs strict checks and visible warnings. Remove --short, --quiet and --mode kosit.");
  }
  if (opts.paths.includes("-")) {
    throw new UsageError("Reading from stdin is not supported; pass a file path.");
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Reading one file

interface FileResult {
  review?: ReturnType<typeof summarizeDraft>;
  readiness?: ReturnType<typeof deliveryReadiness>;
  verdicts?: ReturnType<typeof validate>["verdicts"];
  file: string;
  syntax: "ubl" | "cii" | null;
  profile: Profile | null;
  /** The attachment name, when the XML came out of a Factur-X PDF. */
  container: string | null;
  /** Elements the reader did not map, and which no rule therefore saw. */
  unmapped: { path: string; reason: string }[];
  findings: Finding[];
}

/**
 * A rule finding, or a finding for a file no rule could run on. The second kind
 * has no docsUrl: there is no rule page for "this is not an invoice".
 */
type Finding = Omit<TeachingError, "rule" | "field" | "docsUrl"> & {
  rule: string;
  field: string | string[];
  docsUrl?: string;
};

function unreadable(file: string, rule: string, message: string, fix: string): FileResult {
  return {
    file,
    syntax: null,
    profile: null,
    container: null,
    unmapped: [],
    findings: [{ rule, field: "document", severity: "fatal", message, fix }],
  };
}

/** Limits for --large: well past any real invoice, still bounded. */
const LARGE_XML = { maxCharacters: 512_000_000, maxElements: 20_000_000 };
const LARGE_PDF = { maxStreamBytes: 512 * 1024 * 1024, maxTotalInflatedBytes: 1024 * 1024 * 1024, maxAttachmentBytes: 512 * 1024 * 1024 };

async function validateFile(file: string, profile: Profile | null = null, large = false, mode?: CliOptions["mode"], review = false, facts?: SourceFacts): Promise<FileResult> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(file);
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return unreadable(
      file,
      "AW-IO",
      e?.code === "ENOENT"
        ? `${file} does not exist.`
        : e?.code === "EISDIR"
          ? `${file} is a directory.`
          : `${file} could not be read: ${e?.message ?? String(err)}`,
      "Check the path and that you have permission to read it.",
    );
  }

  // Only a file has a name, so only here can a name contradict the contents.
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  if (!isPdf && /\.pdf$/i.test(file)) {
    const kind = notXml(bytes);
    return unreadable(
      file,
      "AW-PDF",
      `${file} is named .pdf but is ${kind ? kind.what : "not a PDF"}.`,
      kind?.fix ?? "Check the file was downloaded completely.",
    );
  }

  let evidence: ReturnType<typeof compareSourceFactsWithLimits> | undefined;
  if (facts) {
    const xml=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    if (isPdf || xml.includes("\0") || /^<\?xml[^?]*encoding\s*=\s*["'](?!utf-8["'])/i.test(xml)) {
      throw new UsageError("Use UTF-8 XML for source comparisons.");
    }
    evidence = compareSourceFactsWithLimits(xml, facts, large ? LARGE_XML : undefined);
  }
  const result = validate(bytes, {
    ...(mode ? { mode } : {}),
    ...(profile ? { profile } : {}),
    ...(large ? { limits: LARGE_XML, pdfLimits: LARGE_PDF } : {}),
  });
  // The library's advice is written for code; on the command line the limits
  // and the profile are flags.
  const findings: Finding[] = [...result.errors, ...result.warnings, ...result.information].map((f) => {
    if (f.rule === "AW-SIZE") return { ...f, fix: "Run again with --large if a document this size is expected." };
    if (f.rule === "AW-PROFILE-SYNTAX" && profile && result.syntax) {
      const other = result.syntax === "ubl" ? "CII" : "UBL";
      const own = result.syntax.toUpperCase();
      return {
        ...f,
        message: `--profile ${profile} is a ${other} profile, but this document is ${own}.`,
        fix: `Leave --profile out to use the profile the document declares, or pick a ${own} profile.`,
      };
    }
    return f;
  });
  return {
    file,
    ...(review ? {review:summarizeDraft(result,{includeAmounts:true},evidence)} : {}),
    ...(result.verdicts ? { verdicts: result.verdicts, readiness: deliveryReadiness(result) } : {}),
    syntax: result.syntax,
    profile: result.profile,
    container: result.container,
    unmapped: result.unmapped.map((u) => ({ path: u.path, reason: u.reason })),
    findings,
  };
}

/**
 * Expand the arguments into a sorted list of files.
 *
 * A directory is walked for .xml and .pdf, following symbolic links (a
 * directory already visited is not walked twice); a file named explicitly is
 * taken whatever its extension, because naming it is the instruction. Nothing
 * the walk meets may vanish from the report: a path that does not exist, a
 * broken link and a directory that cannot be read all come back in
 * `unreadable`, and each becomes a fatal AW-IO finding.
 */
export async function expand(
  paths: readonly string[],
): Promise<{ files: string[]; unreadable: { path: string; message: string }[] }> {
  const files: string[] = [];
  const bad: { path: string; message: string }[] = [];
  const seen = new Set<string>();
  const message = (err: unknown) => (err as Error)?.message ?? String(err);

  const walk = async (dir: string): Promise<void> => {
    let entries;
    try {
      const real = await realpath(dir);
      if (seen.has(real)) return;
      seen.add(real);
      // Sorted, because readdir order is filesystem-dependent and decides
      // which of two links to one directory is the path reported.
      entries = (await readdir(dir, { withFileTypes: true })).sort((x, y) => (x.name < y.name ? -1 : 1));
    } catch (err) {
      bad.push({ path: dir, message: message(err) });
      return;
    }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const full = join(dir, e.name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      if (e.isSymbolicLink()) {
        try {
          const target = await stat(full);
          isDir = target.isDirectory();
          isFile = target.isFile();
        } catch (err) {
          if (/\.(xml|pdf)$/i.test(e.name)) bad.push({ path: full, message: `broken link: ${message(err)}` });
          continue;
        }
      }
      if (isDir) await walk(full);
      else if (isFile && /\.(xml|pdf)$/i.test(e.name)) files.push(full);
    }
  };

  for (const p of paths) {
    let isDir = false;
    try {
      isDir = (await stat(p)).isDirectory();
    } catch {
      /* not a directory we can see: validateFile reports it as AW-IO */
    }
    if (isDir) await walk(p);
    else files.push(p);
  }
  return { files: [...new Set(files)].sort(), unreadable: bad };
}

// ---------------------------------------------------------------------------
// Output

interface Counts {
  files: number;
  failed: number;
  errors: number;
  warnings: number;
  information: number;
}

type FailOn = "error" | "warning";

const countOf = (r: FileResult, severity: string) => r.findings.filter((f) => f.severity === severity).length;

/** Does this document fail? Warnings count when --fail-on warning asked them to. */
function failsFile(r: FileResult, failOn: FailOn): boolean {
  return r.review?.decision==="hold" || countOf(r, "fatal") > 0 || (failOn === "warning" && countOf(r, "warning") > 0);
}

function tally(results: readonly FileResult[], failOn: FailOn): Counts {
  return {
    files: results.length,
    failed: results.filter((r) => failsFile(r, failOn)).length,
    errors: results.reduce((n, r) => n + countOf(r, "fatal"), 0),
    warnings: results.reduce((n, r) => n + countOf(r, "warning"), 0),
    information: results.reduce((n, r) => n + countOf(r, "information"), 0),
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function painter(color: boolean) {
  const wrap = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { red: wrap("31"), yellow: wrap("33"), green: wrap("32"), dim: wrap("2"), bold: wrap("1") };
}

/** The first sentence of a message, for --short. */
function firstSentence(message: string): string {
  const m = /^(.+?[.!?])(\s|$)/.exec(message);
  const sentence = (m ? m[1]! : message).trim();
  return sentence.length > 160 ? `${sentence.slice(0, 157)}...` : sentence;
}

/**
 * "line 14  /ubl:Invoice/cbc:ID" when the element is in the file. When it is
 * not, the path says where it belongs and the line says where to look.
 */
function locationText(f: Finding): string | undefined {
  const at = f.location;
  if (!at) return f.xpath;
  const inside = at.attachment ? ` of ${at.attachment}` : "";
  if (at.exact) return `line ${at.line}${inside}  ${f.xpath ?? at.path}`;
  const near = `nearest element in the file: <${at.path.split("/").pop()!.replace(/\[\d+\]$/, "")}>, line ${at.line}${inside}`;
  return f.xpath ? `${f.xpath}  (${near})` : `(${near})`;
}

function formatText(
  results: readonly FileResult[],
  opts: { quiet: boolean; short: boolean; color: boolean; failOn: FailOn },
): string {
  const c = painter(opts.color);
  const lines: string[] = [];
  const mark = { fatal: c.red("✗ error"), warning: c.yellow("! warning"), information: c.dim("i info") };
  const shortMark = { fatal: c.red("✗"), warning: c.yellow("!"), information: c.dim("i") };
  // In --quiet, show exactly the findings that decide the exit status.
  const decisive = (severity: string) =>
    severity === "fatal" || (opts.failOn === "warning" && severity === "warning");

  for (const r of results) {
    const failed = failsFile(r, opts.failOn);
    if (opts.quiet && !failed) continue;

    const what = [r.syntax?.toUpperCase(), r.profile, r.container && `from ${r.container}`]
      .filter(Boolean)
      .join(" · ");
    const verdict = failed ? c.red("FAIL") : c.green("PASS");
    lines.push(`${verdict} ${c.bold(r.file)}${what ? c.dim(`  ${what}`) : ""}`);

    if (r.verdicts && !opts.quiet) {
      const { mode, strictValid, kositAccepted, explanation } = r.verdicts;
      const estimate = kositAccepted === null ? "unavailable" : kositAccepted ? "pass" : "fail";
      lines.push(`  Mode ${mode} · Strict ${strictValid ? "pass" : "fail"} · KoSIT estimate ${estimate}`);
      if (!opts.short) lines.push("  " + explanation);
    }
    for (const f of r.findings) {
      if (opts.quiet && !decisive(f.severity)) continue;
      const fields = Array.isArray(f.field) ? f.field.join(", ") : f.field;
      if (opts.short) {
        const m = shortMark[f.severity as keyof typeof shortMark] ?? f.severity;
        lines.push(`  ${m} ${c.bold(f.rule)} ${c.dim(fields)}  ${firstSentence(f.message)}`);
        continue;
      }
      lines.push(`  ${mark[f.severity as keyof typeof mark] ?? f.severity} ${c.bold(f.rule)}${fields ? " " + c.dim(`(${fields})`) : ""}`);
      lines.push(`    ${f.message}`);
      if (f.fix) lines.push(`    ${c.dim("fix:")} ${f.fix}`);
      if (f.original?.message) lines.push("    EN: " + f.original.message + " " + f.original.fix);
      const where = locationText(f);
      if (where) lines.push(`    ${c.dim("at:")}  ${where}`);
      if (f.docsUrl) lines.push(`    ${c.dim(f.docsUrl)}`);
    }
    if (r.unmapped.length > 0 && !opts.quiet && !opts.short) {
      lines.push(
        c.dim(
          `  note: ${plural(r.unmapped.length, "element")} in this file ${r.unmapped.length === 1 ? "is" : "are"} outside ` +
            "what this validator reads, so no rule checked them. Usually extensions or extra notes; --json lists them.",
        ),
      );
    }
  }

  const n = tally(results, opts.failOn);
  if (lines.length > 0) lines.push("");
  lines.push(
    `${plural(n.files, "document")}: ${n.files - n.failed} passed, ${n.failed} failed ` +
      `(${plural(n.errors, "error")}, ${plural(n.warnings, "warning")}` +
      `${opts.failOn === "warning" ? "; --fail-on warning" : ""}).`,
  );
  if (n.failed > 0 && !opts.short && !opts.quiet && n.errors + n.warnings > 6) {
    lines.push(c.dim("Tip: --short prints one line per finding."));
  }
  return lines.join("\n");
}

function formatJson(results: readonly FileResult[], version: string, failOn: FailOn): string {
  return JSON.stringify(
    {
      engine: `@attestwire/en16931@${version}`,
      failOn,
      summary: tally(results, failOn),
      results: results.map((r) => ({ ...r, passed: !failsFile(r, failOn) })),
    },
    null,
    2,
  );
}

// ---------------------------------------------------------------------------

function formatReview(results: readonly FileResult[], opts: CliOptions): string {
  const rows = results.map(r => ({
    file:r.file, profile:r.profile, failed:failsFile(r,opts.failOn),
    ...(r.review ?? { decision:"hold", formatValid:false, nextAction:r.findings[0]?.fix ?? "Check the file path.", items:[] }),
  }));
  if (opts.json) return JSON.stringify(rows);
  const lines=["Check the order, buyer instructions and payments separately. Confirm the inputs before changing amounts."];
  for (const row of rows) {
    const status=row.decision==="hold" ? "HOLD" : row.failed ? "FAILED WARNING POLICY" : "REVIEW";
    lines.push(`${status} ${JSON.stringify(row.file)}  ${row.profile ?? "unreadable"}`);
    if (!("warningCount" in row)) { lines.push(row.nextAction); continue; }
    if (row.evidence) {
      for (const [field, status] of Object.entries(row.evidence)) {
        const label = field === "orderTotal" ? "Order total including VAT"
          : field === "amountDue" ? "Balance due after prepayments and rounding"
          : field;
        lines.push("  " + label + " " + status);
      }
      if (row.evidence.orderTotal && row.evidence.orderTotal !== "match")
        lines.push("  Check the currency and total including VAT against the order.");
      if (row.evidence.amountDue && row.evidence.amountDue !== "match")
        lines.push("  Check the currency, prepayments and rounding against your records.");
      if (row.evidence.orderTotal || row.evidence.amountDue)
        lines.push("  A match does not confirm payment.");
    }
    if (!row.items.length && !row.unmappedCount && row.formatValid) lines.push("  No format issues found.");
    if (row.evidence?.buyerEndpoint === "mismatch" || row.evidence?.buyerEndpoint === "missing") {
      lines.push("  Do not send yet. Confirm the identifier type and electronic address with the buyer. Correct the billing record and check the new export.");
    } else if (row.evidence?.buyerEndpoint === "match") {
      lines.push("  The address matches your record. This does not confirm who controls it. Review any other findings before sending.");
    }
    if (row.decision==="hold") lines.push("  "+row.nextAction);
    let totals="";
    for (const item of row.items) {
      const c=item.correction;
      const at=item.line ? " L"+item.line : "";
      let note=item.fix;
      if (c?.recheckAfter?.length) note="Recheck "+c.recheckAfter.join(", ")+" first.";
      else if (c) {
        note=`${c.actual} ${c.currency}, calculated ${c.expected}. `+note;
        if (c.groupTaxableIfConfirmed) note+=" If confirmed, group net "+c.groupTaxableIfConfirmed+".";
        if (c.groupVatIfConfirmed) note+=" If confirmed, group VAT "+c.groupVatIfConfirmed+".";
        const t=c.totalsIfConfirmed;
        if (t) totals=`  If confirmed (${c.currency})${t.excludingVat ? " net "+t.excludingVat : ""} VAT ${t.vat}, gross ${t.includingVat}, due ${t.due}. Recheck the export.`;
      }
      lines.push(`  ${item.severity}${at} ${item.rules.join("+")} ${item.field}  ${note}`);
    }
    if (totals) lines.push(totals);
    if (row.unmappedCount) lines.push(`  ${row.unmappedCount} unmapped fields. Check the full report.`);
    if (row.truncated) lines.push(opts.facts
      ? "  For all format findings, remove --review and --facts with its JSON path. That run skips the records check."
      : "  For all format findings, run again without --review.");
  }
  return lines.join("\n");
}

export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  let opts: CliOptions;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.stderr(`${err.message}\n`);
    return EXIT.usage;
  }

  if (opts.help) {
    io.stdout(`${HELP}\n`);
    return EXIT.ok;
  }
  if (opts.version) {
    io.stdout(`${io.version}\n`);
    return EXIT.ok;
  }
  if (opts.paths.length === 0) {
    io.stderr(`No files given.\n\n${HELP}\n`);
    return EXIT.usage;
  }

  const { files, unreadable: badPaths } = await expand(opts.paths);
  if (files.length === 0 && badPaths.length === 0) {
    // Same rule as the Action: zero documents is not a pass.
    io.stderr(`No .xml or .pdf files found in ${opts.paths.join(", ")}. Nothing was validated.\n`);
    return EXIT.usage;
  }

  const results: FileResult[] = badPaths.map((b) =>
    unreadable(
      b.path,
      "AW-IO",
      `${b.path} could not be read: ${b.message}`,
      "Check the path and that you have permission to read it.",
    ),
  );
  if (opts.facts) {
    try {
      if (files.length!==1 || badPaths.length || !(await stat(opts.paths[0]!)).isFile()) throw new UsageError("Choose exactly one readable XML file.");
      const raw=await readFile(opts.facts);
      if (raw.length>65536) throw new UsageError("Use a source record of 64 KiB or less.");
      const text=new TextDecoder("utf-8",{fatal:true}).decode(raw);
      const facts=JSON.parse(text);
      // JSON.parse accepts duplicate keys. Check each object separately so
      // orderTotal and amountDue can both have an amount and a currency.
      const scopes: Set<string>[] = [];
      for (const token of text.matchAll(/[{}]|"(?:[^"\\]|\\.)*"(\s*:)?/g)) {
        if (token[0] === "{") { scopes.push(new Set()); continue; }
        if (token[0] === "}") { scopes.pop(); continue; }
        if (!token[1]) continue;
        const seen = scopes.at(-1)!;
        const key=JSON.parse(token[0].slice(0,-token[1].length));
        if (seen.has(key)) throw new UsageError("Use each source field only once.");
        seen.add(key);
      }
      if (!facts || typeof facts!=="object" || Array.isArray(facts)) throw new TypeError();
      results.push(await validateFile(files[0]!, opts.profile, opts.large, opts.mode, true, facts));
    } catch (e) {
      io.stderr((e instanceof UsageError ? e.message : "Check the UTF-8 XML and the verified fields in your JSON file. No comparison was completed.")+"\n");
      return EXIT.usage;
    }
  } else {
    for (const file of files) results.push(await validateFile(file, opts.profile, opts.large, opts.mode, opts.review));
  }
  const system = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
  const language = opts.lang ?? (opts.json ? "en" : system.split(/[_.@-]/)[0]?.toLowerCase());
  if (language && language !== "en" && FINDING_LANGUAGES.some(code => code === language)) {
    for (const result of results) {
      result.findings = result.findings.map(f => localizeFinding(f, language));
      for (const item of result.review?.items ?? []) {
        if (item.rules.length !== 1 || item.correction?.recheckAfter?.length) continue;
        const detail = result.findings.find(f => f.rule === item.rules[0]);
        if (detail?.translated) item.fix = detail.message + " " + detail.fix;
      }
    }
  }
  results.sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : 0));

  io.stdout(
    `${
      opts.review ? formatReview(results, opts) : opts.json
        ? formatJson(results, io.version, opts.failOn)
        : formatText(results, { quiet: opts.quiet, short: opts.short, color: io.color, failOn: opts.failOn })
    }\n`,
  );
  if (io.interactive && !opts.review && !opts.json && !opts.short && !opts.quiet &&
      results.some(r => r.syntax && countOf(r, "fatal") > 0)) {
    io.stderr("Correct the fields above in your invoicing software. Export again and rerun this check for free.\n" +
      "Still blocked? See what a €99 human review covers at https://attestwire.com/fix (one payment plus applicable tax).\n" +
      "After your buyer replies, you can help improve the guidance by sharing what you changed and whether your buyer accepted it at https://attestwire.com/invoice-feedback#npm. No invoice or key needed.\n");
  }
  return tally(results, opts.failOn).failed > 0 ? EXIT.findings : EXIT.ok;
}
