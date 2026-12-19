import { describe, expect, it } from "vitest";
import { generateCii, validate } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

const mode = { mode: "kosit" } as const;
const period = (startDate: string, endDate: string) =>
  generateCii({ ...clean, profile: "xrechnung-cii", invoicingPeriod: {startDate, endDate} });
const prior = generateCii({ ...clean, profile: "xrechnung-cii",
  precedingInvoices: [{ invoiceNumber: "INV-42", issueDate: "2026-02-28" }] });

describe("XRechnung CII compatibility on billing and reference dates", () => {
  it.each([
    ["BT-73", period("2026-04-30", "2026-05-31").replace("20260430", "20260431")],
    ["BT-74", period("2026-01-01", "2026-02-28").replace("20260228", "20260229")],
    ["BT-26", prior.replace("20260228", "20260229")],
  ])("only the compatibility estimate accepts an impossible day in %s", (field, xml) => {
    expect(validate(xml).valid).toBe(false);
    const strict = validate(xml, {mode: "strict"});
    expect(strict.valid).toBe(false);
    expect(strict.errors.find(e => e.field === field)?.severity).toBe("fatal");
    const result = validate(xml, mode);
    expect(result.verdicts).toMatchObject({ strictValid: false, kositAccepted: true });
    expect(result.valid).toBe(true);
    expect(result.warnings.find(e => e.field === field)?.message).toContain("does not exist");
  });

  it.each([
    ["startDate", "2026-04-01", "20260430", "20260431", "PEPPOL-EN16931-R110"],
    ["endDate", "2026-07-01", "20260630", "20260631", "PEPPOL-EN16931-R111"],
  ])("keeps %s line bounds fatal when the header day is impossible", (key, value, real, impossible, rule) => {
    const xml = generateCii({
      ...clean, profile: "xrechnung-cii",
      invoicingPeriod: { startDate: "2026-04-30", endDate: "2026-06-30" },
      lines: [cleanLine({ period: { [key]: value } })],
    }).replace(real, impossible);
    expect(validate(xml).errors.map(e => e.rule)).toContain(rule);
    const result = validate(xml, mode);
    expect(result.verdicts?.kositAccepted).toBe(false);
    expect(result.errors.map(e => e.rule)).toContain(rule);
    expect(result.warnings.map(e => e.rule)).toContain("BR-29");
  });

  it("keeps reversed ranges fatal even if a day is impossible", () => {
    const xml = period("2026-04-01", "2026-05-01");
    for (const input of [xml.replace("20260401","20260601"), xml.replace("20260401","20260631"),
      xml.replace("20260501","20260229")]) {
      expect(validate(input, mode).errors.map(e => e.rule)).toContain("BR-29");
    }
  });

  it("does not excuse malformed source dates or ambiguous references", () => {
    for (const xml of [prior, period("2026-02-28","2026-03-01")]) {
      for (const day of ["20260232", "20261303", "20260400", "2026-02-29", "00000229"]) {
        expect(validate(xml.replace("20260228",day), mode).valid).toBe(false);
      }
      expect(validate(xml.replace('format="102">20260228','format="203">20260229'), mode).valid).toBe(false);
    }
    const duplicate = prior.replace(/<ram:InvoiceReferencedDocument>[\s\S]*?<\/ram:InvoiceReferencedDocument>/, "$&$&");
    expect(validate(duplicate.replace("20260228", "20260229"), mode).valid).toBe(false);
  });
});
