import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./index.js";

const fixture = (syntax: string) =>
  readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
const peppol = (xml: string) =>
  xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const ubl = fixture("ubl");
const cii = fixture("cii");
const codes = (xml: string) => validate(xml).errors.map(e => e.rule);

describe("declared payments and rounding", () => {
  for (const syntax of ["ubl", "cii"]) {
    const isCii = syntax === "cii";
    for (const profile of ["XRechnung", "Peppol"]) {
      const xml = profile === "XRechnung" ? fixture(syntax) : peppol(fixture(syntax));
      for (const [term, id, tag, before] of [
        ["BT-113", "BR-DEC-16", isCii ? "TotalPrepaidAmount" : "PrepaidAmount", "DuePayableAmount"],
        ["BT-114", "BR-DEC-17", isCii ? "RoundingAmount" : "PayableRoundingAmount", "GrandTotalAmount"],
      ] as const) {
        const withAmount = (amount: string) => isCii
          ? xml.replace(`<ram:${before}>`, `<ram:${tag}>${amount}</ram:${tag}>$&`)
          : xml.replace("<cbc:PayableAmount ", `<cbc:${tag} currencyID="EUR">${amount}</cbc:${tag}>$&`);
        it(`${profile} ${syntax} ${term} checks the original fractional digits exactly once`, () => {
          for (const value of ["0", "+0.00", "-0.00", " 0.00"]) {
            expect(codes(withAmount(value)), value).toEqual([]);
          }
          for (const value of ["0.000", "0.001", "0.00 "]) {
            const errors = codes(withAmount(value));
            expect(errors.filter(rule => rule === id), value).toEqual([id]);
            expect(errors.includes("UBL-DT-01"), value).toBe(!isCii);
          }
        });
        it(`${profile} ${syntax} ${term} distinguishes malformed declarations from omitted amounts`, () => {
          expect(codes(xml)).toEqual([]);
          for (const value of ["", " ", "1e2", "12,2"]) {
            const errors = validate(withAmount(value)).errors;
            expect(errors.find(e => e.rule === "ATW-DECLARED-TOTAL-NOT-A-NUMBER")?.field, value).toBe(term);
          }
        });
      }
    }
  }
});

describe("syntax-specific VAT precision", () => {
  const secondCii = cii.replace("<ram:InvoiceCurrencyCode>", "<ram:TaxCurrencyCode>SEK</ram:TaxCurrencyCode>$&")
    .replace("</ram:TaxTotalAmount>", '$&<ram:TaxTotalAmount currencyID="SEK">3333.00</ram:TaxTotalAmount>');
  const secondUbl = ubl.replace("</cbc:DocumentCurrencyCode>", "$&<cbc:TaxCurrencyCode>SEK</cbc:TaxCurrencyCode>")
    .replace("</cac:TaxTotal>", '$&<cac:TaxTotal><cbc:TaxAmount currencyID="SEK">3333.00</cbc:TaxAmount></cac:TaxTotal>');
  for (const [term, id, amount, c, u] of [
    ["BT-110", "BR-DEC-13", "291.99", cii, ubl],
    ["BT-111", "BR-DEC-15", "3333.00", secondCii, secondUbl],
  ] as const) {
    it(`${term} allows insignificant zeroes only in CII and rejects fractions of a cent`, () => {
      for (const suffix of ["0", " "]) {
        expect(codes(c.replace(`>${amount}<`, `>${amount}${suffix}<`))).toEqual([]);
        expect(codes(u.replace(`>${amount}<`, `>${amount}${suffix}<`))).toContain("UBL-DT-01");
      }
      expect(codes(c.replace(`>${amount}<`, `>${amount}1<`))).toContain(id);
    });
  }
  it("exempts unit prices and adjustments inside Price, including the base amount", () => {
    const price = ubl.replace(">150.00</cbc:PriceAmount>", ">150.000</cbc:PriceAmount>");
    expect(codes(price)).toEqual([]);
    const adjustment = '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>' +
      '<cbc:Amount currencyID="EUR">0.123</cbc:Amount><cbc:BaseAmount currencyID="EUR">150.123</cbc:BaseAmount></cac:AllowanceCharge>';
    expect(codes(price.replace("</cac:Price>", adjustment + "$&"))).not.toContain("UBL-DT-01");
    expect(codes(price.replace("<cac:TaxTotal>", adjustment + "$&"))).toContain("UBL-DT-01");
  });
});

describe("Peppol document notes", () => {
  const rule = "PEPPOL-EN16931-R002";
  it("CII permits one plain note, while XRechnung allows repeated notes and subject codes", () => {
    const note = "<ram:IncludedNote><ram:Content>Delivery</ram:Content></ram:IncludedNote>";
    const coded = note.replace("</ram:IncludedNote>", "<ram:SubjectCode>AAI</ram:SubjectCode>$&");
    const add = (xml: string, content: string) => xml.replace("</rsm:ExchangedDocument>", content + "$&");
    expect(codes(add(peppol(cii), note))).toEqual([]);
    expect(codes(add(peppol(cii), note + note))).toContain(rule);
    expect(codes(add(peppol(cii), coded))).toContain(rule);
    expect(codes(add(cii, coded + note))).toEqual([]);
  });
  it("keeps the German domestic UBL exception local to that route", () => {
    const notes = peppol(ubl).replace("<cbc:DocumentCurrencyCode>", "<cbc:Note>A</cbc:Note><cbc:Note>B</cbc:Note>$&");
    expect(codes(notes)).toEqual([]);
    expect(codes(notes.replace(">DE<", ">NL<"))).toContain(rule);
  });
});
