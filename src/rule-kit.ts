import { MAX_MONETARY_AMOUNT, toCents, VAT_RATE_DECIMALS, computeTotals, round2, roundTo } from "./totals.js";
import type {
  DocumentAllowanceCharge,
  InvoiceInput,
  InvoiceLine,
  InvoiceTotals,
  Party,
  TeachingError,
  VatCategory,
} from "./types.js";

/**
 * Shared vocabulary for the rule families.
 *
 * `rules.ts` grew a private copy of all of this while it was the only rule
 * file. Wave A splits the rule set into families (`rules-codelists.ts`,
 * `rules-decimals.ts`, `rules-vat.ts`, `rules-core.ts`, `rules-de.ts`), which
 * need the same helpers, the same `DOCS` base and — importantly — the same
 * *tone*: every finding names the rule, says what the regulation requires,
 * says why, and hands back a fix that works on this build's model.
 *
 * Nothing here is exported from the package's public entry point.
 */

export type RuleResult = TeachingError | TeachingError[] | null;

/**
 * A rule. The second argument is the per-run cache described under
 * {@link RuleContext} — always supplied by `runInputRules`, always optional, so
 * that calling a rule on its own (a test, or a caller walking the exported
 * `inputRules` array) still works and still gets the identical answer.
 */
export type RuleFn = (inv: InvoiceInput, ctx?: RuleContext) => RuleResult;

/** Base for the per-rule documentation pages. One page per rule id. */
export const DOCS = "https://attestwire.com/rules";

/**
 * Where a *library limitation* (as opposed to a regulation rule) is
 * documented. Findings carrying an `ATW-` rule id are ours, not the
 * regulator's.
 */
export const LIMITS_DOCS = "https://github.com/attestwire/en16931#not-implemented-yet";

const XRECHNUNG_PROFILES = new Set(["xrechnung-ubl", "xrechnung-cii"]);
export const isXRechnung = (inv: InvoiceInput): boolean =>
  XRECHNUNG_PROFILES.has(inv.profile);
// KoSIT XRechnung Schematron v2.6.0, common.sch. Match the entire BT-24.
const XR = "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";
/** Do not apply the 3.0 Peppol overlay to historical XRechnung 1.x or 2.x files. */
export const isXr3Document = (inv: InvoiceInput, ctx?: RuleContext): boolean => {
  const id = ctx?.document?.customizationId;
  return isXRechnung(inv) && (id === XR || !!id?.startsWith(XR + "#"));
};
export const isXrExtension = (inv: InvoiceInput, ctx?: RuleContext): boolean =>
  isXRechnung(inv) && ctx?.document?.customizationId === XR + "#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0";
export const isXrCvd = (inv: InvoiceInput, ctx?: RuleContext): boolean =>
  isXRechnung(inv) && ctx?.document?.customizationId === XR + "#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9";
export const admitsDiga = (inv: InvoiceInput, ctx: RuleContext | undefined, code: string): boolean =>
  isXrExtension(inv, ctx) && /^XR0[123]$/.test(code);

export const isPeppol = (inv: InvoiceInput): boolean =>
  inv.profile === "peppol-bis-3";

export const blank = (v: string | undefined | null): boolean =>
  v === undefined || v === null || String(v).trim() === "";

export const err = (e: TeachingError): TeachingError => e;

/** Human-readable names for the VAT categories, used in generated messages. */
export const CATEGORY_NAMES: Record<VatCategory, string> = {
  B: "Italian split payment",
  S: "Standard rated",
  Z: "Zero rated",
  E: "Exempt from VAT",
  AE: "Reverse charge",
  K: "Intra-community supply",
  G: "Export outside the EU",
  O: "Not subject to VAT",
  L: "Canary Islands general indirect tax (IGIC)",
  M: "Tax on production, services and imports in Ceuta and Melilla (IPSI)",
};

