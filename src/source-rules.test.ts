import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./index.js";

function load(syntax: string, name = "minimal") {
  return readFileSync(new URL(`../fixtures/xrechnung-${syntax}-${name}.xml`, import.meta.url), "utf8");
}
const ubl = load("ubl");
const cii = load("cii");
const codes = (xml: string) => validate(xml).errors.map(error => error.rule);

describe("source XML constraints", () => {
  it("finds a blank optional field without inventing a business term or echoing XML names or data", () => {
    const changed = ubl.replace("<cac:Item>", "$&<cbc:Description> \n\t </cbc:Description>");
    const errors = validate(changed).errors.filter(e => e.rule === "PEPPOL-EN16931-R008");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.field).toEqual([]);
    expect(errors[0]?.message).toMatch(/line \d+ is empty/);
    expect(codes(changed.replace(" \n\t ", "Consulting"))).not.toContain("PEPPOL-EN16931-R008");
  });

  it("keeps the two XRechnung exceptions narrow", () => {
    const delivery = cii.replace(/<ram:ApplicableHeaderTradeDelivery>[\s\S]*?<\/ram:ApplicableHeaderTradeDelivery>/,
      "<ram:ApplicableHeaderTradeDelivery/>");
    const order = ubl.replace("<cac:AccountingSupplierParty>", "<cac:OrderReference><cbc:ID/></cac:OrderReference>$&");
    expect(codes(delivery)).not.toContain("PEPPOL-EN16931-R008");
    expect(codes(order)).not.toContain("PEPPOL-EN16931-R008");
    expect(codes(order.replace("<cbc:ID/>", "<cbc:ID/><cbc:SalesOrderID/>"))).toContain("PEPPOL-EN16931-R008");
  });

  it("resolves the second line's duplicate description by namespace, without confusing separate lines", () => {
    const changed = ubl.replace(/<cac:Item>\s*<cbc:Name>/, "<cac:Item><cbc:Description>First</cbc:Description><cbc:Name>");
    expect(changed).not.toBe(ubl);
    expect(codes(changed)).not.toContain("UBL-SR-50");
    const twice = changed.replace("<cbc:Description>First", "<cbc:Description>Second</cbc:Description><cbc:Description>First")
      .replaceAll("cbc:", "basic:").replace("xmlns:cbc=", "xmlns:basic=");
    expect(codes(twice)).toContain("UBL-SR-50");
  });

  it("allows repeated payment instructions with the same method and detects conflicting later instructions", () => {
    const extra = cii.replace("<ram:SpecifiedTradeSettlementPaymentMeans>",
      "<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>$&");
    expect(codes(extra)).not.toContain("CII-SR-467");
    expect(codes(extra.replace(">58<", ">30<"))).toContain("CII-SR-467");
  });

  it("applies the empty-element rule by profile and syntax without weakening required fields", () => {
    const peppol = (xml: string) => xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0",
      "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
    const optional = cii.replace(/<ram:Description>[^<]+<\/ram:Description>/, "<ram:Description/>");
    expect(codes(optional)).toContain("PEPPOL-EN16931-R008");
    expect(validate(peppol(optional)).valid).toBe(true);
    expect(codes(peppol(ubl.replace(/<cbc:Description>[^<]+<\/cbc:Description>/, "<cbc:Description/>"))))
      .toContain("PEPPOL-EN16931-R008");
    const required = peppol(cii).replace("urn:fdc:peppol.eu:2017:poacc:billing:01:1.0", " ");
    expect(codes(required)).toContain("PEPPOL-EN16931-R001");
  });

  it("compares all payment descriptions after normalizing XML whitespace", () => {
    const xml = cii.replace("<ram:Information>SEPA credit transfer</ram:Information>",
      "<ram:Information> Bank  transfer </ram:Information><ram:Information>Bank\ntransfer</ram:Information>");
    expect(codes(xml)).not.toContain("CII-SR-468");
    expect(codes(xml.replace("Bank\ntransfer", "Direct debit"))).toContain("CII-SR-468");
    expect(codes(xml.replace("Bank\ntransfer", "Bank\u00a0transfer"))).toContain("CII-SR-468");
  });

  for (const syntax of ["ubl", "cii"]) {
    const xml = load(syntax, "credit-note-discount");
    it(`checks the ${syntax} credit note line at both inclusive decimal tolerance boundaries`, () => {
      expect(validate(xml).valid).toBe(true);
      for (const [currency, inside, outside] of [
        ["EUR", ["29.98", "30.02"], ["29.97", "30.03"]],
        ["HUF", ["29.50", "30.50"], ["29.49", "30.51"]],
      ] as const) {
        const change = (amount: string) => xml.replaceAll("EUR", currency).replace(">30.00<", `>${amount}<`);
        for (const amount of inside) expect(codes(change(amount))).not.toContain("PEPPOL-EN16931-R040");
        for (const amount of outside) expect(codes(change(amount))).toContain("PEPPOL-EN16931-R040");
      }
    });
    it(`checks both sides of a proportional ${syntax} line adjustment and allows a flat discount`, () => {
      const rate = /<(?:ram:CalculationPercent|cbc:MultiplierFactorNumeric)>10\.00<\/[^>]+>/;
      const base = /<(?:ram:BasisAmount|cbc:BaseAmount)[^>]*>300\.00<\/[^>]+>/;
      expect(codes(xml.replace(rate, ""))).toContain("PEPPOL-EN16931-R042");
      expect(codes(xml.replace(base, ""))).toContain("PEPPOL-EN16931-R041");
      expect(codes(xml.replace(rate, "").replace(base, "")).filter(code => /R04[012]$/.test(code))).toEqual([]);
    });
    it(`requires the document totals for ${syntax} adjustments even if lines also carry discounts`, () => {
      const missing = xml.replace(/<[^>]+:AllowanceTotalAmount[^>]*>[^<]+<\/[^>]+>/, "")
        .replace(/<[^>]+:ChargeTotalAmount[^>]*>[^<]+<\/[^>]+>/, "");
      expect(codes(missing)).toEqual(expect.arrayContaining(["BR-CO-11", "BR-CO-12"]));
    });
  }
});
