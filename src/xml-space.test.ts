import { describe, expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

describe("XML whitespace at field boundaries", () => {
  const period = { startDate: "2026-08-01", endDate: "2026-08-05" };
  const periods = (profile: "xrechnung-ubl" | "peppol-bis-3") =>
    generateXRechnungUBL({ ...clean, profile, invoicingPeriod: period, lines: [cleanLine({ period })] })
      .replace(/(<cbc:(?:Start|End)Date>)([^<]+)/g, "$1\t$2 \n");

  it("accepts xs:date padding in XRechnung header and line periods only at the edges", () => {
    const xml = periods("xrechnung-ubl");
    expect(xml.match(/\t2026-/g)).toHaveLength(4);
    expect(validate(xml).errors).toEqual([]);
    for (const bad of ["2026-08-32", "2026- 08-05", "\u00a02026-08-05"]) {
      expect(validate(xml.replace("\t2026-08-05", bad)).valid).toBe(false);
    }
  });

  it("keeps the stricter Peppol date length test", () => {
    expect(validate(periods("peppol-bis-3")).errors.map(e => e.rule)).toContain("PEPPOL-EN16931-F001");
  });

  it("accepts outer XML whitespace on CII address country codes, never embedded spaces", () => {
    const xml = generateCii({ ...clean, profile: "xrechnung-cii" });
    const padded = xml.replaceAll("<ram:CountryID>DE", "<ram:CountryID> \tDE\n");
    expect(padded).not.toBe(xml);
    expect(validate(padded).errors).toEqual([]);
    expect(validate(padded.replaceAll("\tDE", "\tD E")).valid).toBe(false);
  });

  it("matches a padded CII breakdown to the right group and still catches a one-cent error", () => {
    const xml = generateCii({
      ...clean, profile: "xrechnung-cii",
      seller: { ...clean.seller, vatId: undefined, taxRegistrationId: "18/181/08155", legalRegistrationId: "HRB 12345" },
      buyer: { ...clean.buyer, vatId: undefined },
      lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
      vatExemptionReasons: { O: "Not subject to VAT" },
    });
    // XRechnung requires the header rate even on a group outside VAT.
    const padded = xml.replace(/(<ram:ApplicableHeaderTradeSettlement>[\s\S]*?)(<\/ram:ApplicableTradeTax>)/, "$1<ram:RateApplicablePercent>0</ram:RateApplicablePercent>$2")
      .replace(/(<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:CategoryCode>)O</, "$1\tO <");
    expect(padded).toContain("<ram:CategoryCode>\tO </ram:CategoryCode>");
    expect(validate(padded).errors).toEqual([]);
    const bad = padded.replace("<ram:BasisAmount>1500.00", "<ram:BasisAmount>1500.01");
    expect(validate(bad).errors.map(e => e.rule)).toContain("BR-O-08");
  });
});