/** The nine categories this build's `VatCategory` union can express. */
export const ALL_CATEGORIES: readonly VatCategory[] = [
  "S",
  "Z",
  "E",
  "AE",
  "K",
  "G",
  "O",
  "L",
  "M",
];

/**
 * Rule-id infix per category. Three of the nine have a rule id that does not
 * match the code: EN 16931 names the intra-community family `BR-IC-*` though
 * BT-151 carries `K`, the Canary Islands family `BR-AF-*` though BT-151 carries
 * `L`, and the Ceuta/Melilla family `BR-AG-*` though BT-151 carries `M`. Never
 * derive a rule id from a category code directly — go through this table, or
 * you will emit ids that resolve to nothing.
 */
export const CATEGORY_RULE_INFIX: Partial<Record<VatCategory, string>> = {
  S: "S",
  Z: "Z",
  E: "E",
  AE: "AE",
  K: "IC",
  G: "G",
  O: "O",
  L: "AF",
  M: "AG",
};

/**
 * The categories that behave like `S`: a real rate, charged, greater than or
 * equal to zero, with a repeatable breakdown group and no exemption reason.
 *
 * `S` itself demands a rate strictly greater than zero (BR-S-05); `L` and `M`
 * admit zero as well (BR-AF-05, BR-AG-05 both read "shall be 0 (zero) or
 * greater than zero"), because IGIC has a genuine 0% band for goods and
 * services the Canarian regime relieves without moving them out of the tax.
 */
export const RATED_CATEGORIES: readonly VatCategory[] = ["S", "L", "M"];

/**
 * True for a rate that is almost certainly a fraction passed where a
 * percentage belongs: category S or L, and strictly between 0 and 1 once
 * written at BT-152's two decimals.
 *
 * Every rate term in EN 16931 (BT-96, BT-103, BT-119, BT-152) is a percentage,
 * so a system that keeps 19% as 0.19 and passes it through states 0.19%. No
 * rule of the regulation forbids that — BR-S-05 asks only for more than zero —
 * and no EU VAT rate or IGIC band is below 1%. M is left out on purpose: IPSI
 * rates are set by Ceuta's and Melilla's own ordinances and go down to 0.5%.
 * Judged as written, so 0.004 is BR-S-05's zero and not this.
 */
export const looksLikeFractionRate = (category: unknown, rate: unknown): rate is number => {
  if (category !== "S" && category !== "L") return false;
  if (typeof rate !== "number" || !Number.isFinite(rate)) return false;
  const written = roundTo(rate, VAT_RATE_DECIMALS);
  return written > 0 && written < 1;
};

/** The percentage a fraction stands for: 0.19 → 19, without 19.000000000000004. */
export const percentFromFraction = (rate: number): number =>
  roundTo(rate * 100, VAT_RATE_DECIMALS);

/** The tax a rated category's rate is for: IGIC for L, VAT otherwise. */
export const taxNameOf = (category: unknown): "IGIC" | "VAT" => (category === "L" ? "IGIC" : "VAT");

/**
 * Why a rate between 0 and 1 reads as a fraction, in the one wording every
 * finding that says so uses (ATW-VAT-RATE-FRACTION and both BR-CO-17s).
 */
export const fractionReason = (category: unknown): string =>
  `${taxNameOf(category)} rates are percentages and no ${category === "L" ? "IGIC band" : "EU VAT rate"} is below 1%`;

/**
 * The invoice lines, always as a real array.
 *
 * `InvoiceInput.lines` is required by the type, but `validateInput` exists
 * precisely for payloads that have not been through a type checker — JSON off
 * an HTTP request, a hand-built object in a JavaScript caller. Before 0.2.0 a
 * missing `lines` took the whole rule run down with
 * `TypeError: Cannot read properties of undefined (reading 'some')` instead of
 * returning the BR-16 finding that says exactly what is wrong, which defeated
 * the package's central promise on its single most likely malformed input. A
 * non-array value (`"lines": "x"`) failed the same way one step later, at
 * `.entries()`.
 *
 * Everything that reads lines goes through here, so both cases degrade to "no
 * lines" and BR-16 reports them.
 */
