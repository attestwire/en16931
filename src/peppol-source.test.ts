import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./index.js";

const fixture = (file: string) =>
  readFileSync(new URL(`../fixtures/xrechnung-${file}.xml`, import.meta.url), "utf8");
const bis = (doc: string) =>
  doc.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const codes = (doc: string) => validate(doc).errors.map(e => e.rule);
const ubl = bis(fixture("ubl-minimal")), cii = bis(fixture("cii-minimal"));
const dualUbl = ubl.replace("</cbc:DocumentCurrencyCode>", "$&<cbc:TaxCurrencyCode>USD</cbc:TaxCurrencyCode>")
  .replace("</cac:TaxTotal>", '$&<cac:TaxTotal><cbc:TaxAmount currencyID="USD">310.00</cbc:TaxAmount></cac:TaxTotal>');
const dualCii = cii.replace("<ram:InvoiceCurrencyCode>", "<ram:TaxCurrencyCode>USD</ram:TaxCurrencyCode>$&")
  .replace("</ram:TaxTotalAmount>", '$&<ram:TaxTotalAmount currencyID="USD">310.00</ram:TaxTotalAmount>');

describe("Peppol raw XML currency checks", () => {
  for (const [name, doc] of [["UBL", dualUbl], ["CII", dualCii]] as const) {
    it(`allows the ${name} second currency and reports a sign mismatch once`, () => {
      expect(codes(doc)).toEqual([]);
      expect(codes(doc.replace(">310.00<", ">-310.00<"))).toEqual(["PEPPOL-EN16931-R055"]);
      expect(codes(doc.replace('currencyID="USD"', 'currencyID="CHF"'))).toContain("PEPPOL-EN16931-R055");
    });
  }

  for (const name of ["TaxableAmount", "TaxAmount", "PayableAmount", "PriceAmount", "LineExtensionAmount"]) {
    it(`requires the UBL ${name} to use the invoice currency and locates the amount`, () => {
      const doc = dualUbl.replace(`<cbc:${name} currencyID="EUR"`, `<cbc:${name} currencyID="JPY"`);
      const hit = validate(doc).errors.find(e => e.rule === "PEPPOL-EN16931-R051");
      expect(hit?.location?.exact).toBe(true);
      expect(hit?.location?.line).toBe(doc.split("\n").findIndex(line => line.includes('currencyID="JPY"')) + 1);
    });
  }

  it("counts invoice and accounting VAT by currency, even if totals are in reverse order", () => {
    const reversed = dualCii.replace(/(<ram:TaxTotalAmount[^<]+<\/ram:TaxTotalAmount>)(<ram:TaxTotalAmount[^<]+<\/ram:TaxTotalAmount>)/, "$2$1");
    expect(reversed).not.toBe(dualCii);
    expect(codes(reversed)).toEqual([]);
    expect(codes(reversed.replace(' currencyID="EUR"', ""))).toEqual(expect.arrayContaining(["PEPPOL-EN16931-R053","PEPPOL-EN16931-R055"]));
    expect(codes(reversed.replace('currencyID="EUR"', 'currencyID="USD"'))).toEqual(expect.arrayContaining(["PEPPOL-EN16931-R053","PEPPOL-EN16931-R054"]));
  });

  it("applies R053 to the correct subtotal group in UBL", () => {
    expect(codes(dualUbl.replace(/<cac:TaxTotal>[\s\S]*?<\/cac:TaxTotal>/, "$&$&"))).toContain("PEPPOL-EN16931-R053");
  });
});

describe("Peppol source fields that a normalized invoice may omit", () => {
  it("checks an incomplete optional UBL registration", () => {
    const changed = ubl.replace(/<cbc:CompanyID>[^<]+<\/cbc:CompanyID>/, "");
    expect(codes(changed)).toContain("UBL-SR-53");
    expect(codes(ubl)).toEqual([]);
  });

  it("checks the date format attribute on a CII delivery date", () => {
    const changed = cii.replace('format="102">20260807', '>20260807');
    expect(codes(changed)).toContain("PEPPOL-EN16931-F001");
    expect(codes(cii)).toEqual([]);
  });

  for (const syntax of ["cii", "ubl"]) {
    it(`checks both ${syntax} code lists without requiring an optional code`, () => {
      const doc = bis(fixture(syntax + "-discount"));
      const tag = syntax === "cii" ? "ram:ReasonCode" : "cbc:AllowanceChargeReasonCode";
      const blank = doc.replace(`<${tag}>95`, `<${tag}> `);
      expect(codes(blank)).toEqual(expect.arrayContaining(["BR-CL-19", "PEPPOL-EN16931-CL002"]));
      expect(codes(doc.replace(`<${tag}>FC`, `<${tag}>95`))).toContain("PEPPOL-EN16931-CL003");
      expect(codes(doc.replace(`<${tag}>95</${tag}>`, ""))).not.toContain("PEPPOL-EN16931-CL002");
    });
  }
});

describe("CII referenced document identifiers", () => {
  for (const code of ["50","130","916"]) {
    it("checks absent, blank and populated references once for type " + code, () => {
      const doc = (id:string) => cii.replace("</ram:ApplicableHeaderTradeAgreement>",
        `<ram:AdditionalReferencedDocument>${id}<ram:TypeCode>${code}</ram:TypeCode></ram:AdditionalReferencedDocument>$&`);
      const id = (value:string) => `<ram:IssuerAssignedID>${value}</ram:IssuerAssignedID>`;
      for (const tag of ["",id(" \n ")]) {
        const found=validate(doc(tag)).errors.filter(e=>e.rule==="BR-52");
        expect(found).toHaveLength(1);
        expect(found[0]?.location?.exact).toBe(!!tag);
      }
      expect(codes(doc(id("PO-777")))).not.toContain("BR-52");
    });
  }
});
