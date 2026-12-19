import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { validate } from "./index.js";

for (const syntax of ["ubl", "cii"]) {
  const sample = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  test(`${syntax} registration scheme may be absent but must be a single ISO code when present`, () => {
    const tag = syntax === "ubl" ? "cbc:CompanyID" : "ram:ID";
    expect(sample).toContain(`<${tag}>HRB`);
    for (const value of [undefined, "0198", " 0198 ", "", " ", "&#9;", "\u00a00198", "0198 0088", "SEPA"]) {
      const xml = value === undefined ? sample : sample.replace(`<${tag}>HRB`, `<${tag} schemeID="${value}">HRB`);
      const errors = validate(xml).errors.filter(e => e.rule === "BR-CL-11");
      if (value === undefined || value === "0198" || value === " 0198 ") expect(errors).toEqual([]);
      else expect(errors).toMatchObject([{field: "BT-30", location:{exact:true}}]);
    }
  });
}
test("a second UBL party identifier cannot hide a blank scheme", () => {
  const sample = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url), "utf8");
  const xml = sample.replace("<cac:PartyName>", `<cac:PartyIdentification><cbc:ID schemeID="0198">A</cbc:ID></cac:PartyIdentification>
    <cac:PartyIdentification><cbc:ID schemeID="">B</cbc:ID></cac:PartyIdentification><cac:PartyName>`);
  expect(validate(xml).errors.filter(e => e.rule === "BR-CL-10")).toMatchObject([{field:"BT-29"}]);
});
