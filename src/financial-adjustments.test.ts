import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { financialAdjustmentInput, financialAdjustments } from "./financial-adjustments.js";
import { generateCii, generateXRechnungUBL, validate } from "./index.js";
import { parseUblTree } from "./parse.js";
import { parseCiiTree } from "./parse-cii.js";
import type { InvoiceInput } from "./types.js";
import { parseXml } from "./xml-parse.js";

for (const syntax of ["ubl", "cii"]) describe(syntax, () => {
  const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-credit-note-discount.xml`, import.meta.url), "utf8");
  const cii = syntax === "cii";
  const read = cii ? parseCiiTree : parseUblTree;
  const review = (source: string) => {
    const root = parseXml(source);
    return financialAdjustments(root, read(root).invoice);
  };
  const entries = xml.match(cii ? /<ram:SpecifiedTradeAllowanceCharge>[\s\S]*?<\/ram:SpecifiedTradeAllowanceCharge>/g
    : /<cac:AllowanceCharge>[\s\S]*?<\/cac:AllowanceCharge>/g)!;
  const header = entries.find(e => e.includes("Mengenrabatt"))!;
  const line = entries.find(e => e.includes("Einführungsrabatt"))!;
  const fee = entries.find(e => e.includes(">true<"))!;
  it("retains a warning on a balanced, compliant credit note after generation", () => {
    const invoice = read(parseXml(xml)).invoice;
    const duplicate = invoice.allowances![0]!;
    const generate = cii ? generateCii : generateXRechnungUBL;
    const result = validate(generate({ ...invoice, declaredTotals: undefined, allowances: [duplicate, duplicate] }));
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.warnings).toContainEqual(expect.objectContaining({ rule: "ATW-DUPLICATE-DISCOUNT", field: "BT-92" }));
  });
  it("allows different discounts and repeated fees", () => {
    expect(review(xml.replace(fee, fee + fee))).toEqual([]);
    for (const [a, b] of [["19.00", "7.00"], ["Mengenrabatt", "Aktion"], ["1770.00", "1700.00"]]) {
      expect(review(xml.replace(header, header + header.replace(a!, b!)))).toEqual([]);
    }
  });
  it("recognizes repeated terms in a single scope without exposing the original label", () => {
    for (const [entry, field] of [[header, "BT-92"], [line, "BT-136"]] as const) {
      const warnings = review(xml.replace(entry, entry + entry.replace("53.10", "053.100").replace("30.00", "030.000")));
      expect(warnings).toMatchObject([{ rule: "ATW-DUPLICATE-DISCOUNT", severity: "warning", field, location: { exact: true } }]);
      expect(JSON.stringify(warnings)).not.toContain("rabatt");
    }
  });
  it("keeps separately identified discounts apart even when values and terms match", () => {
    const tag = cii ? "ram:SequenceNumeric" : "cbc:ID";
    const pair = ["1", "2"].map(id => header.replace(">", `><${tag}>${id}</${tag}>`)).join("");
    expect(review(xml.replace(header, pair))).toEqual([]);
  });
  it("keeps distinct high precision amounts apart", () => {
    const pair = ["9007199254740993.01", "9007199254740993.02"].map(n => header.replace("53.10", n)).join("");
    expect(review(xml.replace(header, pair))).toEqual([]);
  });
  it("catches a matching discount on the invoice and a line", () => {
    const both = header.replace(">3.00<", ">10.00<").replace("1770.00", "300.00")
      .replace("53.10", "30.00").replace("Mengenrabatt", "Einführungsrabatt");
    expect(review(xml.replace(header, both))).toMatchObject([{ rule: "ATW-DUPLICATE-DISCOUNT", field: "BT-136" }]);
  });
  it("separates settlement instructions and accounting VAT from invoice amounts", () => {
    const dual = cii ? xml.replace("</ram:InvoiceCurrencyCode>",
      "$&<ram:TaxCurrencyCode>USD</ram:TaxCurrencyCode><ram:PaymentCurrencyCode>GBP</ram:PaymentCurrencyCode>")
      .replace("</ram:TaxTotalAmount>", '$&<ram:TaxTotalAmount currencyID="USD">355.00</ram:TaxTotalAmount>')
      : xml.replace("</cbc:DocumentCurrencyCode>",
        "$&<cbc:TaxCurrencyCode>USD</cbc:TaxCurrencyCode><cbc:PaymentCurrencyCode>GBP</cbc:PaymentCurrencyCode>")
        .replace("</cac:TaxTotal>", '$&<cac:TaxTotal><cbc:TaxAmount currencyID="USD">355.00</cbc:TaxAmount></cac:TaxTotal>');
    expect(review(dual)).toEqual([]);
    const badAccounting = dual.replace('currencyID="USD">355.00', 'currencyID="CHF">355.00');
    expect(review(badAccounting)).toMatchObject([{ rule: "ATW-CURRENCY-MISMATCH", field: "BT-111" }]);
    for (const [before, after, field] of cii ? [
      ["<ram:DuePayableAmount>", '<ram:DuePayableAmount currencyID="USD">', "BT-115"],
      ["<ram:ChargeAmount>", '<ram:ChargeAmount currencyID="GBP">', "BT-146"],
      ["<ram:ActualAmount>", '<ram:ActualAmount currencyID="USD">', "BT-136"],
      ["<ram:LineTotalAmount>", '<ram:LineTotalAmount currencyID="GBP">', "BT-131"],
    ] : [
      ['PayableAmount currencyID="EUR"', 'PayableAmount currencyID="USD"', "BT-115"],
      ['PriceAmount currencyID="EUR"', 'PriceAmount currencyID="GBP"', "BT-146"],
      ['Amount currencyID="EUR">30.00', 'Amount currencyID="USD">30.00', "BT-136"],
      ['TaxAmount currencyID="EUR">330.94', 'TaxAmount currencyID="USD">330.94', "BT-117"],
    ]) {
      expect(review(dual.replace(before!, after!))).toMatchObject([
        { rule: "ATW-CURRENCY-MISMATCH", severity: "warning", field, location: { exact: true } },
      ]);
    }
  });
});

describe("invoice input", () => {
  const invoice = parseUblTree(parseXml(readFileSync(new URL("../fixtures/xrechnung-ubl-credit-note-discount.xml", import.meta.url), "utf8"))).invoice;
  const a = invoice.allowances![0]!;
  const l = invoice.lines.find(l => l.allowances?.length)!;
  it("allows one discount per line and warns on repeated document and line discounts", () => {
    expect(financialAdjustmentInput({ ...invoice, lines: [l, l] })).toEqual([]);
    expect(financialAdjustmentInput({ ...invoice, allowances: [a, a] })).toMatchObject([{ field: "BT-92" }]);
    expect(financialAdjustmentInput({ ...invoice, lines: [{ ...l, allowances: [...l.allowances!, ...l.allowances!] }] }))
      .toMatchObject([{ field: "BT-136" }]);
  });
  it("leaves malformed inputs to validation", () => {
    for (const bad of [null, "oops", 2, {}, [null], [{ ...a, reason: {} }], [a, { ...a, amount: NaN }]]) {
      expect(financialAdjustmentInput({ lines: bad, allowances: bad } as InvoiceInput)).toEqual([]);
    }
  });
});
