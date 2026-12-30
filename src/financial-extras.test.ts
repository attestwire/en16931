import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { financialExtras } from "./financial-extras.js";
import { generateCii, generateXRechnungUBL, validate } from "./index.js";
import { parseCiiTree } from "./parse-cii.js";
import { parseUblTree } from "./parse.js";
import { parseXml } from "./xml-parse.js";

for (const syntax of ["ubl", "cii"]) describe(syntax + " financial adjustments", () => {
  const cii = syntax === "cii";
  const fixture = (name: string) => readFileSync(new URL("../fixtures/xrechnung-" + syntax + "-" + name + ".xml", import.meta.url), "utf8");
  const xml = fixture("discount");
  const sale = fixture("minimal");
  const read = cii ? parseCiiTree : parseUblTree;
  const generate = cii ? generateCii : generateXRechnungUBL;
  const review = (raw: string) => {
    const root = parseXml(raw);
    return financialExtras(read(root).invoice, root);
  };
  const change = (rounding: string, payment: string, invoice = sale) => cii
    ? invoice.replace("<ram:GrandTotalAmount>", "<ram:RoundingAmount>" + rounding + "</ram:RoundingAmount><ram:GrandTotalAmount>")
      .replace("<ram:DuePayableAmount>", "<ram:TotalPrepaidAmount>" + payment + "</ram:TotalPrepaidAmount><ram:DuePayableAmount>")
    : invoice.replace("<cbc:PayableAmount", '<cbc:PrepaidAmount currencyID="EUR">' + payment +
      '</cbc:PrepaidAmount><cbc:PayableRoundingAmount currencyID="EUR">' + rounding + '</cbc:PayableRoundingAmount><cbc:PayableAmount');
  const invoice = { ...read(parseXml(xml)).invoice, declaredTotals: undefined };
  const fee = invoice.charges![0]!;
  const entries = xml.match(cii ? /<ram:SpecifiedTradeAllowanceCharge>[\s\S]*?<\/ram:SpecifiedTradeAllowanceCharge>/g
    : /<cac:AllowanceCharge>[\s\S]*?<\/cac:AllowanceCharge>/g)!;
  const freight = entries.find(e => e.includes("Versandkosten"))!;

  it("reviews both signs of a whole unit without flagging smaller adjustments", () => {
    for (const n of ["1", "-1.00", "+001.", "100", "-999", "9".repeat(97) + ".00"]) {
      expect(review(change(n, "-0.00"))).toMatchObject([{ rule: "ATW-LARGE-ROUNDING", field: "BT-114",
        severity: "warning", location: { exact: true } }]);
    }
    for (const n of ["-.99", ".05", "0", "+0.99", "1.234", "1e2", "9".repeat(101)]) {
      expect(review(change(n, "-0"))).toEqual([]);
    }
  });

  it("checks a reversed prepayment only on nonnegative sales", () => {
    expect(review(change(".01", "-.01"))).toMatchObject([{ rule: "ATW-NEGATIVE-PREPAYMENT",
      field: "BT-113", location: { exact: true } }]);
    expect(review(change("0", "-1", fixture("credit-note")))).toEqual([]);
    expect(review(change("0", "-1").replace(">1891.79<", ">-1891.79<"))).toEqual([]);
    expect(review(change("0", "-1").replace(/(<(?:cbc:PrepaidAmount|ram:TotalPrepaidAmount))[^>]*>/,
      '$1 currencyID="USD">')).map(f => f.rule)).toEqual(["ATW-CURRENCY-MISMATCH"]);
  });

  it("matches the original charge terms without leaking a reference or inferring across IDs", () => {
    const duplicate = freight.replace("Versandkosten", " VERSANDKOSTEN ").replace(">24.90<", ">+024.9<");
    const findings = review(xml.replace(freight, freight + duplicate));
    expect(findings).toMatchObject([{ rule: "ATW-DUPLICATE-CHARGE", field: "BT-99", location: { exact: true } }]);
    expect(JSON.stringify(findings)).not.toMatch(/versandkosten/i);
    for (const [key, value] of [["Versandkosten", "Verpackung"], ["19.00", "7.00"], ["24.90", "24.91"]]) {
      expect(review(xml.replace(freight, freight + freight.replace(key!, value!)))).toEqual([]);
    }
    const tag = cii ? "ram:SequenceNumeric" : "cbc:ID";
    const distinct = ["1", "2"].map(id => freight.replace(">", "><" + tag + ">" + id + "</" + tag + ">")).join("");
    expect(review(xml.replace(freight, distinct))).toEqual([]);
    const precise = ["9007199254740993.01", "9007199254740993.02"].map(n => freight.replace("24.90", n)).join("");
    expect(review(xml.replace(freight, precise))).toEqual([]);
  });

  it("checks generated invoices and raw objects with the same fees and discounts", () => {
    const discount = invoice.allowances![0]!;
    const modified = { ...invoice, allowances: [discount, discount], charges: [fee, fee] };
    const expected = ["ATW-DUPLICATE-DISCOUNT", "ATW-DUPLICATE-CHARGE"];
    expect(financialExtras(modified).map(f => f.rule)).toEqual(expected);
    const generated = generate(modified);
    expect(validate(generated).valid).toBe(true);
    expect(review(generated).map(f => f.rule)).toEqual(expected);
  });

  it("only matches charges on the same line or against a strongly matching header", () => {
    const l = invoice.lines[0]!;
    const line = { ...l, vatCategory: fee.vatCategory, vatRate: fee.vatRate, charges: [fee] };
    expect(financialExtras({ ...invoice, charges: [], lines: [line, line] })).toEqual([]);
    expect(financialExtras({ ...invoice, lines: [line] })).toMatchObject([{ rule: "ATW-DUPLICATE-CHARGE", field: "BT-141" }]);
    const repeated = { ...invoice, charges: [], lines: [{ ...line, charges: [fee, fee] }] };
    expect(financialExtras(repeated)).toMatchObject([{ rule: "ATW-DUPLICATE-CHARGE", field: "BT-141" }]);
    expect(review(generate(repeated))).toMatchObject([{ rule: "ATW-DUPLICATE-CHARGE", field: "BT-141" }]);
  });

  it("retains model balance warnings and ignores nonfinite and malformed inputs", () => {
    expect(financialExtras({ ...invoice, paidAmount: -0.01, roundingAmount: 1 }).map(f => f.rule))
      .toEqual(["ATW-LARGE-ROUNDING", "ATW-NEGATIVE-PREPAYMENT"]);
    for (const n of [NaN, Infinity, 3.14159, "2" as unknown as number]) {
      expect(financialExtras({ ...invoice, paidAmount: n, roundingAmount: n })).toEqual([]);
    }
  });
});
