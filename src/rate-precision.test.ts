import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate } from "./index.js";

for (const syntax of ["ubl", "cii"]) {
  const fixture = (name: string) => readFileSync(
    new URL(`../fixtures/xrechnung-${syntax}-${name}.xml`, import.meta.url), "utf8");
  const mismatch = (xml: string) => validate(xml).errors.some(e => e.rule === "BR-S-08");
  it(`compares ${syntax} VAT rates as decimals even when they round to the same double`, () => {
    const [a,b,c] = fixture("minimal").split(">19.00<");
    const invoice = (x: string, y: string) => `${a}>${x}<${b}>${y}<${c}`;
    const precise = "19.00000000000000001";
    expect(mismatch(invoice(precise, "19"))).toBe(true);
    expect(mismatch(invoice("19", precise))).toBe(true);
    expect(mismatch(invoice(precise, "19.00000000000000002"))).toBe(true);
    expect(mismatch(invoice(precise, "0" + precise + "0"))).toBe(false);
    expect(mismatch(invoice("019.00000000000000000", "19"))).toBe(false);
  });
  it(`matches ${syntax} adjustments and lines at the same exact rate`, () => {
    const xml = fixture("discount").replaceAll(">19.00<", ">19.00000000000000001<");
    expect(mismatch(xml)).toBe(false);
    const group = syntax === "ubl" ? "cac:AllowanceCharge" : "ram:SpecifiedTradeAllowanceCharge";
    const index = xml.indexOf("<" + group + ">");
    expect(index).toBeGreaterThan(0);
    expect(mismatch(xml.slice(0,index) + xml.slice(index).replace(">19.00000000000000001<", ">19<"))).toBe(true);
  });
}
