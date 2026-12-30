// KoSIT 1.6.3 with XRechnung 3.0.2 uses a few untyped XPath sums.
// Their binary rounding is ONLY for estimating a receiver's response.
// Never use any value here for invoice arithmetic or suggested corrections.
import type { ExactTotals } from "./exact-document.js";
import type { BusinessTerm } from "./types.js";

type Breakdown = { base: string; amount: string; rate: string; category: string; group: string };
type Difference = { rule: string; field: BusinessTerm };
const cents = (money: string) => BigInt(money.replace(".", ""));
const sum = (items: string[]) => items.reduce((s, text) => s + Number(text), 0);

// In xs:decimal(sum(untyped)) and xs:decimal(untyped +/- 1), XPath
// evaluates the binary64 operation first. Decode its exact value as
// rational cents so the next decimal operation cannot round it again.
function binaryCents(value: number): [bigint, bigint] {
  if (Number.isInteger(value)) return [BigInt(value) * 100n, 1n];
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, Math.abs(value));
  const hi = bits.getUint32(0);
  const exponent = hi >>> 20;
  const fraction = (BigInt(hi & 0xfffff) << 32n) | BigInt(bits.getUint32(4));
  const mantissa = exponent === 0 ? fraction : (1n << 52n) + fraction;
  // A noninteger has a negative binary exponent after accounting for the
  // 52 stored fraction bits. Subnormals use the smallest normal exponent.
  return [mantissa * (value < 0 ? -100n : 100n), 1n << BigInt(1075 - Math.max(1, exponent))];
}

function lineTotal(lines: string[]): bigint {
  const [n, d] = binaryCents(sum(lines));
  const magnitude = n < 0n ? -n : n;
  // XPath round ties toward positive infinity, including negative sums.
  const up = n < 0n ? 2n * (magnitude % d) > d : 2n * (magnitude % d) >= d;
  return (n < 0n ? -1n : 1n) * (magnitude / d + (up ? 1n : 0n));
}

function standardBaseMatches(tax: Breakdown): boolean {
  const base = Number(tax.base);
  const group = cents(tax.group);
  const [lo, dl] = binaryCents(base - 1);
  const [hi, dh] = binaryCents(base + 1);
  return lo < group * dl && group * dh < hi;
}

function standardTaxMatches(tax: Breakdown): boolean {
  const expected = Math.round(Math.abs(Number(tax.base)) * Number(tax.rate)) / 100;
  const absolute = cents(tax.amount.replace(/^-/, ""));
  // CII adds and subtracts one whole unit as decimal before conversion.
  return Number(String(absolute - 100n) + "e-2") < expected &&
    Number(String(absolute + 100n) + "e-2") > expected;
}

// The source reader supplies bounded, canonical money strings in cents
// notation (two fractional digits) and a validated decimal percentage.
export function wideEstimate(
  lines: string[], taxes: Breakdown[], allowances: string[], charges: string[],
  totals: ExactTotals, cii: boolean,
): Difference[] {
  const out: Difference[] = [];
  if (!cii) {
    // EN16931-UBL-validation.xsl BR-S-08 casts after +/- 1.
    if (taxes.some(t => t.category === "S" && !standardBaseMatches(t)))
      out.push({rule:"BR-S-08", field:"BT-116"});
    return out;
  }
  // EN16931-CII-validation.xsl uses two successive multiplications for
  // header adjustments and VAT, and one multiplication for BR-DEC-13.
  const roundedSum = (values: string[]) => Math.round(sum(values) * 10 * 10) / 100;
  if (lineTotal(lines) !== cents(totals.lineExtensionAmount))
    out.push({rule:"BR-CO-10", field:"BT-106"});
  if (roundedSum(allowances) !== Number(totals.allowanceTotalAmount))
    out.push({rule:"BR-CO-11", field:"BT-107"});
  if (roundedSum(charges) !== Number(totals.chargeTotalAmount))
    out.push({rule:"BR-CO-12", field:"BT-108"});
  const declared = Number(totals.taxAmount);
  if (roundedSum(taxes.map(t => t.amount)) !== declared)
    out.push({rule:"BR-CO-14", field:"BT-110"});
  if (Math.round(declared * 100) / 100 !== declared)
    out.push({rule:"BR-DEC-13", field:"BT-110"});
  if (taxes.some(t => t.category === "S" && !standardTaxMatches(t)))
    out.push({rule:"BR-S-09", field:"BT-117"});
  return out;
}
