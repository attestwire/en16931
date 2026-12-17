import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runInvoiceRegression } from "./regression.js";

const sample = (name: string) => readFileSync(new URL("../fixtures/" + name, import.meta.url));
const xml = sample("xrechnung-ubl-minimal.xml").toString("utf8");
const order = { id: "discount", document: sample("xrechnung-cii-discount.xml") };
const sale = { id: "sale", document: xml };
const wrongTax = xml.replace("1891.79", "1892.79");
const wrongQuantity = xml.replace("10.0000", "11.0000");
const negative = { id: "totals", document: wrongTax, expect: { valid: false, errors: ["BR-CO-15"] } };

describe("off-line integration regression checks", () => {
  it("exercises both UBL and CII, a credit note and a deliberate rejection without invoice data in output", () => {
    const list = [sale, order, { id: "return", document: sample("xrechnung-ubl-credit-note.xml") }, negative];
    const first = runInvoiceRegression(list);
    expect(first.passed).toBe(true);
    expect(JSON.stringify(first)).not.toMatch(/1891\.79|GmbH|\<cbc\:|2026-08-09/);
    const baseline = JSON.parse(JSON.stringify(first.snapshot));
    expect(runInvoiceRegression(list.reverse(), { baseline }).passed).toBe(true);
  });
  it("detects a warning even when the document passes", () => {
    const prior = runInvoiceRegression([sale]);
    const changed = { ...sale, document: wrongQuantity };
    const next = runInvoiceRegression([changed], { baseline: prior.snapshot });
    expect(next.passed).toBe(false);
    expect(next.cases[0]?.valid).toBe(true);
    expect(next.cases[0]?.addedWarnings).toContain("PEPPOL-EN16931-R120");
    expect(runInvoiceRegression([{ ...changed, expect: { noWarnings: true } }]).passed).toBe(false);
    expect(runInvoiceRegression([{ ...changed, expect: { warnings: ["PEPPOL-EN16931-R120"] } }]).passed).toBe(true);
  });
  it("fails if an expected rejection disappears, becomes unreadable, or has another cause", () => {
    expect(runInvoiceRegression([{ ...negative, document: xml }]).passed).toBe(false);
    expect(runInvoiceRegression([{ ...negative, document: xml.replace("2026-08-09", "2026-02-29") }]).passed).toBe(false);
    expect(runInvoiceRegression([{ id: "negative", document: "<", expect: { valid: false } }]).passed).toBe(false);
    expect(runInvoiceRegression([{ id: "parse", document: "<", expect: { valid: false, readable: false } }]).passed).toBe(true);
  });
  it("does not silently pass a missing test or accept new errors", () => {
    const prior = runInvoiceRegression([sale, order]);
    const next = runInvoiceRegression([{ ...sale, document: wrongTax }], { baseline: prior.snapshot });
    expect(next.removed).toEqual(["discount"]);
    expect(next.regressions).toEqual(["sale", "discount"]);
    expect(next.cases[0]?.addedErrors).toContain("BR-CO-15");
  });
  it("rejects empty suites, malformed baselines, duplicate IDs and misspelled conditions", () => {
    expect(() => runInvoiceRegression([])).toThrow();
    expect(() => runInvoiceRegression([sale, sale])).toThrow();
    expect(() => runInvoiceRegression([sale], { baseline: JSON.parse("{}") })).toThrow();
    expect(() => runInvoiceRegression([{ ...sale, expect: JSON.parse('{"warn": true}') }])).toThrow();
    expect(() => runInvoiceRegression([sale], { baseline: { version: 1, cases: [] } })).toThrow();
  });
});
