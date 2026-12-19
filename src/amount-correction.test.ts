import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate, validateInput } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

const fixture = (syntax: string, name = "minimal") =>
  readFileSync(new URL(`../fixtures/xrechnung-${syntax}-${name}.xml`, import.meta.url), "utf8");

for (const syntax of ["ubl", "cii"]) {
  it(`shows the payable discrepancy and clears it after rechecking ${syntax}`, () => {
    const original = fixture(syntax);
    const xml = original.replace(/1891.79(?=<\/(?:ram:Due|cbc:)PayableAmount>)/, "1891.78");
    const finding = validate(xml).errors.find(e => e.rule === "BR-CO-16");
    expect(finding?.correction).toEqual({
      bt: "BT-115", currency: "EUR", reviewRequired: true,
      actual: "1891.78", expected: "1891.79", difference: "-0.01",
    });
    expect(finding?.fix).not.toContain("drop");
    expect(validate(original).errors).toEqual([]);
  });

  it(`preserves the source adjustment and its position in ${syntax}`, () => {
    const xml = fixture(syntax, "discount").replace(">53.10<", ">54.10<");
    const finding = validate(xml).errors.find(e => e.rule === "PEPPOL-EN16931-R040");
    expect(finding?.correction).toMatchObject({bt: "BT-92", actual: "54.10", expected: "53.10", difference: "1.00"});
    expect(finding?.location?.exact).toBe(true);
  });
}

it("uses stated summands for chained totals including a deposit and negative rounding", () => {
  const result = validateInput({...clean, paidAmount: 100, roundingAmount: -0.02,
    declaredTotals: {taxInclusiveAmount: 520, payableAmount: 420}});
  expect(result.errors.find(e => e.rule === "BR-CO-16")?.correction)
    .toMatchObject({actual: "420.00", expected: "419.98", difference: "0.02"});
});

it("preserves prices below one cent and points to a specific line", () => {
  const result = validateInput({...clean, profile: "peppol-bis-3",
    lines: [cleanLine(), cleanLine({id:"2", unitPrice: 0.10021, priceDiscount: 0.2, grossUnitPrice: 0.30022})]});
  expect(result.errors.find(e => e.rule === "PEPPOL-EN16931-R046")?.correction)
    .toMatchObject({bt:"BT-146", actual:"0.10021", expected:"0.10022", difference:"-0.00001", index:1});
});

it("reports independent line, total and VAT calculations", () => {
  const result = validateInput({...clean, profile: "peppol-bis-3", lines:[cleanLine()],
    declaredTotals: {lineNetAmounts:[1400], lineExtensionAmount:1499, taxAmount:270,
      subtotals:[{category:"S", rate:19, taxableAmount:1300, taxAmount:250}]}});
  const corrections = result.errors.map(e => e.correction);
  for (const [bt,actual,expected] of [
    ["BT-131","1400.00","1500.00"], ["BT-106","1499.00","1400.00"],
    ["BT-110","270.00","250.00"], ["BT-116","1300.00","1400.00"], ["BT-117","250.00","247.00"],
  ]) expect(corrections).toContainEqual(expect.objectContaining({bt,actual,expected}));
});

it("never suggests replacing unreadable values, missing totals or invalid currency", () => {
  for (const payableAmount of [undefined, NaN, Infinity, 9.999]) {
    const result = validateInput({...clean, declaredTotals: {payableAmount}});
    expect(result.errors.some(e => e.correction)).toBe(false);
  }
  const result = validateInput({...clean, currency:"", declaredTotals:{payableAmount:1}});
  expect(result.errors.some(e => e.correction)).toBe(false);
});

it("withholds a numeric comparison across different currencies", () => {
  const xml = fixture("ubl").replace('PayableAmount currencyID="EUR">1891.79', 'PayableAmount currencyID="USD">1900.00');
  const result = validate(xml);
  expect(result.errors.map(e => e.rule)).toContain("BR-CO-16");
  expect(result.errors.some(e => e.correction)).toBe(false);
});

it("keeps signed deltas exact over a sweep of prepayments and rounding adjustments", () => {
  for (const cents of [-10001, -101, -1, 1, 101, 10001]) {
    for (const rounding of [-5, 0, 5]) {
      const amount = 10000 - 12000 + rounding;
      const result = validateInput({...clean, paidAmount:120, roundingAmount:rounding / 100,
        declaredTotals: {taxInclusiveAmount:100, payableAmount:(amount + cents) / 100}});
      const correction = result.errors.find(e => e.rule === "BR-CO-16")?.correction;
      expect(correction?.expected).toBe((amount / 100).toFixed(2));
      expect(correction?.difference).toBe((cents / 100).toFixed(2));
    }
  }
});

