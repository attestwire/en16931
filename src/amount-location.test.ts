import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate } from "./index.js";
import { locateAmount } from "./locate.js";
import { parseXml } from "./xml-parse.js";

const xml = (syntax: string, file = "minimal") =>
  readFileSync(new URL(`../fixtures/xrechnung-${syntax}-${file}.xml`, import.meta.url), "utf8");

for (const syntax of ["ubl", "cii"] as const) {
  it(`finds the exact ${syntax} VAT group even when amounts repeat`, () => {
    const tag = syntax === "ubl" ? "cbc:TaxAmount" : "ram:CalculatedAmount";
    const bad = xml(syntax).replace(`>6.99</${tag}>`, `>285.00</${tag}>`);
    const errors = validate(bad).errors.filter(e=>e.correction?.bt === "BT-117");
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) {
      expect(e.correction?.index).toBe(1);
      expect(e.location?.exact).toBe(true);
      expect(e.xpath).toContain(syntax === "ubl" ? "TaxSubtotal[2]" : "ApplicableTradeTax[2]");
      const root = parseXml(bad);
      expect(locateAmount({...e.correction!, actual:"5.00"},root,syntax)?.location.exact).toBe(false);
    }
  });
  it(`locates a ${syntax} invoice total and payable amount independently`, () => {
    const wrong=xml(syntax).replace(">1891.79<", ">1897.79<");
    for (const bt of ["BT-112","BT-115"]) {
      const f=validate(wrong).errors.find(e=>e.field===bt);
      expect(f?.location?.exact).toBe(true);
      expect(f?.xpath).toMatch(bt==="BT-112" ? /:(TaxInclusiveAmount|GrandTotalAmount)$/ : /:(Due)?PayableAmount$/);
    }
  });
}
it("places a missing buyer endpoint in the credit note",()=>{
  const bad=xml("ubl","credit-note").replace(/<cbc:EndpointID schemeID="0204">.*?<\/cbc:EndpointID>/,"");
  const e=validate(bad).errors.find(e=>e.rule==="PEPPOL-EN16931-R010");
  expect(e?.location?.exact).toBe(false);
  expect(e?.xpath).toBe("/ubl:CreditNote/cac:AccountingCustomerParty/cac:Party/cbc:EndpointID");
});
