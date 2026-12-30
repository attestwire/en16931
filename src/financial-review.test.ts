import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate } from "./validate.js";

for (const syntax of ["ubl", "cii"]) {
  const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  it(`${syntax} does not propagate suspect VAT into an amount correction`, () => {
    const result = validate(xml.replace(">285.00<", ">-285.00<"));
    expect(result.errors.find(e => e.rule === "BR-CO-14")?.fix).toContain("sign");
    expect(result.warnings.some(w => w.rule === "ATW-VAT-SIGN")).toBe(true);
    expect(result.errors.some(e => e.correction)).toBe(false);
  });
}
it("normalizes currency whitespace before checking signs", () => {
  const xml = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url), "utf8");
  expect(validate(xml.replace('currencyID="EUR">285.00<', 'currencyID=" EUR ">-285.00<'))
    .warnings.some(w => w.rule === "ATW-VAT-SIGN")).toBe(true);
});

it("never describes a foreign deposit as a difference in the invoice currency", () => {
  const xml = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url), "utf8")
    .replace("<cbc:PayableAmount", '<cbc:PrepaidAmount currencyID="USD">400.00</cbc:PrepaidAmount><cbc:PayableAmount');
  const result = validate(xml);
  expect(result.warnings.some(f => f.rule === "ATW-CURRENCY-MISMATCH")).toBe(true);
  const balance = result.errors.find(f => f.rule === "BR-CO-16");
  expect(balance?.message).toContain("currency conflict");
  expect(JSON.stringify(balance)).not.toMatch(/1491\.79|400\.00 EUR/);
  expect(balance?.correction).toBeUndefined();
});
