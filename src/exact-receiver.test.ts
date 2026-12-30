import { expect, it } from "vitest";
import type { ExactTotals } from "./exact-document.js";
import { wideEstimate } from "./exact-receiver.js";

const zero: ExactTotals = {
  currency: "EUR", lineExtensionAmount: "0.00", allowanceTotalAmount: "0.00",
  chargeTotalAmount: "0.00", taxExclusiveAmount: "0.00", taxAmount: "0.00",
  taxInclusiveAmount: "0.00", paidAmount: "0.00", roundingAmount: "0.00", payableAmount: "0.00",
};
const tax = (value: string) => ({
  category: "S", base: value, amount: value, rate: "100", group: value,
});

it("does not introduce receiver warnings on an ordinary decimal sum", () => {
  for (const cii of [true, false]) {
    const totals = {...zero, lineExtensionAmount:"0.30", taxAmount:"0.30"};
    expect(wideEstimate(["0.10","0.20"], [tax("0.30")], [], [], totals, cii)).toEqual([]);
  }
});

it("identifies a rounded CII sum without revising the exact total", () => {
  const totals = Object.freeze({...zero, lineExtensionAmount:"-49999999999900.22"});
  const lines = ["-50000000000000.02", "99.80"];
  expect(wideEstimate(lines, [], [], [], totals, true)).toEqual([{rule:"BR-CO-10",field:"BT-106"}]);
  expect(wideEstimate(lines, [], [], [], totals, false)).toEqual([]);
});

it("keeps XPath rounding of negative half cents toward positive infinity", () => {
  // The binary64 value nearest this two-decimal amount ends in .125.
  const value = "-130000000000000.12";
  expect(wideEstimate([value], [], [], [], {...zero, lineExtensionAmount:value}, true)).toEqual([]);
});

it("distinguishes the CII intermediate VAT and adjustment rounding steps", () => {
  for (const [value, decimal] of [["50000000000000.17", false], ["130000000000000.03", true]] as const) {
    const totals = {...zero, allowanceTotalAmount:value, chargeTotalAmount:value, taxAmount:value};
    const results = wideEstimate([], [tax(value)], [value], [value], totals, true);
    expect(results.map(f => f.rule)).toEqual(["BR-CO-11","BR-CO-12","BR-CO-14",...(decimal ? ["BR-DEC-13"] : [])]);
  }
});

it("warns when the receiver loses a whole unit in a standard VAT tolerance", () => {
  for (const sign of ["", "-"]) {
    const amount = sign + "1000000000000000000000000.00";
    const totals = {...zero, lineExtensionAmount:amount, taxAmount:amount};
    const run = (cii:boolean) => wideEstimate([amount], [tax(amount)], [], [], totals, cii);
    expect(run(false)).toContainEqual({rule:"BR-S-08",field:"BT-116"});
    expect(run(true)).toContainEqual({rule:"BR-S-09",field:"BT-117"});
    expect(wideEstimate([amount], [{...tax(amount),category:"Z"}], [], [], totals, false)).toEqual([]);
  }
});