it("does not suggest a payable figure after missing, duplicated or imprecise XML operands", () => {
  const xml = fixture("ubl").replace("1891.79</cbc:Payable", "1791.79</cbc:Payable");
  for (const changed of [
    xml.replace(/<cbc:TaxInclusiveAmount.*?Amount>/, ""),
    xml.replace(/<cbc:CustomizationID>.*?<\/cbc:CustomizationID>/, "<cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID>")
      .replace("<cbc:PayableAmount", '<cbc:PrepaidAmount currencyID="EUR">20</cbc:PrepaidAmount>'.repeat(2) + "<cbc:PayableAmount"),
    xml.replace("1891.79</cbc:TaxInclusive", "1891.795</cbc:TaxInclusive"),
    xml.replace("<cbc:PayableAmount", '<cbc:PrepaidAmount currencyID="EUR">20</cbc:PrepaidAmount>'.repeat(2) + "<cbc:PayableAmount"),
    xml.replace("<cbc:PayableAmount", '<cbc:PrepaidAmount currencyID="EUR">bad</cbc:PrepaidAmount><cbc:PayableAmount'),
  ]) {
    const result = validate(changed);
    expect(result.errors.some(e => e.rule === "BR-CO-16")).toBe(true);
    expect(result.errors.some(e => e.correction)).toBe(false);
    expect(result.errors.find(e => e.rule === "BR-CO-16")?.example).toBeUndefined();
  }
});

it("withholds comparisons when a JSON summand is absent, nonfinite or overprecise", () => {
  for (const changes of [
    {paidAmount: NaN}, {paidAmount: 123.456}, {roundingAmount: 0.006}, {roundingAmount: Infinity},
    {declaredTotals: {payableAmount: 1234, taxInclusiveAmount: 1891.796}},
    {declaredTotals: {payableAmount: 1234, lineNetAmounts: [undefined, 10]}},
  ]) {
    const result = validateInput({...clean, declaredTotals: {payableAmount: 1234}, ...changes});
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.correction)).toBe(false);
  }
});

it("previews VAT changes once per rate and preserves a separately booked currency",()=>{
  const changed=fixture("ubl").replace(">285.00<",">286.00<").replace(">6.99<",">8.99<")
    .replace(">291.99<",">294.99<").replaceAll(">1891.79<",">1894.79<");
  const dual=changed.replace("</cbc:DocumentCurrencyCode>",'</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>USD</cbc:TaxCurrencyCode>')
    .replace("</cac:TaxTotal>",'</cac:TaxTotal><cac:TaxTotal><cbc:TaxAmount currencyID="USD">323.10</cbc:TaxAmount></cac:TaxTotal>');
  for(const sample of [changed,dual]){
    const errors=validate(sample).errors;
    expect(errors.length).toBeGreaterThanOrEqual(2);
    for(const f of errors){
      expect(f.location?.exact).toBe(true);
      expect(f.correction?.totalsIfConfirmed).toEqual({vat:"291.99",includingVat:"1891.79",due:"1891.79"});
    }
  }
  expect(validate(dual.replace('currencyID="USD"','currencyID="GBP"')).errors.some(f=>f.correction)).toBe(false);
});

it("does not suggest a second change to compensate for a disputed total",()=>{
  const errors=validate(fixture("ubl").replace(">1891.79<",">1894.79<")).errors;
  const due=errors.find(f=>f.rule==="BR-CO-16");
  expect(due?.correction?.recheckAfter).toEqual(["BT-112"]);
  expect(due?.example).toBeUndefined();
  expect(errors.some(f=>f.correction?.totalsIfConfirmed)).toBe(false);
});

it("previews redistributed bases only when net stays fixed and VAT is exact",()=>{
  const shifted=fixture("ubl").replace(">1500.00</cbc:TaxableAmount>",">1490.00</cbc:TaxableAmount>")
    .replace(">99.80</cbc:TaxableAmount>",">109.80</cbc:TaxableAmount>");
  // The correct second group would need rounding. Avoid a proposed amount.
  expect(validate(shifted).errors.some(f=>f.correction?.totalsIfConfirmed)).toBe(false);
  const exact=shifted.replaceAll(">99.80<",">100.00<").replace(">109.80<",">110.00<")
    .replace(">24.95<",">25.00<").replaceAll(">1599.80<",">1600.00<")
    .replace(">285.00<",">283.10<").replace(">6.99<",">7.70<")
    .replace(">291.99<",">290.80<").replaceAll(">1891.79<",">1890.80<");
  const issues=validate(exact).errors;
  expect(issues.map(e=>e.correction?.groupVatIfConfirmed)).toEqual(["285.00","7.00"]);
  expect(issues[0]?.correction?.totalsIfConfirmed).toEqual({vat:"292.00",includingVat:"1892.00",due:"1892.00"});
  expect(validate(exact.replace(">110.00<",">111.00<")).errors.some(f=>f.correction?.totalsIfConfirmed)).toBe(false);
});
