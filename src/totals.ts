import type {
  DocumentAllowanceCharge,
  InvoiceInput,
  InvoiceLine,
  InvoiceTotals,
  LineAllowanceCharge,
  TaxSubtotal,
  VatCategory,
} from "./types.js";

/**
 * Document rounding, per EN 16931 §"Rounding" and BR-DEC-*: monetary amounts
 * carry at most two decimals, and document-level sums are sums of the *already
 * rounded* line amounts — not the rounded sum of unrounded lines. Getting this
 * backwards is the single most common cause of a BR-CO-10 / BR-CO-13 rejection.
 */

/**
 * Half-up rounding to 2 decimals, away from zero.
 *
 * Neither `Math.round(x * 100) / 100` nor `toFixed(2)` is correct here:
 *   - `1.005 * 100` is 100.49999999999999 in IEEE 754, so `Math.round` yields
 *     1.00 where every tax authority expects 1.01 (same for 8.165, 8.575, …).
 *   - `(2.675).toFixed(2)` is "2.67", because toFixed works from the binary
 *     value rather than the decimal literal.
 * Re-normalising through `toPrecision(15)` discards the representation error
 * before the rounding decision is made, so half-up applies to the decimal the
 * caller actually wrote.
 */
export function round2(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot round non-finite amount: ${value}`);
  }
  if (value === 0) return 0;
  if (Math.abs(value) >= 1e12 && Math.abs(value) <= MAX_MONETARY_AMOUNT) {
    return Number(decimalCents(value)) / 100;
  }
  const sign = value < 0 ? -1 : 1;
  const scaled = normalizedMagnitude(Math.abs(value) * 100);
  return (sign * Math.round(scaled)) / 100;
}

// An integer below 10^15 round-trips through 15 significant digits exactly.
// Fractional magnitudes (including half cents) follow the original path.
function normalizedMagnitude(magnitude: number): number {
  return magnitude < 1e15 && Number.isInteger(magnitude) ? magnitude : Number(magnitude.toPrecision(15));
}

/**
 * Adjacent doubles below 2^46 are at most 1/128 apart, so each cent has a
 * distinct representation. Above it the spacing jumps to 1/64. Stop at the
 * last cent below that boundary. The integer cents also fit under 2^53.
 * EN 16931 itself sets no monetary ceiling.
 */
export const MAX_MONETARY_AMOUNT = 70_368_744_177_663.99;
const MAX_CENTS = (1n << 46n) * 100n - 1n;

// Multiplication by 100 can introduce a half-cent error even when the
// input came from whole cents. Read the shortest round-tripping decimal.
function decimalCents(value: number): bigint {
  const [units, scale] = decimalRatio(value);
  return roundedRatio(units * 100n, scale);
}

/** An amount, or a total computed from amounts, is beyond `MAX_MONETARY_AMOUNT`. */
export class AmountRangeError extends RangeError {
  /** The offending amount, as supplied or as computed. */
  readonly amount: number;
  constructor(amount: number) {
    super(
      `Monetary amount ${amount} exceeds the supported absolute maximum of ${MAX_MONETARY_AMOUNT}.`,
    );
    this.name = "AmountRangeError";
    this.amount = amount;
  }
}

/**
 * Totals are summed in exact integer cents. Each amount is rounded half-up
 * first (so the sum is of already-rounded amounts, as EN 16931 requires) and
 * then added as a BigInt, so a 10,000-line invoice cannot drift by the cent
 * that repeated float addition loses.
 */
export function toCents(value: number): bigint {
  if (Math.abs(value) > MAX_MONETARY_AMOUNT) throw new AmountRangeError(value);
  if (Math.abs(value) >= 1e12) return decimalCents(value);
  return BigInt(Math.round(round2(value) * 100));
}

function fromCents(value: bigint): number {
  if (value > MAX_CENTS || value < -MAX_CENTS) {
    throw new AmountRangeError(Number(value) / 100);
  }
  return Number(value) / 100;
}

/** Σ of already-rounded amounts, exact, negative adjustments included. */
export function sumAmounts(values: readonly number[]): number {
  return fromCents(values.reduce((sum, value) => sum + toCents(value), 0n));
}

/** numerator / denominator, rounded half-up away from zero, like `round2`. */
function roundedRatio(numerator: bigint, denominator: bigint): bigint {
  const sign = numerator < 0n ? -1n : 1n;
  const n = numerator < 0n ? -numerator : numerator;
  return sign * ((2n * n + denominator) / (2n * denominator));
}

// Decimal bindings multiply BT-116 and BT-119 before rounding. The
// percentage divisor cancels the factor of 100 for integer cents.
// Preserve the stated rate, which can have more than two places.
export function decimalVat(base: number, rate: number): number {
  if (!Number.isFinite(base) || !Number.isFinite(rate)) throw new RangeError("Invalid VAT calculation");
  const [amount, amountScale] = decimalRatio(base);
  const [percent, rateScale] = decimalRatio(rate);
  return Number(roundedRatio(amount * percent, amountScale * rateScale)) / 100;
}

/**
 * Currencies with no minor unit (ISO 4217 exponent 0). Their VAT per
 * breakdown group (BT-117) is rounded to whole units: 1,234 JPY at 19% is
 * 234 JPY of VAT, not 234.46, which no one can pay. Until 2026-09-23 it was
 * computed in hundredths like every other currency; the amounts are still
 * written with two decimals (234.00), as EN 16931's decimal rules expect.
 */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF",
]);

/** Render an amount for XML: always exactly 2 decimals, no exponent, no `-0`. */
export function formatAmount(value: number): string {
  const rounded = round2(value);
  return (rounded === 0 ? 0 : rounded).toFixed(2);
}

/**
 * Round half-up, away from zero, to an arbitrary number of decimals.
 *
 * The `toPrecision(15)` step is the same one `round2` uses and for the same
 * reason: it discards the binary representation error before the rounding
 * decision, so the caller's decimal literal is what gets rounded.
 */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot round non-finite number: ${value}`);
  }
  if (value === 0) return 0;
  if (decimals === 2) return round2(value);
  const factor = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  const scaled = normalizedMagnitude(Math.abs(value) * factor);
  return (sign * Math.round(scaled)) / factor;
}

