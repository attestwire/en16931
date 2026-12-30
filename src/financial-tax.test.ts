import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { financialTax, financialTaxInput } from "./financial-tax.js";
import { parseCiiTree } from "./parse-cii.js";
import { parseUblTree } from "./parse.js";
import { parseXml } from "./xml-parse.js";

for (const syntax of ["ubl", "cii"]) describe(syntax + " financial review", () => {
  const cii = syntax === "cii";
  const fixture = (name: string) => readFileSync(new URL("../fixtures/xrechnung-" + syntax + "-" + name + ".xml", import.meta.url), "utf8");
  const sale = fixture("minimal");
  const credit = fixture("credit-note");
  const parse = cii ? parseCiiTree : parseUblTree;
  const review = (xml: string) => {
    const root = parseXml(xml);
    return financialTax(root, parse(root).invoice);
  };
  const payment = (paid: string, due: string, rounding = "0.00", xml = sale) => cii
    ? xml.replace("<ram:GrandTotalAmount>", "<ram:RoundingAmount>" + rounding + "</ram:RoundingAmount><ram:GrandTotalAmount>")
      .replace("<ram:DuePayableAmount>1891.79", "<ram:TotalPrepaidAmount>" + paid + "</ram:TotalPrepaidAmount><ram:DuePayableAmount>" + due)
    : xml.replace('<cbc:PayableAmount currencyID="EUR">1891.79', '<cbc:PrepaidAmount currencyID="EUR">' + paid +
      '</cbc:PrepaidAmount><cbc:PayableRoundingAmount currencyID="EUR">' + rounding +
      '</cbc:PayableRoundingAmount><cbc:PayableAmount currencyID="EUR">' + due);

  it("catches reversed VAT even when the totals agree and locates the group", () => {
    for (const xml of [sale, credit]) {
      const flipped = xml.replace(">285.00<", ">-285.00<").replace(">291.99<", ">-278.01<")
        .replaceAll(">1891.79<", ">1321.79<");
      const findings = review(flipped);
      expect(findings).toMatchObject([{ rule: "ATW-VAT-SIGN", field: "BT-117", severity: "warning",
        location: { exact: true, line: flipped.split(">-285.00<")[0]!.split("\n").length } }]);
      expect(JSON.stringify(findings)).not.toContain("285.00");
      expect(review(xml)).toEqual([]);
      expect(review(flipped.replaceAll(">VAT<", ">vAt<")).map(f => f.rule)).toEqual(["ATW-VAT-SIGN"]);
    }
  });

  it("compares signs in both directions and permits negative groups and rounded zero", () => {
    const negative = sale.replaceAll(">1500.00<", ">-1500.00<");
    expect(review(negative).map(f => f.rule)).toEqual(["ATW-VAT-SIGN"]);
    for (const vat of ["-285.00", "0.00", "-0.00", "+0", "invalid", "1.234"]) {
      expect(review(negative.replace(">285.00<", ">" + vat + "<"))).toEqual([]);
    }
    expect(review(negative.replaceAll(">19.00<", ">0.00<"))).toEqual([]);
    expect(review(negative.replaceAll(">S<", ">E<"))).toEqual([]);
    const foreign = negative.replace(/(<(?:ram:CalculatedAmount|cbc:TaxAmount))[^>]*>285.00</,
      '$1 currencyID="USD">285.00<');
    expect(review(foreign)).toEqual([]);
  });

  it("accounts for rounding, existing credits and payment direction", () => {
    expect(review(payment("1891.80", "-0.01"))).toMatchObject([{ rule: "ATW-OVERPAYMENT",
      field: "BT-113", severity: "warning", location: { exact: true } }]);
    expect(review(payment("1891.79", "-0.01", "-0.01"))).toHaveLength(1);
    expect(review(payment("1891.80", "0.00", "+.01"))).toEqual([]);
    expect(review(payment("1891.80", "-0.01", "0.00", credit))).toEqual([]);
    expect(review(payment("0.01", "-1891.80").replace(">1891.79<", ">-1891.79<"))).toEqual([]);
    expect(review(payment("-0.01", "1891.80"))).toEqual([]);
    expect(review(payment("1891.80", "-0.01", "oops"))).toEqual([]);
    const foreign = payment("1891.80", "-0.01").replace(/(<(?:ram:TotalPrepaidAmount|cbc:PrepaidAmount))[^>]*>/,
      '$1 currencyID="USD">');
    expect(review(foreign)).toEqual([]);
    const duplicate = payment("1891.80", "-0.01").replace(/<(?:ram:RoundingAmount|cbc:PayableRoundingAmount)[^>]*>0.00<[^>]+>/, "$&$&");
    expect(review(duplicate)).toEqual([]);
  });

  it("preserves a one-cent difference beyond the numeric model", () => {
    const large = "9".repeat(97);
    for (const delta of ["00", "01"]) {
      const xml = payment(large + "." + delta, "-0." + delta).replace(">1891.79<", ">" + large + ".00<");
      expect(review(xml).map(f => f.rule)).toEqual(delta === "00" ? [] : ["ATW-OVERPAYMENT"]);
    }
  });

  if (!cii) it("checks the unique invoice breakdown independently of accounting VAT decimal spelling", () => {
    const secondary = (n: string) => '<cac:TaxTotal><cbc:TaxAmount currencyID="SEK">' + n + '</cbc:TaxAmount></cac:TaxTotal>';
    const flipped = sale.replace(">285.00<", ">-285.00<")
      .replace("</cbc:DocumentCurrencyCode>", "</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>SEK</cbc:TaxCurrencyCode>");
    for (const amount of ["+355.00", ".50", "-.50", "+.50"]) {
      expect(review(flipped.replace("<cac:TaxTotal>", secondary(amount) + "<cac:TaxTotal>"))
        .map(f => f.rule)).toEqual(["ATW-VAT-SIGN"]);
    }
    const rounded = secondary("-355").replace("</cac:TaxTotal>", '<cbc:RoundingAmount currencyID="SEK">0.00</cbc:RoundingAmount></cac:TaxTotal>');
    expect(review(flipped.replace("<cac:TaxTotal>", rounded + "<cac:TaxTotal>"))[0]?.rule).toBe("ATW-VAT-SIGN");
    expect(review(flipped.replace("<cac:TaxTotal>", secondary(".50").replace("SEK", "EUR") + "<cac:TaxTotal>"))).toEqual([]);
    expect(review(flipped.replace("<cac:TaxTotal>", secondary("bad") + "<cac:TaxTotal>"))).toEqual([]);
    expect(review(flipped.replace("<cac:TaxTotal>", secondary("1") + secondary("1") + "<cac:TaxTotal>"))).toEqual([]);
  });

  if (!cii) it("adds signed XRechnung third-party payments once", () => {
    const xml = payment("1891.80", "0.00")
      .replace("</cbc:CustomizationID>", "#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0</cbc:CustomizationID>")
      .replace("<cac:TaxTotal>", '<cac:PrepaidPayment><cbc:PaidAmount currencyID="EUR">0.01</cbc:PaidAmount></cac:PrepaidPayment><cac:TaxTotal>');
    expect(review(xml)).toEqual([]);
    expect(review(xml.replace(">0.01<", ">0.00<"))).toHaveLength(1);
  });

  it("uses the computed total and declared groups when given input directly", () => {
    const input = parse(parseXml(sale)).invoice;
    const group = input.declaredTotals!.subtotals![0]!;
    group.taxAmount = -285;
    input.paidAmount = 1891.80;
    expect(financialTaxInput(input).map(f => f.rule)).toEqual(["ATW-VAT-SIGN", "ATW-OVERPAYMENT"]);
    input.roundingAmount = 0.01;
    expect(financialTaxInput(input).map(f => f.rule)).toEqual(["ATW-VAT-SIGN"]);
    group.taxAmount = -Infinity;
    input.roundingAmount = NaN;
    expect(financialTaxInput(input)).toEqual([]);
    expect(financialTaxInput({ ...parse(parseXml(credit)).invoice, paidAmount: 2000 })).toEqual([]);
  });
});
