import { describe, expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate, validateInput } from "./index.js";
import { clean, withInvoice } from "./testkit.js";

const codes = (result: ReturnType<typeof validateInput> | ReturnType<typeof validate>) =>
  result.errors.map(e => e.rule).filter(id => id.startsWith("IT-R-")).sort();
const base = withInvoice({ profile: "peppol-bis-3",
  seller: { ...clean.seller, vatId: "IT12345678901", address: { ...clean.seller.address, countryCode: "IT" } } });
describe("Italian Peppol supplier fields", () => {
  for (const syntax of ["ubl", "cii"] as const) {
    const generate = syntax === "ubl" ? generateXRechnungUBL : generateCii;
    it(syntax + " checks street, city and postcode independently on the seller", () => {
      const xml = generate(base);
      expect(codes(validate(xml))).toEqual(["IT-R-002"]);
      const missing = xml.replace(/<(?:ram|cbc):(CityName|PostalZone|PostcodeCode)>[^<]*<\/[^>]+>/g, "");
      expect(codes(validate(missing))).toEqual(["IT-R-002","IT-R-003","IT-R-004"]);
      expect(codes(validate(generate({...base, profile: syntax === "ubl" ? "xrechnung-ubl" : "xrechnung-cii"})))).toEqual([]);
    });
    it(syntax + " mirrors the VAT country gate in preflight and generated XML", () => {
      for (const postal of ["IT","DE"]) for (const vat of ["IT","DE"]) {
        const inv = { ...base, seller: { ...base.seller, vatId: vat+"12345678901",
          address: {...base.seller.address, countryCode: postal} } };
        const active = (syntax === "cii" ? postal : vat) === "IT";
        expect(codes(validateInput(inv, { syntax }))).toEqual(active ? ["IT-R-002"] : []);
        expect(codes(validate(generate(inv)))).toEqual(active ? ["IT-R-002"] : []);
        expect(codes(validateInput(inv))).toEqual(postal === "IT" && vat === "IT" ? ["IT-R-002"] : []);
      }
    });
    it(syntax + " checks the non-VAT tax registration only when supplied", () => {
      for (const id of [undefined, "ABCDEFGHIJK", "ABC0123456789012", "abcdefghijk", "1234567890", "12345678901234567"]) {
        const inv = { ...base, seller: { ...base.seller, taxRegistrationId: id } };
        for (const r of [validateInput(inv, { syntax }),validate(generate(inv))])
          expect(codes(r).includes("IT-R-001")).toBe(!!id && !/^[A-Z0-9]{11,16}$/.test(id));
      }
    });
  }
  it("UBL falls back to the representative VAT country before the postal country", () => {
    const inv = { ...base, seller: { ...base.seller, vatId: undefined },
      taxRepresentative: { name: "Representative", address: clean.seller.address, vatId: "DE123456789" } };
    expect(codes(validateInput(inv, {syntax: "ubl"}))).toEqual([]);
    expect(codes(validate(generateXRechnungUBL(inv)))).toEqual([]);
  });
});
