import { expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate } from "./index.js";
import { clean, cleanLine } from "./testkit.js";
import { toCents, formatAmount, sumAmounts, AmountRangeError } from "./totals.js";

it("keeps each cent distinct through the last fully representable binary interval", () => {
  for (const end of [10n ** 14n, 10n ** 15n, (1n << 45n) * 100n, (1n << 46n) * 100n]) {
    for (let c = end - 150n; c < end; c++) for (const sign of [1n, -1n]) {
      const decimal = (sign < 0 ? "-" : "") + c / 100n + "." + String(c % 100n).padStart(2, "0");
      expect(toCents(Number(decimal))).toBe(sign * c);
      expect(formatAmount(Number(decimal))).toBe(decimal);
    }
  }
  for (const sign of [1, -1]) {
    expect(() => toCents(sign * 2 ** 46)).toThrow(AmountRangeError);
    expect(sumAmounts([sign * 70368744177663.99, -sign * 70368744177663.98])).toBe(sign * 0.01);
  }
});

for (const [profile, generate] of [["xrechnung-ubl", generateXRechnungUBL], ["xrechnung-cii", generateCii]] as const) {
  it(profile + " chains adjusted totals exactly and identifies a one-cent error", () => {
    const adjustment = (amount: number) => ({amount, reason:"Handling", vatCategory:"S" as const, vatRate:19});
    const xml = generate({
      ...clean, profile, paidAmount:13.55, roundingAmount:0.02,
      allowances:[adjustment(99.80)], charges:[adjustment(85.60)],
      lines:[35000008536445.20, 485.27, 1490.83].map((unitPrice, i)=>cleanLine({id:String(i+1), quantity:1, unitPrice})),
    });
    expect(xml).toContain(">41650010160690.92<");
    expect(validate(xml).errors).toEqual([]);
    for (const [last, difference] of [["91","-0.01"],["93","0.01"]]) {
      const changed = xml.replace(">41650010160690.92<", ">41650010160690." + last + "<");
      const error = validate(changed).errors.find(e => e.rule === "BR-CO-16");
      expect(error?.correction).toMatchObject({expected:"41650010160690.92",difference});
    }
  });
}

it("tests the VAT tolerance against the exact decimal product", () => {
  const xml = generateXRechnungUBL({
    ...clean, lines:[cleanLine({quantity:1, unitPrice:1000000000000.13})],
  });
  expect(validate(xml).errors).toEqual([]);
  const check = (tax: string) => validate(xml.replaceAll(">190000000000.02<", ">" + tax + "<"))
    .errors.filter(e => e.rule === "BR-CO-17" || e.rule === "BR-S-09");
  expect(check("190000000001.01")).toEqual([]);
  const errors = check("190000000001.02");
  expect(errors.map(e=>e.rule).sort()).toEqual(["BR-CO-17","BR-S-09"]);
  for (const e of errors) expect(e.correction?.expected).toBe("190000000000.02");
});

it("explains CII receiver rounding without recommending an incorrect sum", () => {
  const xml = generateCii({...clean, profile:"xrechnung-cii", lines:[
    cleanLine({id:"1",quantity:-1,unitPrice:50000000000000.02}),
    cleanLine({id:"2",quantity:1,unitPrice:99.80}),
  ]});
  const strict = validate(xml,{mode:"strict"});
  expect(strict.valid).toBe(true);
  expect(strict.verdicts).toMatchObject({strictValid:true,kositAccepted:false});
  const receiver = validate(xml,{mode:"kosit"});
  expect(receiver.valid).toBe(false);
  expect(receiver.errors.find(e=>e.rule==="BR-CO-10")?.fix).toContain("Keep the exact total");
  expect(receiver.errors.find(e=>e.rule==="BR-CO-10")?.correction).toBeUndefined();
  expect(validate(xml).valid).toBe(true);
});

it("does not describe the rounded sum of malformed subcent amounts as exact", () => {
  const xml = generateCii({...clean, profile:"xrechnung-cii", lines:[
    cleanLine({id:"1",quantity:1,unitPrice:1500}),
    cleanLine({id:"2",quantity:1,unitPrice:99.80}),
  ]}).replaceAll(">1500.00<", ">1500.004<").replaceAll(">99.80<", ">99.804<");
  const result = validate(xml, {mode:"kosit"});
  expect(result.errors.some(e=>e.rule==="BR-DEC-23")).toBe(true);
  expect(result.verdicts?.explanation).not.toContain("Keep the exact total");
});