/**
 * Render a quantity or percentage at a fixed number of decimals.
 *
 * ⚠ `toFixed` alone is not enough, and this used to use it alone.
 * `(16.665).toFixed(2)` is `"16.66"` — toFixed works from the binary value, so
 * it both truncates and disagrees with half-up, which is the exact trap
 * `round2`'s docblock six lines above warns about. That mattered because the
 * VAT rate was rendered here while the VAT amount was computed from the
 * unrounded rate: a rate of 16.665 emitted BT-119 `16.66` against a BT-117
 * computed at 16.665%, and KoSIT rejected the document under BR-CO-17 and
 * BR-S-09 once the base was large enough for the discrepancy to clear the
 * ±0.02 tolerance (about 20,000). The rate is now normalised through
 * {@link roundTo} before `computeTotals` groups on it, so the two come from one
 * number, and this function rounds the same way.
 */
export function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot format non-finite number: ${value}`);
  }
  const rounded = roundTo(value, decimals);
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}

// Ignore one floating-point step of noise near ordinary eight-place prices.
// This must never cap precision on metered services with large quantities.
const PRICE_NOISE_PLACES = 8;

/**
 * Render a unit price (BT-146 item net price, BT-147 item price discount,
 * BT-148 item gross price) at its natural precision, never below two decimals.
 *
 * ⚠ These three terms were rendered with `formatAmount` until 0.4.0, which
 * force-rounds to two decimals. There is no BR-DEC rule capping BT-146 — see
 * the docblock in `rules-decimals.ts`, which says so explicitly — and per-unit
 * pricing routinely needs more: per-kilo, per-kWh, per-thousand-impressions.
 *
 * The damage was silent rather than loud. `quantity: 10000, unitPrice: 0.0345`
 * emitted a price of `0.03` beside a correctly computed line total of `345.00`,
 * so the document said 10000 × 0.03 = 345.00 and the price a human reads was
 * wrong by 71%. KoSIT *accepts* that document — no EN 16931 rule ties BT-146 to
 * BT-131 — so nothing downstream would ever have reported it. Our own
 * `generate → parse → validate` round trip did fail it, with five BR-CO
 * findings, which is how it surfaced.
 *
 * Two decimals is a floor, not a cap: `150` renders `"150.00"` so the common
 * case is unchanged and every committed fixture is byte-identical.
 */
export function formatPrice(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot format non-finite price: ${value}`);
  }
  if (value === 0) return "0.00";
  // `toFixed` switches to exponent notation at 1e21, and `xs:decimal` has no
  // exponent form — `formatPrice(1e22)` produced the string "1e+22." before
  // this guard, which is not a number in any syntax. Refuse loudly rather than
  // write it: no invoice has a unit price of a sextillion, and a document
  // carrying that text is rejected by every validator with a message that
  // points at the wrong thing.
  if (Math.abs(value) >= 1e21) {
    throw new RangeError(
      `Cannot format the price ${value}: it is at or above 1e21, where JavaScript ` +
        `switches to exponent notation and xs:decimal has no exponent form.`,
    );
  }
  // Suppress noise such as 0.1 + 0.2 without losing a genuine ninth
  // decimal. 10,000,000 × 0.000001234 must still agree with EUR 12.34.
  const price = removeNoise(value, PRICE_NOISE_PLACES);
  // String gives the shortest round-tripping decimal. With the guard
  // above, only small magnitudes can use scientific notation.
  const [mantissa, exponent] = String(Math.abs(price)).split("e-");
  const sign = price < 0 ? "-" : "";
  if (exponent !== undefined) {
    return sign + "0." + "0".repeat(Number(exponent) - 1) + mantissa!.replace(".", "");
  }
  const [whole, decimals = ""] = mantissa!.split(".");
  return sign + whole + "." + decimals.padEnd(2, "0");
}

