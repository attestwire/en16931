import { expect, test } from "vitest";
import { generateCii, validate, validateInput } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

test("Peppol CII date corrections use the file format and explain impossible days", () => {
  const source = {
    ...clean, profile: "peppol-bis-3" as const, issueDate: "2026-02-28",
    precedingInvoices: [{ invoiceNumber: "PRIOR", issueDate: "2026-02-28" }],
    invoicingPeriod: { startDate: "2026-02-28", endDate: "2026-03-01" },
    lines: [cleanLine({ period: { startDate: "2026-02-28" } })],
  };
  const invalid = generateCii(source).replaceAll("20260228", "20260229");
  const result = validate(invalid);
  for (const field of ["BT-2","BT-26","BT-73","BT-134"]) {
    const f = result.errors.find(e => e.field === field);
    expect(f?.message, field).toContain("February 2026 has only 28 days");
    expect(f?.fix, field).toContain("YYYYMMDD");
    expect(f?.example, field).toBe("20260731");
  }
  const json = validateInput({ ...source, issueDate: "2026-02-29" }, {syntax: "cii"});
  expect(json.errors.find(e => e.field === "BT-2")?.example).toContain("2026-07-31");
});

test("Peppol CII warns about the stylesheet gap without changing tax treatment", () => {
  const xml = generateCii({ ...clean, profile: "peppol-bis-3",
    lines: [cleanLine({vatCategory:"E", vatRate:0})],
    vatExemptionReasonCodes: { E:"VATEX-EU-132-1A" },
  });
  const f = validate(xml.replace("VATEX-EU-132-1A","VATEX-EU-AE")).errors.find(e => e.rule === "PEPPOL-EN16931-P0107");
  expect(f?.message).toContain("CII checker skips this comparison");
  expect(f?.fix).toContain("Confirm the VAT treatment");
  expect(f?.example).toContain("ram:CategoryCode");
});