export const linesOf = (inv: InvoiceInput): InvoiceLine[] =>
  Array.isArray(inv?.lines) ? inv.lines : [];

export const usesCategory = (inv: InvoiceInput, cat: VatCategory): boolean =>
  linesOf(inv).some((l) => l?.vatCategory === cat);

/** An ISO 8601 calendar date, which is what every EN 16931 date term is. */
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a well-formed `YYYY-MM-DD` that also denotes a real calendar day. */
export const isIsoDate = (value: string | undefined | null): boolean => {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
};

/**
 * A document level allowance or charge, tagged with everything a message needs
 * to point at it.
 *
 * BG-20 and BG-21 are the same UBL element with a different `ChargeIndicator`,
 * and every rule on one has a mirror on the other, so the rule families walk
 * them through this one shape rather than duplicating the loop. `position` is
 * the 1-based index *within the merged sequence the generator emits* —
 * allowances first, then charges — because that is what the XPath in the
 * finding has to address.
 */
export interface TaggedAllowanceCharge {
  entry: DocumentAllowanceCharge;
  /** True for BG-21 (a charge), false for BG-20 (an allowance). */
  isCharge: boolean;
  /** Index within `inv.allowances` or `inv.charges`, 0-based. */
  index: number;
  /** 1-based index among all `cac:AllowanceCharge` elements on the document. */
  position: number;
  /** "document level allowance" / "document level charge". */
  label: string;
  /** The group id: "BG-20" or "BG-21". */
  group: "BG-20" | "BG-21";
  /** Absolute XPath of the element. */
  xpath: string;
}

/** Every BG-20 and BG-21 entry, in the order the generator emits them. */
export const documentAllowanceCharges = (
  inv: InvoiceInput,
): TaggedAllowanceCharge[] => {
  const out: TaggedAllowanceCharge[] = [];
  const push = (
    entries: DocumentAllowanceCharge[] | undefined,
    isCharge: boolean,
  ) => {
    // representableRules reports malformed lists as ATW-INPUT-TYPE. The
    // shared cache is built before the guarded rules run.
    if (!Array.isArray(entries)) return;
    for (const [index, entry] of entries.entries()) {
      if (!entry) continue;
      const position = out.length + 1;
      out.push({
        entry,
        isCharge,
        index,
        position,
        label: isCharge ? "document level charge" : "document level allowance",
        group: isCharge ? "BG-21" : "BG-20",
        xpath: `/ubl:Invoice/cac:AllowanceCharge[${position}]`,
      });
    }
  };
  push(inv.allowances, false);
  push(inv.charges, true);
  return out;
};

/** Human-readable "allowances[0]" / "charges[1]" for a fix that names the field. */
export const allowanceChargePath = (tagged: TaggedAllowanceCharge): string =>
  `${tagged.isCharge ? "charges" : "allowances"}[${tagged.index}]`;

// --- The per-run cache ----------------------------------------------------

/**
 * What one `computeTotals` call did, throw included.
 *
 * `computeTotals` throws — `RangeError` out of `round2` on a non-finite line
 * amount, `TypeError` when `lines` is not an array at all — and roughly a dozen
 * rules across six families deliberately swallow that and return `null`,
 * because BR-22 / BR-24 / BR-26 already report the underlying line defect and a
 * second finding about the same cent helps nobody.
 *
 * That is why this is an *outcome* rather than a nullable total. Caching only
 * `InvoiceTotals | null` would silently merge two states that are not the same:
 * "the arithmetic ran and there are no lines" and "the arithmetic threw". One
 * call site (the credit-note idiom check) does not swallow the throw at all and
 * must keep not swallowing it, so the error object itself is kept and rethrown
 * there rather than reconstructed — same error, same message, same identity as
 * the direct call it replaced.
 */