// A caller can leave BT-147 out or compute it as gross - net. Only
// recognise that exact JS result, never a nearby independent discount.
// Binary subtraction would write 100.10 - 100 as 0.09999999999999432.
export function derivesPriceDiscount(gross: number, net: number, discount?: number): boolean {
  return gross >= net && (discount === undefined || discount === gross - net);
}

// Subtract the exact prices that go on the invoice.
export function formatPriceDiscount(gross: number, net: number, discount?: number): string {
  if (discount !== undefined && !derivesPriceDiscount(gross, net, discount)) return formatPrice(discount);
  const a = formatPrice(gross), b = formatPrice(net);
  const places = Math.max(a.length - a.indexOf("."), b.length - b.indexOf(".")) - 1;
  const units = (s: string) => BigInt(s.replace(".", "").padEnd(s.indexOf(".") + places, "0"));
  const difference = units(a) - units(b);
  const digits = String(difference < 0n ? -difference : difference).padStart(places + 1, "0");
  const fraction = digits.slice(-places).replace(/0+$/, "").padEnd(2, "0");
  return (difference < 0n ? "-" : "") + digits.slice(0, -places) + "." + fraction;
}

/** Maximum decimals kept on a quantity. See {@link formatQuantity}. */
export const MAX_QUANTITY_DECIMALS = 12;

