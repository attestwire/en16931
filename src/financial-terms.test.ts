import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { minimalXRechnung as base, validate, validateInput } from "./index.js";
import { financialTerms } from "./financial-terms.js";

it("only flags a real earlier date and excludes credits", () => {
  const inv = { ...base, issueDate: "2026-03-01" };
  for (const dueDate of ["2026-03-01","2026-02-29","2027-01-01",undefined])
    expect(financialTerms({ ...inv, dueDate })).toEqual([]);
  expect(financialTerms({ ...inv, dueDate: "2024-02-29" })[0]?.field).toBe("BT-9");
  expect(financialTerms({ ...inv, dueDate:"2026-02-28",invoiceTypeCode:"381" })).toEqual([]);
});
it("bounds the German rate prompt to domestic cases and supported dates", () => {
  const inv = { ...base, lines: base.lines.map(l => ({ ...l, vatRate: 20 })) };
  expect(financialTerms(inv)[0]?.field).toBe("BT-152");
  expect(financialTerms({ ...inv, lines: inv.lines.map(l => ({ ...l, period: { startDate: "2020-10-01" } })) })).toEqual([]);
  for (const overrides of [{ deliveryDate:"2020-10-01" }, { taxPointDate:"2020-08-01" },
    { deliverTo:{countryCode:"AT"} }, { seller:{...base.seller, vatId:"ATU12345678"} },
    { buyer:{ ...base.buyer,address:{...base.buyer.address,countryCode:"AT"} } }])
    expect(financialTerms({...inv,...overrides})).toEqual([]);
});

it("respects the UBL credit root for type 81, which can also be an invoice", () => {
  const xml = readFileSync(new URL("../fixtures/xrechnung-ubl-credit-note.xml", import.meta.url), "utf8")
    .replace(">381<", ">81<").replace("2026-09-08", "2026-07-08");
  const result = validate(xml);
  expect(result.valid).toBe(true);
  expect(result.warnings.map(f => f.rule)).not.toContain("ATW-EARLY-DUE-DATE");
});

it("checks emitted line and adjustment rates while retaining precision warnings", () => {
  for (const vatRate of [7.001, 19.001, 18.999]) {
    const inv = { ...base, lines: base.lines.map(l => ({ ...l, vatRate })) };
    const rules = validateInput(inv).warnings.map(f => f.rule);
    expect(rules).toContain("ATW-VAT-RATE-ROUNDED");
    expect(rules).not.toContain("ATW-DE-VAT-RATE");
  }
  const entry = { vatCategory: "S" as const, vatRate: 20, amount: 10, reason: "Handling" };
  expect(financialTerms({ ...base, allowances: [entry] })[0]?.field).toBe("BT-96");
  expect(financialTerms({ ...base, charges: [entry] })[0]?.field).toBe("BT-103");
  expect(financialTerms({ ...base, charges: [{ ...entry, vatRate: 19.001 }] })).toEqual([]);
});

for (const syntax of ["ubl", "cii"]) it("locates earlier due dates and original VAT rates in " + syntax, () => {
  const cii = syntax === "cii";
  const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8")
    .replace(cii ? "20260908" : "2026-09-08", cii ? "20260708" : "2026-07-08");
  const tag = cii ? "ram:RateApplicablePercent" : "cbc:Percent";
  const due = cii ? "20260708" : "2026-07-08";
  const dates = validate(xml).warnings.find(f => f.rule === "ATW-EARLY-DUE-DATE");
  expect(dates?.location?.exact).toBe(true);
  expect(xml.split("\n")[dates!.location!.line - 1]).toContain(due);
  const token = "<" + tag + ">7.00<";
  const otherTax = xml.replace(token, "<" + tag + ">20.00<").replaceAll(">VAT<", ">GST<");
  expect(validate(otherTax).warnings.map(f => f.rule)).not.toContain("ATW-DE-VAT-RATE");
  for (const [index, field] of [[xml.indexOf(token), cii ? "BT-152" : "BT-119"],
    [xml.lastIndexOf(token), cii ? "BT-119" : "BT-152"]] as const) {
    const changed = xml.slice(0, index) + xml.slice(index).replace(token, "<" + tag + ">7.001<");
    const warning = validate(changed).warnings.find(f => f.rule === "ATW-DE-VAT-RATE");
    expect(warning).toMatchObject({ field, location: { exact: true, line: xml.slice(0, index).split("\n").length } });
  }
});
