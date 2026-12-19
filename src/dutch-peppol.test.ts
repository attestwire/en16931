import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate, validateInput } from "./index.js";
import { clean, cleanLine, withInvoice } from "./testkit.js";

const ubl = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url), "utf8");
const peppol = (xml: string) =>
  xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const codes = (xml: string) => validate(xml).errors.map(e => e.rule);

describe("Dutch seller requirements in Peppol", () => {
  const seller = {
    ...clean.seller,
    address: { ...clean.seller.address, countryCode: "NL" },
  };
  for (const syntax of ["ubl", "cii"] as const) {
    const generate = syntax === "ubl" ? generateXRechnungUBL : generateCii;
    it(`${syntax} checks the supplied legal identifier in JSON and XML, regardless of VAT country`, () => {
      for (const [id, scheme, violation] of [
        ["12345678", "0106", false],
        ["00000001003214345000", "0190", false],
        ["12345678", undefined, true],
        ["12345678", "0088", true],
        [undefined, undefined, false],
      ] as const) {
        const inv = withInvoice({
          profile: "peppol-bis-3",
          seller: { ...seller, legalRegistrationId: id, legalRegistrationSchemeId: scheme },
        });
        for (const result of [validateInput(inv, { syntax }), validate(generate(inv))]) {
          expect(result.errors.some(e => e.rule === "NL-R-003"), String(scheme)).toBe(violation);
        }
      }
    });
    it(`${syntax} ties the order line to a purchase order even when a buyer reference is present`, () => {
      for (const orderReference of [undefined, "PO-1004"]) {
        const inv = withInvoice({
          profile: "peppol-bis-3", seller, orderReference,
          lines: [cleanLine(), cleanLine({ id: "2", orderLineReference: "4" })],
        });
        for (const result of [validateInput(inv, { syntax }), validate(generate(inv))]) {
          expect(result.errors.some(e => e.rule === "NL-R-009")).toBe(!orderReference);
        }
      }
    });
  }
  it("checks every seller legal ID, with locations, without applying the rule to other profiles or foreign sellers", () => {
    const xml = ubl.replace(">DE<", ">NL<");
    expect(codes(xml)).not.toContain("NL-R-003");
    expect(codes(peppol(ubl).replace(">DE123456789<", ">NL123456789<"))).not.toContain("NL-R-003");
    const repeated = peppol(xml).replace("<cbc:CompanyID>HRB", '<cbc:CompanyID schemeID="0106">12345678</cbc:CompanyID><cbc:CompanyID>HRB');
    expect(validate(repeated).errors.find(e => e.rule === "NL-R-003")?.location?.exact).toBe(true);
    const empty = peppol(xml).replace("<cbc:CompanyID>HRB 12345 B", '<cbc:CompanyID schemeID="0106"> ');
    expect(codes(empty)).toContain("NL-R-003");
  });
});

describe("UBL binary object filename", () => {
  const attachment = (filename: string) => '<cac:AdditionalDocumentReference><cbc:ID>receipt</cbc:ID><cac:Attachment>' +
    `<cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf"${filename}>YQ==</cbc:EmbeddedDocumentBinaryObject>` +
    '</cac:Attachment></cac:AdditionalDocumentReference>';
  it("tests the attribute on each object in Peppol, XRechnung and plain UBL", () => {
    for (const xml of [ubl, peppol(ubl), ubl.replace(/<cbc:CustomizationID>.*?<\/cbc:CustomizationID>/,
      "<cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID>")]) {
      const attach = (s: string) => xml.replace("<cac:AccountingSupplierParty>", s + "$&");
      const named = attachment(' filename="receipt.pdf"');
      expect(codes(attach(named))).not.toContain("UBL-DT-07");
      expect(codes(attach(attachment(' filename=""')))).not.toContain("UBL-DT-07");
      const findings = validate(attach(named + attachment(""))).errors.filter(e => e.rule === "UBL-DT-07");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.location?.exact).toBe(true);
    }
  });
});
