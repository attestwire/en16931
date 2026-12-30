import { expect, it } from "vitest";
import { cleanLine } from "./testkit.js";
import { formatQuantity, lineNetAmount } from "./totals.js";
import { parseValidationXml, parseXml } from "./xml-parse.js";

it("rounds the final signed line amount once after adjustments", () => {
  for (const [quantity, unitPrice, baseQuantity, allowance, charge, expected] of [
    [1, 10.075, 1, 10, 0, 0.08],
    [0.1 + 0.2, 3.35, 1, 1.01, 0, -0.01],
    [1, 0.3015, 0.1 + 0.2, 1, 0, 0.01],
    [3, 0.335, 1, 1.01, 0, -0.01],
    [-3, 0.335, 1, 0, 1.01, 0.01],
    [1, 2.01, 2, 1, 0, 0.01],
    [1, 2.009999999, 2, 1, 0, 0],
    [1, 2.010000001, 2, 1, 0, 0.01],
  ] as const) {
    expect(lineNetAmount(cleanLine({
      quantity, unitPrice, baseQuantity,
      allowances: [{ amount: allowance, reason: "Discount" }],
      charges: [{ amount: charge, reason: "Handling" }],
    }))).toBe(expected);
  }
});

it("keeps twelve decimal places even at four integer digits and avoids exponents", () => {
  expect(formatQuantity(1234.123456789012)).toBe("1234.123456789012");
  expect(formatQuantity(1e21 - 131072)).toBe("999999999999999900000.0000");
  expect(formatQuantity(-5e-13)).toBe("-0.000000000001");
  expect(formatQuantity(-4.999e-13)).toBe("0.0000");
  expect(formatQuantity(0.9999999999995)).toBe("1.0000");
});

it("counts empty elements at the same depth in both XML parsers", () => {
  for (const parse of [parseXml, parseValidationXml]) {
    for (const xml of ["<a><b/></a>", "<a><b></b></a>"]) {
      expect(() => parse(xml, { maxDepth: 1 })).toThrow(expect.objectContaining({ code: "xml_too_deep" }));
      expect(parse(xml, { maxDepth: 2 }).children).toHaveLength(1);
    }
  }
});
