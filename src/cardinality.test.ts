import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate } from "./index.js";

for (const syntax of ["ubl", "cii"]) {
  const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  const tags = syntax === "ubl"
    ? ["cbc:BuyerReference", "cbc:IssueDate", "cbc:InvoiceTypeCode"]
    : ["ram:BuyerReference", "ram:IssueDateTime", "ram:TypeCode", "ram:ApplicableTradeTax"];
  for (const tag of tags) {
    it(`rejects a repeated ${tag} before mapping ${syntax}`, () => {
      const part = xml.slice(xml.indexOf("<" + tag + ">"), xml.indexOf("</" + tag + ">") + tag.length + 3);
      expect(part.startsWith("<" + tag + ">")).toBe(true);
      const result = validate(xml.replace(part, part + part));
      expect(result.errors.map(x => x.rule)).toContain(tag.endsWith("TradeTax") ? "CII-SR-454"
        : syntax === "ubl" ? "ATW-XSD-UBL-STRUCTURE" : "ATW-XSD-CII-SEQUENCE");
    });
  }
  it(`accepts the original ${syntax} and its distinct tax breakdowns`, () => {
    expect(validate(xml).valid).toBe(true);
  });
  if (syntax === "cii") it("rejects an omitted CII BT-3 even though JSON can default it", () => {
    expect(validate(xml.replace("<ram:TypeCode>380</ram:TypeCode>", "")).errors.map(x => x.rule)).toContain("BR-04");
  });
}
