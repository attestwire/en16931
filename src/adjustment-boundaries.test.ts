import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { clean, cleanLine } from "./testkit.js";
import { validate, validateInput, generateXRechnungUBL, generateCii } from "./index.js";
import { adjustmentMatches } from "./line-arithmetic.js";

const fixture = (syntax: string) =>
  readFileSync(new URL(`../fixtures/xrechnung-${syntax}-discount.xml`, import.meta.url), "utf8");
const peppol = (xml: string) => xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const ids = (xml: string) => validate(xml).errors.map(e => e.rule);
const cii = fixture("cii");
const r040 = "PEPPOL-EN16931-R040";

for (const syntax of ["ubl", "cii"]) {
  it("compares the exact unrounded percentage product in " + syntax, () => {
    const rate = syntax === "ubl" ? "cbc:MultiplierFactorNumeric" : "ram:CalculationPercent";
    const basis = syntax === "ubl" ? "cbc:BaseAmount" : "ram:BasisAmount";
    const amount = syntax === "ubl" ? "cbc:Amount" : "ram:ActualAmount";
    const xml = peppol(fixture(syntax))
      .replace(`>3.00</${rate}>`, `>100</${rate}>`)
      .replace(`>53.10</${amount}>`, `>100.29</${amount}>`);
    for (const delta of [-201, -200, -199, 0, 199, 200, 201]) {
      const base = ((1002900 + delta) / 10000).toFixed(4);
      const test = xml.replace(`>1770.00</${basis}>`, `>${base}</${basis}>`);
      expect(ids(test).includes(r040)).toBe(Math.abs(delta) > 200);
      expect(ids(test.replaceAll("EUR", "HUF")).includes(r040)).toBe(Math.abs(delta) > 200);
    }
  });
}

it("widens the adjustment tolerance only for XRechnung HUF", () => {
  for (const base of ["99.79", "100.79"]) {
    expect(adjustmentMatches("100.29", base, "100", true)).toBe(true);
    expect(adjustmentMatches("100.29", base, "100", false)).toBe(false);
  }
  expect(adjustmentMatches("100.29", "99.7899", "100", true)).toBe(false);
});

for (const xml of [cii, peppol(cii)]) {
  it("distinguishes omitted CII adjustment amounts from zero", () => {
    for (const [value, rule] of [["53.10","BR-31"], ["24.90","BR-36"], ["30.00","BR-41"], ["30.00","BR-43"]] as const) {
      const invoice = rule === "BR-43" ? xml.replace(">false</udt:Indicator>", ">true</udt:Indicator>") : xml;
      const field = `<ram:ActualAmount>${value}</ram:ActualAmount>`;
      expect(ids(invoice.replace(field, ""))).toContain(rule);
      expect(ids(invoice.replace(field, "<ram:ActualAmount>0.00</ram:ActualAmount>"))).not.toContain(rule);
      expect(ids(invoice.replace(field, "$&$&"))).toContain("CII-SR-473");
    }
    expect(ids(xml.replace(/<ram:ChargeIndicator>[\s\S]*?<\/ram:ChargeIndicator>/, ""))).toContain("CII-SR-463");
    expect(ids(xml.replace(/<ram:CategoryTradeTax>[\s\S]*?<\/ram:CategoryTradeTax>/, "$&$&"))).toContain("CII-SR-472");
  });

  it("allows one header VAT point date and one distinct VAT date code", () => {
    const pos = xml.indexOf("<ram:ApplicableHeaderTradeSettlement>");
    const add = (...fields: string[]) => xml.slice(0,pos) + xml.slice(pos)
      .replace(/<ram:RateApplicablePercent>/g, tag => (fields.shift() ?? "") + tag);
    const date = '<ram:TaxPointDate><udt:DateString format="102">20260401</udt:DateString></ram:TaxPointDate>';
    const code = "<ram:DueDateTypeCode>5</ram:DueDateTypeCode>";
    expect(ids(add("",date))).not.toContain("CII-SR-461");
    expect(ids(add(date,date))).toContain("CII-SR-461");
    expect(ids(add(code,code))).not.toContain("CII-SR-462");
    expect(ids(add(code,code.replace(">5<", ">29<")))).toContain("CII-SR-462");
  });
}

it("preserves a 1.234% adjustment on 10000 through preflight and both XML formats", () => {
  const adjustment = { baseAmount:10000, percentage:1.234, amount:123.4, reason:"Volume adjustment" };
  for (const group of ["allowances", "charges"] as const) {
    for (const line of [true, false]) {
      const invoice = {
        ...clean, profile:"peppol-bis-3" as const, dueDate:"2026-09-08",
        lines:[cleanLine({quantity:1, unitPrice:10000, ...(line ? {[group]:[adjustment]} : {})})],
        ...(line ? {} : {[group]:[{...adjustment, vatCategory:"S" as const, vatRate:19}]}),
      };
      expect(validateInput(invoice).errors).toEqual([]);
      for (const xml of [generateXRechnungUBL(invoice),generateCii(invoice)]) {
        expect(xml).toContain(">1.234<");
        expect(xml).toContain(">123.40<");
        expect(ids(xml)).toEqual([]);
        expect(ids(xml.replace(">1.234<", ">1.23<"))).toContain(r040);
      }
    }
  }
});