/**
 * Render a quantity (BT-129 invoiced quantity, BT-149 base quantity) at its
 * natural precision, never below four decimals.
 *
 * ⚠ Until 0.8.x quantities were written with `formatNumber(q, 4)`, while the
 * totals were computed from the unrounded quantity. `quantity: 3.3333333333`
 * therefore validated clean and generated `3.3333`, and the document's own
 * line amounts no longer multiplied out: PEPPOL-EN16931-R120 failed and the
 * payable amount a reader recomputes drifted (by 0.80 on one fuzzed Stripe
 * invoice). EN 16931 sets no decimal cap on BT-129, and Stripe's
 * `quantity_decimal` carries up to twelve, so twelve are kept. Four is the
 * floor so every committed fixture stays byte-identical.
 */
export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot format non-finite quantity: ${value}`);
  }
  if (Math.abs(value) >= 1e21) {
    throw new RangeError(
      `Cannot format the quantity ${value}: it is at or above 1e21, where JavaScript ` +
        `switches to exponent notation and xs:decimal has no exponent form.`,
    );
  }
  if (Number.isInteger(value)) return String(value) + ".0000";
  // Round decimal digits, not a scaled double. At four integer digits
  // toPrecision(15) can already lose the last supported fractional place.
  const [units, scale] = decimalRatio(Math.abs(value));
  const places = MAX_QUANTITY_DECIMALS;
  const rounded = roundedRatio(units * 10n ** BigInt(places), scale);
  const digits = String(rounded).padStart(places + 1, "0");
  const fraction = digits.slice(-places).replace(/0+$/, "").padEnd(4, "0");
  const sign = value < 0 && rounded !== 0n ? "-" : "";
  return sign + digits.slice(0, -places) + "." + fraction;
}

// Generation must preserve the quantity used in line arithmetic. A thirteenth
// decimal can move the line by cents or turn a tiny price base into zero.
// Keep the fixed formatter for ordinary values. The decimal writer used for
// prices expands exponents and retains all digits for finer measurements.
export function formatInvoiceQuantity(value: number): string {
  const standard = formatQuantity(value);
  const exact = removeNoise(value, MAX_QUANTITY_DECIMALS);
  return Number(standard) === exact ? standard : formatPrice(exact);
}

// Use the same one-step noise allowance as the XML price writer.
// In particular, 0.1 + 0.2 writes as 0.3000 in either quantity field.
function removeNoise(value: number, places: number): number {
  if (Number.isInteger(value)) return value;
  const simple = Number(value.toFixed(places));
  return Math.abs(simple - value) <= Math.abs(value) * Number.EPSILON
    ? simple : value;
}

/** Exact ratio of a finite number's shortest round-tripping decimal. */
function decimalRatio(value: number): [bigint, bigint] {
  if (Number.isSafeInteger(value)) return [BigInt(value), 1n];
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, fraction = ""] = mantissa!.split(".");
  const units = BigInt(whole! + fraction);
  const places = fraction.length - Number(exponent);
  return places < 0
    ? [units * 10n ** BigInt(-places), 1n]
    : [units, 10n ** BigInt(places)];
}

/** Categories whose VAT rate is fixed at zero (BR-AE-05, BR-Z-05, BR-E-05, BR-IC-05, BR-G-05). */
export const ZERO_RATE_CATEGORIES: readonly VatCategory[] = [
  "Z",
  "E",
  "AE",
  "K",
  "G",
];

/** Category O must not carry a VAT rate at all (BR-O-05). */
export const NO_RATE_CATEGORIES: readonly VatCategory[] = ["O"];

/**
 * Categories whose breakdown must NOT carry a VAT exemption reason
 * (BR-S-10, BR-Z-10, BR-AF-10, BR-AG-10).
 *
 * Exported because `rules-vat.ts` enforces the same list from the other side —
 * one definition, so a category added to the union cannot be classified
 * differently by the arithmetic and by the rule that checks it.
 */
export const REASON_FORBIDDEN_CATEGORIES: readonly VatCategory[] = [
  "S",
  "Z",
  "L",
  "M",
];

/**
 * Default BT-120 exemption reason texts. AE/K/G/O have standard wording named
 * directly in BR-AE-10 / BR-IC-10 / BR-G-10 / BR-O-10; category E deliberately
 * has none, because the reason depends on which national exemption you claim.
 */
export const DEFAULT_EXEMPTION_REASONS: Partial<Record<VatCategory, string>> = {
  AE: "Reverse charge",
  K: "Intra-Community supply",
  G: "Export outside the EU",
  O: "Not subject to VAT",
};

/**
 * Decimals kept on a VAT rate (BT-119, BT-152, BT-96/BT-103's category rate).
 *
 * The rate is rendered with `formatNumber(rate)` — two decimals — so this is
 * where the *computed* VAT amount has to be pinned as well. Until 0.4.0 it was
 * not: BT-117 was computed from the caller's unrounded rate while BT-119 was
 * written truncated, and a rate of 16.665 on a base of 100,000 produced
 * `RateApplicablePercent 16.66` against `CalculatedAmount 16665.00` — a KoSIT
 * REJECT under BR-CO-17 and BR-S-09, in both syntaxes.
 */
export const VAT_RATE_DECIMALS = 2;

/**
 * Effective VAT rate for a line: categories with a fixed zero rate ignore a
 * stray input, and every rate is normalised to the precision it is written at.
 */
export function effectiveRate(line: InvoiceLine): number | undefined {
  if (NO_RATE_CATEGORIES.includes(line.vatCategory)) return undefined;
  if (ZERO_RATE_CATEGORIES.includes(line.vatCategory)) return 0;
  const rate = line.vatRate ?? 0;
  return Number.isFinite(rate) ? roundTo(rate, VAT_RATE_DECIMALS) : rate;
}

/**
 * The same normalisation for a document level allowance or charge (BT-96 /
 * BT-103). BG-20 and BG-21 carry their own category and rate, and the rules
 * that constrain them (BR-{S,Z,E,AE,IC,G,O}-06/-07) are the exact mirror of
 * the line rules, so the normalisation must be too — otherwise an allowance
 * and the line it discounts land in different VAT breakdown groups.
 */
export function effectiveAllowanceChargeRate(
  entry: DocumentAllowanceCharge,
): number | undefined {
  if (NO_RATE_CATEGORIES.includes(entry.vatCategory)) return undefined;
  if (ZERO_RATE_CATEGORIES.includes(entry.vatCategory)) return 0;
  const rate = entry.vatRate ?? 0;
  return Number.isFinite(rate) ? roundTo(rate, VAT_RATE_DECIMALS) : rate;
}

/** Σ of a line's BG-27 allowances or BG-28 charges, each rounded first. */
function sumLineAllowanceCharges(
  entries: LineAllowanceCharge[] | undefined,
): number {
  if (!entries || entries.length === 0) return 0;
  let sum = 0n;
  for (const entry of entries) {
    const amount = entry?.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount)) continue;
    sum += toCents(amount);
  }
  return fromCents(sum);
}

/**
 * BT-131 invoice line net amount.
 *
 *   BT-131 = BT-129 x (BT-146 / BT-149) − Σ BT-136 + Σ BT-141
 *
 * i.e. quantity times the unit price scaled by the price base quantity, less
 * the line allowances, plus the line charges. Rounded half-up at the end, once:
 * EN 16931 rounds the line amount, not its constituents, which is why a line
 * discount of 33.333% on 100.00 produces 66.67 and not 66.66.
 */
export function lineNetAmount(line: InvoiceLine): number {
  const base = line.baseQuantity ?? 1;
  if (base === 0) {
    throw new RangeError(
      `Line ${line.id}: baseQuantity (BT-149) must not be zero.`,
    );
  }
  const gross = (line.quantity * line.unitPrice) / base;
  const allowances = sumLineAllowanceCharges(line.allowances);
  const charges = sumLineAllowanceCharges(line.charges);
  const net = gross - allowances + charges;
  // Subtracting almost equal amounts can lose significant digits before
  // rounding. Near a half cent use the exact decimal inputs, including
  // signed adjustments, and round only once after crossing zero.
  const cents = Math.abs(net) * 100;
  const uncertainty = 64 * Number.EPSILON * 100 *
    Math.max(1, Math.abs(gross), Math.abs(allowances), Math.abs(charges));
  if (Math.abs(cents - Math.floor(cents) - 0.5) <= uncertainty &&
      Number.isFinite(base) && Number.isFinite(line.quantity) &&
      Number.isFinite(line.unitPrice) && Math.abs(line.unitPrice) < 1e21) {
    const [q, qScale] = decimalRatio(removeNoise(line.quantity, MAX_QUANTITY_DECIMALS));
    const [p, pScale] = decimalRatio(removeNoise(line.unitPrice, PRICE_NOISE_PLACES));
    const [b, bScale] = decimalRatio(removeNoise(base, MAX_QUANTITY_DECIMALS));
    const denominator = qScale * pScale * b;
    const numerator = q * p * bScale * 100n + (toCents(charges) - toCents(allowances)) * denominator;
    return fromCents(denominator < 0n
      ? roundedRatio(-numerator, -denominator)
      : roundedRatio(numerator, denominator));
  }
  return fromCents(toCents(round2(net)));
}

/** Σ BT-92 or Σ BT-99 over the document level entries, each rounded first. */
function sumDocumentAllowanceCharges(
  entries: DocumentAllowanceCharge[] | undefined,
): number {
  if (!entries || entries.length === 0) return 0;
  let sum = 0n;
  for (const entry of entries) {
    const amount = entry?.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount)) continue;
    sum += toCents(amount);
  }
  return fromCents(sum);
}

/** The (category, rate) pair a line or a document allowance/charge belongs to. */
const groupKey = (category: VatCategory, rate: number | undefined): string =>
  `${category}|${rate ?? ""}`;

/**
 * Compute BG-22 document totals and the BG-23 VAT breakdown.
 *
 * Arithmetic, in the order the BR-CO rules require it:
 *   BT-131 per line, rounded to 2dp, net of BG-27 allowances and BG-28 charges
 *   BT-106 = Σ BT-131                                       (BR-CO-10)
 *   BT-107 = Σ BT-92  (document allowances)                 (BR-CO-11)
 *   BT-108 = Σ BT-99  (document charges)                    (BR-CO-12)
 *   BT-109 = BT-106 − BT-107 + BT-108                       (BR-CO-13)
 *   BT-116 per (category, rate) = Σ BT-131 − Σ BT-92 + Σ BT-99 in that group
 *                                                           (BR-S-08 and siblings)
 *   BT-117 = round2(BT-116 x BT-119 / 100)                  (BR-CO-17)
 *   BT-110 = Σ BT-117                                       (BR-CO-14)
 *   BT-112 = BT-109 + BT-110                                (BR-CO-15)
 *   BT-115 = BT-112 − BT-113 + BT-114                       (BR-CO-16)
 *
 * A document allowance and a document charge in the same (category, rate) group
 * net against each other inside BT-116; they do *not* cancel in BT-107/BT-108,
 * which stay separate sums. That asymmetry is deliberate in the standard: the
 * two totals are disclosures, the breakdown is the tax base.
 */
export function computeTotals(inv: InvoiceInput): InvoiceTotals {
  const lineNetAmounts = inv.lines.map(lineNetAmount);

  const lineExtensionAmount = sumAmounts(lineNetAmounts);
  const allowanceTotalAmount = sumDocumentAllowanceCharges(inv.allowances);
  const chargeTotalAmount = sumDocumentAllowanceCharges(inv.charges);
  const taxExclusiveAmount = sumAmounts([
    lineExtensionAmount,
    -allowanceTotalAmount,
    chargeTotalAmount,
  ]);

  // Group by (category, rate). Insertion order is preserved, and lines are
  // visited before document allowances and charges, so the breakdown comes out
  // in the order the categories first appear on the invoice.
  const groups = new Map<
    string,
    { category: VatCategory; rate?: number; taxable: bigint }
  >();
  const add = (category: VatCategory, rate: number | undefined, amount: number) => {
    const key = groupKey(category, rate);
    const existing = groups.get(key);
    if (existing) existing.taxable += toCents(amount);
    else groups.set(key, { category, rate, taxable: toCents(amount) });
  };

  for (const [index, line] of inv.lines.entries()) {
    add(line.vatCategory, effectiveRate(line), lineNetAmounts[index] ?? 0);
  }
  for (const entry of inv.allowances ?? []) {
    if (!entry) continue;
    const amount = typeof entry.amount === "number" && Number.isFinite(entry.amount)
      ? round2(entry.amount)
      : 0;
    add(entry.vatCategory, effectiveAllowanceChargeRate(entry), -amount);
  }
  for (const entry of inv.charges ?? []) {
    if (!entry) continue;
    const amount = typeof entry.amount === "number" && Number.isFinite(entry.amount)
      ? round2(entry.amount)
      : 0;
    add(entry.vatCategory, effectiveAllowanceChargeRate(entry), amount);
  }

  const wholeUnits = ZERO_DECIMAL_CURRENCIES.has(String(inv.currency ?? "").trim().toUpperCase());
  const subtotals: TaxSubtotal[] = [...groups.values()].map((group) => {
    // The rate is normalised to VAT_RATE_DECIMALS (2), so rate x 100 is an
    // integer and taxable x rate / 100 is one exact ratio over 10,000 (in
    // cents), or over 1,000,000 (in whole units, then back to cents).
    const rate = toCents(group.rate ?? 0);
    const taxAmount = fromCents(
      wholeUnits
        ? roundedRatio(group.taxable * rate, 1_000_000n) * 100n
        : roundedRatio(group.taxable * rate, 10_000n),
    );
    const reason =
      inv.vatExemptionReasons?.[group.category] ??
      DEFAULT_EXEMPTION_REASONS[group.category];
    const reasonCode = inv.vatExemptionReasonCodes?.[group.category];
    const subtotal: TaxSubtotal = {
      category: group.category,
      taxableAmount: fromCents(group.taxable),
      taxAmount,
    };
    if (group.rate !== undefined) subtotal.rate = group.rate;
    // BR-S-10, BR-Z-10, BR-AF-10 and BR-AG-10 forbid an exemption reason on
    // the breakdowns for S, Z, L and M — the four categories where tax is
    // actually charged (or, for Z, charged at nothing), and so nothing is
    // exempt and there is nothing to explain.
    if (!REASON_FORBIDDEN_CATEGORIES.includes(group.category)) {
      if (reason) subtotal.exemptionReason = reason;
      if (reasonCode) subtotal.exemptionReasonCode = reasonCode;
    }
    return subtotal;
  });

  const taxAmount = sumAmounts(subtotals.map((subtotal) => subtotal.taxAmount));
  const taxInclusiveAmount = sumAmounts([taxExclusiveAmount, taxAmount]);

  const paidAmount =
    typeof inv.paidAmount === "number" && Number.isFinite(inv.paidAmount)
      ? round2(inv.paidAmount)
      : 0;
  const roundingAmount =
    typeof inv.roundingAmount === "number" && Number.isFinite(inv.roundingAmount)
      ? round2(inv.roundingAmount)
      : 0;
  const payableAmount = sumAmounts([
    taxInclusiveAmount,
    -paidAmount,
    roundingAmount,
  ]);

  return {
    lineNetAmounts,
    lineExtensionAmount,
    allowanceTotalAmount,
    chargeTotalAmount,
    taxExclusiveAmount,
    taxAmount,
    taxInclusiveAmount,
    paidAmount,
    roundingAmount,
    payableAmount,
    subtotals,
  };
}