export type TotalsOutcome =
  | { readonly totals: InvoiceTotals; readonly threw?: undefined }
  | { readonly totals: null; readonly threw: true; readonly error: unknown };

/** Run `computeTotals` once and record what it did. Never throws. */
export const computeTotalsOutcome = (inv: InvoiceInput): TotalsOutcome => {
  try {
    return { totals: computeTotals(inv) };
  } catch (error) {
    return { totals: null, threw: true, error };
  }
};

/**
 * Work shared by every rule in one `runInputRules` pass.
 *
 * Profiling a 1000-line invoice put ~10ms of a ~12ms validation run inside
 * `computeTotals`, which the rule families called about ten times over — once
 * for the BR-CO declared-totals comparison, once per `-08` family gate, once
 * for BR-CL-17, once for BR-DE-14, and so on. Every one of those calls is over
 * the same unchanged `InvoiceInput` and returns the same numbers.
 *
 * ⚠ **Run-scoped, and deliberately not a `WeakMap`.** Keying a cache on the
 * `InvoiceInput` object would be faster still and would be a bug:
 * `InvoiceInput` is a caller-owned plain object, and the documented, ordinary
 * way to use this package is validate → fix the field the finding named →
 * validate again, on the same object reference. A cross-call cache would answer
 * the second run from the first run's arithmetic and report findings about data
 * the caller has already corrected. This context is created in `runInputRules`
 * and unreachable the moment it returns, so no mutation the caller makes
 * between runs can ever be missed.
 *
 * Sharing one `InvoiceTotals` and one tagged allowance/charge array across
 * rules is safe because no rule mutates either — they filter, map and read.
 * Nothing in a rule mutates `inv` either, which is what makes one computation
 * per run provably identical to the ten it replaces.
 */
export interface RuleContext {
  /** The caller's intended output syntax, if provided when checking a model. */
  readonly syntax?: "ubl" | "cii";
  /** Present only for an incoming file. Generated XML controls its own BT-23 and BT-24. */
  readonly document?: { root: import("./xml-parse.js").XmlElement; customizationId?: string; profileId?: string };
  /** `computeTotals(inv)`, run exactly once. */
  readonly totals: TotalsOutcome;
  /** `documentAllowanceCharges(inv)`, built exactly once. */
  readonly allowanceCharges: readonly TaggedAllowanceCharge[];
}

/** Build the cache. Called once per `runInputRules`, nowhere else. */
export const makeRuleContext = (inv: InvoiceInput): RuleContext => ({
  totals: computeTotalsOutcome(inv),
  allowanceCharges: documentAllowanceCharges(inv),
});

/**
 * The run's totals, or a fresh computation when no context was passed.
 *
 * The fallback is what keeps `ctx` optional rather than required. `inputRules`
 * is exported from the package entry point, so a caller may hold a rule
 * function and invoke it with an invoice alone; that still has to work, and
 * still has to give the same answer.
 */
export const totalsOutcomeOf = (
  inv: InvoiceInput,
  ctx?: RuleContext,
): TotalsOutcome => ctx?.totals ?? computeTotalsOutcome(inv);

/** The run's BG-20/BG-21 entries, or a fresh walk when no context was passed. */
export const allowanceChargesOf = (
  inv: InvoiceInput,
  ctx?: RuleContext,
): readonly TaggedAllowanceCharge[] =>
  ctx?.allowanceCharges ?? documentAllowanceCharges(inv);

/**
 * True when the category is used anywhere the per-category `-01` rules look:
 * an invoice line (BT-151), a document level allowance (BT-95) or a document
 * level charge (BT-102). Before wave B only lines could carry a category, so
 * `usesCategory` was the whole answer; it no longer is.
 *
 * The `-01` families ask this once per category per rule — nine categories
 * across half a dozen rules — so it takes the context too; without it each ask
 * rebuilt the whole tagged array to look at one field.
 */
