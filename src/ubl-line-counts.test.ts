import { describe, expect, it } from "vitest";
import { generateXRechnungUBL, validate } from "./index.js";
import { cleanLine, withInvoice } from "./testkit.js";

const rules = ["UBL-SR-34", "UBL-SR-35", "UBL-SR-36", "UBL-SR-37", "UBL-SR-48", "UBL-SR-50", "UBL-SR-52"];
const findings = (xml: string) => validate(xml).errors.filter(e => rules.includes(e.rule));
const order = "<cac:OrderLineReference><cbc:LineID>7</cbc:LineID></cac:OrderLineReference>";
const discount = '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>' +
  '<cbc:Amount currencyID="EUR">1.00</cbc:Amount></cac:AllowanceCharge>';
const invoice = (profile: "peppol-bis-3" | "xrechnung-ubl" | "en16931", credit: boolean) =>
  generateXRechnungUBL(withInvoice({
    profile, invoiceTypeCode: credit ? "381" : "380",
    lines: [cleanLine(), cleanLine({ id: "2" })],
  }));

describe("UBL line cardinalities", () => {
  for (const profile of ["peppol-bis-3", "xrechnung-ubl", "en16931"] as const) {
    for (const credit of [false, true]) {
      const source = invoice(profile, credit);
      const line = credit ? "CreditNoteLine" : "InvoiceLine";
      it(`${profile} ${line} permits one of each per line and points to the second occurrence`, () => {
        for (const [rule, anchor, group] of [
          ["UBL-SR-34", credit ? "<cbc:CreditedQuantity" : "<cbc:InvoicedQuantity", "<cbc:Note>Shipment</cbc:Note>"],
          ["UBL-SR-35", "<cac:Item>", order],
          ["UBL-SR-36", "<cac:Item>", "<cac:InvoicePeriod><cbc:StartDate>2026-08-01</cbc:StartDate></cac:InvoicePeriod>"],
          ["UBL-SR-37", "</cac:Price>", discount],
          ["UBL-SR-50", "<cbc:Name>Senior engineering", "<cbc:Description>Service</cbc:Description>"],
          ["UBL-SR-52", "<cac:Item>", "<cac:DocumentReference><cbc:ID>A</cbc:ID><cbc:DocumentTypeCode>130</cbc:DocumentTypeCode></cac:DocumentReference>"],
        ] as const) {
          const single = source.replaceAll(anchor, group + "$&");
          expect(single.split(group).length, rule).toBe(3);
          expect(findings(single), rule).toEqual([]);
          const last = single.lastIndexOf(group);
          const twice = single.slice(0, last) + group + single.slice(last);
          const issues = findings(twice);
          expect(issues.map(e => e.rule), rule).toEqual([rule]);
          expect(issues[0]?.location?.exact).toBe(true);
        }
        const repeated = source.replace(/<cac:ClassifiedTaxCategory>[\s\S]*?<\/cac:ClassifiedTaxCategory>/, "$&$&");
        expect(findings(repeated).map(e => e.rule)).toEqual(["UBL-SR-48"]);
      });
    }
  }
  it("counts order IDs and price discounts in their own paths, independent of prefixes", () => {
    const xml = invoice("peppol-bis-3", false)
      .replace("<cac:Item>", order + "<cac:OrderLineReference/>" + discount.repeat(2) + "$&")
      .replace("</cac:Price>", discount + "$&")
      .replaceAll("cbc:", "basic:").replace("xmlns:cbc=", "xmlns:basic=");
    expect(findings(xml)).toEqual([]);
    const twice = xml.replace("<basic:LineID>7</basic:LineID>", "$&$&");
    expect(findings(twice).map(e => e.rule)).toEqual(["UBL-SR-35"]);
  });
});
