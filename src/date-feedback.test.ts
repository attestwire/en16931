import { describe, expect, it } from "vitest";
import { dateFieldErrors, generateCii, generateXRechnungUBL, validate, validateInput } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

describe("JSON date feedback", () => {
  it("explains an impossible issue date without replacing the technical finding", () => {
    const result = validateInput({ ...clean, issueDate: "2026-02-29" });
    const docsUrl = "https://github.com/attestwire/en16931#date-errors-in-forms";
    const feedback = { inputPath: "issueDate", docsUrl,
      shortMessage: "February 2026 has only 28 days. Check the invoice issue date and enter it again." };
    expect(result.errors).toContainEqual(expect.objectContaining({
      ...feedback, rule: "ATW-DATE-NOT-A-CALENDAR-DATE", field: "BT-2",
      message: expect.stringContaining("xs:date"), fix: expect.stringContaining("ISO 8601"),
    }));
    expect(dateFieldErrors(result)).toEqual([feedback]);
    expect(dateFieldErrors(JSON.parse(JSON.stringify(result)))).toEqual([feedback]);
  });

  it.each(["", "29/02/2026", "2026-1-7", "2026-01-01T00:00:00Z", "<b>private</b>"])(
    "gives one safe message even when multiple rules flag %s", issueDate => {
      const result = validateInput({ ...clean, issueDate });
      expect(dateFieldErrors(result)).toEqual([expect.objectContaining({
        inputPath: "issueDate", shortMessage: "Enter the invoice issue date as YYYY-MM-DD, for example 2026-07-31.",
      })]);
    },
  );

  it("keeps each path distinct and uses human line numbers in the copy", () => {
    const result = validateInput({
      ...clean, profile: "peppol-bis-3",
      dueDate: "2026-13-01", deliveryDate: "2026-04-31", taxPointDate: "2026-01-00",
      invoicingPeriod: { startDate: "2026-00-01", endDate: "2026-02-29" },
      precedingInvoices: [{ invoiceNumber: "A" }, { invoiceNumber: "B", issueDate: "bad" }],
      lines: [cleanLine({ period: { startDate: "2024-02-30" } }),
        cleanLine({ id: "2", period: { endDate: "2026-04-31" } })],
    });
    expect(result.errors.some(e => e.rule === "PEPPOL-EN16931-F001")).toBe(true);
    const fields = dateFieldErrors(result);
    expect(fields).toHaveLength(8);
    expect(Object.fromEntries(fields.map(f => [f.inputPath, f.shortMessage]))).toEqual({
      dueDate: "Enter a month from 01 to 12 for the payment due date.",
      deliveryDate: expect.stringContaining("April 2026 has only 30 days"),
      taxPointDate: expect.stringContaining("01 to 31"),
      "invoicingPeriod.startDate": expect.stringContaining("start date of the billing period"),
      "invoicingPeriod.endDate": expect.stringContaining("end date of the billing period"),
      "precedingInvoices[1].issueDate": expect.stringContaining("issue date on previous invoice 2"),
      "lines[0].period.startDate": expect.stringContaining("February 2024 has only 29 days"),
      "lines[1].period.endDate": expect.stringContaining("period end date on line 2"),
    });
  });

  it("distinguishes century leap years and leaves unrelated errors alone", () => {
    expect(dateFieldErrors(validateInput({ ...clean, issueDate: "2000-02-29", currency: "X" }))).toEqual([]);
    expect(dateFieldErrors(validateInput({ ...clean, issueDate: "2100-02-29" }))[0]?.shortMessage)
      .toContain("February 2100 has only 28 days");
  });

  it("never suggests JSON paths or input formats for a document", () => {
    const invalid = { ...clean, issueDate: "2026-02-29" };
    for (const xml of [generateXRechnungUBL(invalid), generateCii({ ...invalid, profile: "xrechnung-cii" })]) {
      const result = validate(xml);
      expect(result.valid).toBe(false);
      expect(dateFieldErrors(result)).toEqual([]);
      const finding = result.errors.find(e => e.field === "BT-2")!;
      expect(finding.shortMessage).toContain("February 2026 has only 28 days.");
      expect(finding.inputPath).toBeUndefined();
      expect(finding.location).toBeDefined();
    }
  });

  it("names the source date format for malformed UBL and CII values", () => {
    const broken = { ...clean, issueDate: "29/02/2026" };
    const ubl = validate(generateXRechnungUBL(broken));
    const cii = validate(generateCii({ ...broken, profile: "xrechnung-cii" }));
    expect(ubl.errors.find(e => e.field === "BT-2")?.shortMessage).toContain("YYYY-MM-DD");
    expect(cii.errors.find(e => e.field === "BT-2")?.shortMessage).toContain("YYYYMMDD");
  });
});