export const usesCategoryAnywhere = (
  inv: InvoiceInput,
  cat: VatCategory,
  ctx?: RuleContext,
): boolean =>
  usesCategory(inv, cat) ||
  allowanceChargesOf(inv, ctx).some((t) => t.entry.vatCategory === cat);

/** BT-31 or BT-32 — either satisfies the "seller is tax-identified" family. */
export function sellerTaxIdentified(seller: Party, ctx?: RuleContext): boolean {
  if (!blank(seller.vatId) || !blank(seller.taxRegistrationId)) return true;
  // UBL BT-32 permits a local registration scheme other than FC. Its ID
  // counts for the presence check but cannot establish VAT registration.
  // Leave unfamiliar schemes unmapped so a re-export cannot relabel them.
  const root = ctx?.document?.root;
  if (!root || (root.local !== "Invoice" && root.local !== "CreditNote")) return false;
  const cac = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
  const cbc = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
  const supplier = root.children.find(e => e.namespace === cac && e.local === "AccountingSupplierParty");
  const party = supplier?.children.find(e => e.namespace === cac && e.local === "Party");
  return party?.children.some(e => e.namespace === cac && e.local === "PartyTaxScheme" &&
    e.children.some(id => id.namespace === cbc && id.local === "CompanyID" && !blank(id.text))) ?? false;
}

/**
 * Count the decimal places a caller's number actually carries.
 *
 * The BR-DEC rules are written against the *serialised* value
 * (`string-length(substring-after(x, '.')) <= 2`), so the question is how many
 * decimals the number will have once it is written into the XML. `toString()`
 * is the right lens for that — but it switches to exponent form below 1e-7
 * (`1e-8` rather than `0.00000001`), which would report 0 decimals for a value
 * that plainly has eight. `toFixed(20)` covers the small end without the
 * binary-representation noise that a naive string split would pick up.
 */
export const decimalPlaces = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  if (Number.isInteger(value)) return 0;
  const plain = Math.abs(value) < 1e-6 ? value.toFixed(20) : String(value);
  const [, fraction = ""] = plain.split(".");
  return fraction.replace(/0+$/, "").length;
};

/**
 * The tolerance EN 16931's schematron applies to the VAT arithmetic rules
 * (BR-CO-17 and the `-08` / `-09` families).
 *
 * It is not a rounding epsilon. The reference implementation writes
 *
 *     abs(actual) - 1 < expected  and  abs(actual) + 1 > expected
 *
 * i.e. a *whole unit of the invoice currency*, exclusive at both ends (CII's
 * BR-CO-17 alone includes them: see `withinAbsoluteTolerance`). That
 * looks absurdly loose until you notice what it is for: it lets a sender who
 * computed VAT per line and summed, and a sender who computed VAT on the group
 * total, both pass, without the standard having to legislate one of them out
 * of existence. We hold ourselves to the exact value and report the official
 * tolerance only when explaining the finding.
 */
export const VAT_TOLERANCE = 1;

/**
 * The `-08` form: `actual - 1 < expected and actual + 1 > expected`.
 *
 * Signed on both sides. A negative invoice line is legal in EN 16931 (BR-27
 * forbids a negative *price*, not a negative amount), so a credit line
 * produces a negative taxable amount and both sides of this comparison go
 * negative together.
 *
 * In binary floating point on purpose, unlike the `-09` form below, because
 * that is how the bindings that give `-08` a tolerance compute it. CII's
 * BR-Z-08, BR-E-08, BR-AE-08, BR-IC-08 and BR-G-08 write `../ram:BasisAmount
 * - 1 < Σ`: the element is untyped, so XPath subtracts in xs:double and
 * compares Σ as a double, which is this expression. UBL's BR-S-08, BR-AF-08
 * and BR-AG-08 write `xs:decimal(cbc:TaxableAmount - 1) < Σ`: the subtraction
 * runs in xs:double too, but Saxon's cast keeps that double's exact binary
 * value and compares it with Σ exactly. The two part only where BT-116 is
 * exactly 1.00 from Σ and the difference lands on the double Σ is read as:
 * KoSIT accepts a UBL BT-116 of 17.13 on a line of 16.13, which this rejects
 * before applying withinUblBaseTolerance below. Other `-08` rules compare exactly
 * (`EXACT_08` in rules.ts).
 */
