import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { validate } from "./index.js";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/xrechnung-${name}.xml`, import.meta.url), "utf8");
const extension = (xml: string) => xml.replace("xrechnung_3.0", "xrechnung_3.0#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0");
const cvd = (xml: string) => xml.replace("xrechnung_3.0", "xrechnung_3.0#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9");

for (const syntax of ["ubl","cii"] as const) {
  for (const [field, rule] of [["Allowance", "BR-CO-11"], ["Charge", "BR-CO-12"]]) {
    test(syntax + " requires an explicit " + field + " total for document adjustments", () => {
      const xml = fixture(syntax+"-discount");
      const missing = xml.replace(new RegExp(`<(cbc|ram):${field}TotalAmount[^>]*>[^<]*</(cbc|ram):${field}TotalAmount>`), "");
      for (const profile of [undefined, "en16931", "peppol-bis-3"] as const) {
        expect(validate(xml, {profile}).errors.filter(e => e.rule === rule)).toHaveLength(0);
        expect(validate(missing, {profile}).errors.filter(e => e.rule === rule)).toHaveLength(1);
        expect(validate(fixture(syntax+"-minimal"), {profile}).errors.filter(e => e.rule === rule)).toHaveLength(0);
      }
    });
  }
}
test("CII requires a net amount on each line even when the header total is correct", () => {
  const xml = fixture("cii-minimal");
  const missing = xml.replace(/<ram:LineTotalAmount>[^<]*<\/ram:LineTotalAmount>/, "");
  expect(validate(missing).errors).toContainEqual(expect.objectContaining({rule:"BR-24", field:"BT-131"}));
  expect(validate(xml).errors.some(e => e.rule === "BR-24")).toBe(false);
});
test("only the Extension accepts a blank scheme on an optional party identifier", () => {
  const xml = fixture("ubl-minimal").replace("<cac:PartyName>", '<cac:PartyIdentification><cbc:ID schemeID=" ">A</cbc:ID></cac:PartyIdentification><cac:PartyName>');
  expect(validate(xml).errors.some(e => e.rule==="BR-CL-10")).toBe(true);
  expect(validate(extension(xml)).warnings.some(e => e.rule==="BR-DEX-04")).toBe(true);
  expect(validate(extension(xml)).errors.some(e => e.rule==="BR-CL-10")).toBe(false);
  expect(validate(extension(xml.replace('schemeID=" "', 'schemeID="BAD"'))).errors.some(e=>e.rule==="BR-DEX-04")).toBe(true);
  expect(validate(extension(xml.replace("<cbc:CompanyID>HRB", '<cbc:CompanyID schemeID=" ">HRB'))).errors.some(e => e.rule==="BR-DEX-05")).toBe(true);
});
test("the XRechnung Extension has no UBL credit note scenario, without affecting strict checks", () => {
  const xml = fixture("ubl-credit-note");
  const estimate = (source: string) => validate(source, {mode:"kosit"}).verdicts?.kositAccepted;
  expect(estimate(xml)).toBe(true);
  expect(estimate(extension(xml))).toBe(false);
  expect(validate(extension(xml), {mode:"kosit"}).valid).toBe(validate(extension(xml)).valid);
  expect(estimate(cvd(xml))).toBeNull();
  expect(estimate(extension(fixture("ubl-minimal")))).toBeNull();
  expect(validate(extension(xml), {mode:"kosit",profile:"en16931"}).verdicts?.kositAccepted).toBeNull();
});
test("only distinct known CII scenarios give a conflicting profile estimate", () => {
  const xml = fixture("cii-minimal");
  const duplicate = (change: (s:string)=>string) => xml.replace(/<ram:GuidelineSpecifiedDocumentContextParameter>[\s\S]*?<\/ram:GuidelineSpecifiedDocumentContextParameter>/, source => extension(source)+change(source));
  const check = (source:string) => validate(source, {mode:"strict"}).verdicts;
  expect(check(duplicate(cvd))).toMatchObject({kositAccepted:false});
  expect(check(duplicate(extension))?.kositAccepted).toBeNull();
  expect(check(duplicate(s=>s.replace("xrechnung_3.0","xrechnung_2.3")))?.kositAccepted).toBeNull();
  expect(check(extension(xml))?.kositAccepted).toBeNull();
});
