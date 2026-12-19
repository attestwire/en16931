import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./index.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/xrechnung-${name}.xml`, import.meta.url), "utf8");
const bis = (doc: string) =>
  doc.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const errors = (xml: string) => validate(xml).errors.map(f => f.rule);

describe("Currency in received XML", () => {
  for (const kind of ["minimal", "credit-note"]) {
    const ubl = fixture("ubl-" + kind);
    const cii = fixture("cii-" + kind);
    it("checks each UBL " + kind + " amount against ISO 4217", () => {
      const bad = ubl.replace('<cbc:PriceAmount currencyID="EUR"', '<cbc:PriceAmount currencyID="QQQ"');
      const issue = validate(bad).errors.find(f => f.rule === "BR-CL-03");
      expect(issue?.location?.path).toContain("PriceAmount");
      expect(errors(bad)).not.toContain("BR-CL-04");
      expect(errors(bad.replace('"QQQ"', '" EUR "'))).not.toContain("BR-CL-03");
      expect(errors(bad.replace('"QQQ"', '"EUR USD"'))).toContain("BR-CL-03");
    });
    it("keeps the original VAT currency for UBL " + kind + " in both modes", () => {
      const xml = ubl.replace('<cbc:TaxAmount currencyID="EUR"', '<cbc:TaxAmount currencyID="eUr"');
      for (const mode of ["strict", "kosit"] as const)
        expect(validate(xml, { mode }).errors.map(f => f.rule)).toEqual(expect.arrayContaining(["BR-CO-15", "BR-CL-03"]));
    });
    it("checks currency on the CII " + kind + " tax amount when present", () => {
      expect(errors(cii.replace('currencyID="EUR"', 'currencyID="eur"'))).toContain("BR-CL-03");
      expect(errors(cii.replace(' currencyID="EUR"', ''))).not.toContain("BR-CL-03");
    });
    it("distinguishes invalid document currency from amount currency in " + kind, () => {
      for (const doc of [ubl, cii]) {
        const xml = doc.replace(">EUR<", ">eur<");
        expect(errors(xml)).toContain("BR-CL-04");
        expect(errors(xml)).not.toContain("BR-CL-03");
      }
    });
  }
});

describe("Peppol CII process type codes", () => {
  const sample = fixture("cii-minimal");
  const type = (code: string) => bis(sample.replace(">380<", ">" + code + "<"));
  it("explains the CII profile mismatch without telling self-billers to change their code", () => {
    const issue = validate(type("389")).errors.find(f => f.rule === "PEPPOL-EN16931-P0100");
    expect(issue?.message).toContain("namespace");
    expect(issue?.location?.path).toContain("TypeCode");
    expect(issue?.fix).toContain("self-billing");
    expect(errors(sample.replace(">380<", ">389<"))).not.toContain("PEPPOL-EN16931-P0100");
  });
  it("uses a single CII code list for invoice and credit note codes", () => {
    for (const code of ["81", "83", "380", "381", "396", "532"])
      expect(errors(type(code)).filter(id => id.startsWith("PEPPOL-EN16931-P010"))).toEqual([]);
    expect(errors(type("261"))).toContain("PEPPOL-EN16931-P0100");
    expect(errors(type("261"))).not.toContain("PEPPOL-EN16931-P0101");
  });
});