export const withinSignedTolerance = (actual: number, expected: number): boolean =>
  actual - VAT_TOLERANCE < expected && actual + VAT_TOLERANCE > expected;

/**
 * BR-S-08 (also AF/AG) in UBL subtracts one in double precision, then
 * casts each bound to a decimal before comparing to the exact sum of
 * cents. Only a one-unit gap needs that distinction. For cent amounts
 * the nearest nonzero gap between a double and the true decimal is
 * greater than 10^-20, so 28 fractional digits distinguish both sides.
 */
export function withinUblBaseTolerance(actual: number, expected: number): boolean {
  if (Math.abs(round2(actual - expected)) !== 1 || Math.abs(expected) > MAX_MONETARY_AMOUNT)
    return withinSignedTolerance(actual, expected);
  const cents = toCents(expected) * 10n ** 26n;
  const bound = (n: number) => BigInt(n.toFixed(28).replace(".", ""));
  return bound(actual - 1) < cents && bound(actual + 1) > cents;
}

/**
 * An amount in hundredths, as the decimal it was written as: 32.01 is 3201,
 * where `32.01 * 100` is 3200.9999999999995. The `toPrecision(15)` step is
 * `round2`'s (totals.ts). A two-decimal amount within MAX_MONETARY_AMOUNT
 * comes out a whole number, and whole numbers subtract and compare exactly.
 */
const hundredths = (amount: number): number =>
  Math.abs(amount) >= 1e12 && Math.abs(amount) <= MAX_MONETARY_AMOUNT
    ? Number(toCents(amount))
    : Number((amount * 100).toPrecision(15));

/**
 * The `-09` / BR-CO-17 form: `abs(actual) - 1 < expected and abs(actual) + 1 >
 * expected`, where `expected` is itself computed from `abs(taxableAmount)`.
 *
 * The magnitudes on both sides are not a stylistic choice in the schematron —
 * they are the only reason the rule works for a negative breakdown. Take the
 * magnitude on one side only and a perfectly correct credit breakdown fails:
 * abs(-85.50) - 1 = 84.50 is not less than -85.50. Pass `expected` already
 * computed from the magnitude of the taxable amount.
 *
 * Compared in whole hundredths, because both bindings compute
 * `abs(xs:decimal(BT-117)) - 1` exactly. In binary floating point 32.01 - 1 is
 * 31.009999999999998, below 31.01: until 2026-10-03 a VAT amount exactly 1.00
 * from its expected value passed in 544 of 12,000,006 pairs (expected 0.00 to
 * 20,000.00, the amount 0.99, 1.00 and 1.01 either side). Re-normalising
 * `abs(actual) - 1` through `toPrecision(15)` instead keeps the error of a
 * cancellation: 1.06 - 1 is 0.06000000000000005, 0.0600000000000001 at 15
 * digits. CII's BR-S-09 computes `expected` in xs:double, but a double that
 * stands for a two-decimal amount orders the same way as that amount.
 *
 * `bounds` is "inclusive" for CII's BR-CO-17 alone: CEN-EN16931-CII.sch writes
 * it with `<=` and `>=`, where its UBL binding and every `-09` rule write `<`
 * and `>`.
 */
export const withinAbsoluteTolerance = (
  actual: number,
  expected: number,
  bounds: "exclusive" | "inclusive" = "exclusive",
): boolean => {
  const magnitude = hundredths(Math.abs(actual));
  const target = hundredths(expected);
  const band = hundredths(VAT_TOLERANCE);
  return bounds === "inclusive"
    ? magnitude - band <= target && magnitude + band >= target
    : magnitude - band < target && magnitude + band > target;
};
