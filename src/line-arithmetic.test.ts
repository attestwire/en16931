import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {clean, cleanLine} from "./testkit.js";
import {validate, validateInput, generateXRechnungUBL, generateCii} from "./index.js";
import {lineMatches, priceMatches} from "./line-arithmetic.js";
import type {InvoiceLine} from "./types.js";

const convert = (xml: string) => xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const ids = (xml: string) => validate(xml).errors.map(e => e.rule);
const r120 = "PEPPOL-EN16931-R120";
const r046 = "PEPPOL-EN16931-R046";
for (const syntax of ["ubl", "cii"]) {
  const fixture = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  describe("Peppol line arithmetic in " + syntax, () => {
    it("keeps a ±0.02 difference and rejects a larger one before rounding", () => {
      const price = syntax === "ubl" ? "cbc:PriceAmount" : "ram:ChargeAmount";
      const quantity = syntax === "ubl" ? "cbc:InvoicedQuantity" : "ram:BilledQuantity";
      const total = syntax === "ubl" ? "cbc:LineExtensionAmount" : "ram:LineTotalAmount";
      for (const base of [1, 3, 10]) {
        const insert = syntax === "ubl"
          ? `<cbc:BaseQuantity unitCode="HUR">${base}</cbc:BaseQuantity>`
          : `<ram:BasisQuantity unitCode="HUR">${base}</ram:BasisQuantity>`;
        for (const delta of [-201,-200,-199,0,199,200,201]) {
          const expected = Math.abs(delta) > 200;
          const xml = convert(fixture)
            .replace(`>150.00</${price}>`, `>${((150 + delta / 100000) * base).toFixed(5)}</${price}>${insert}`);
          expect(ids(xml).includes(r120)).toBe(expected);
          // A quantity of 10 at 100 costs 1000. An extra 0.0002 costs 0.02.
          const quantityEdit = convert(fixture)
            .replace(`>150.00</${price}>`, `>${100 * base}</${price}>${insert}`)
            .replace(`>10.0000</${quantity}>`, `>${(10 + delta / 1000000).toFixed(6)}</${quantity}>`)
            .replace(`>1500.00</${total}>`, `>1000.00</${total}>`);
          expect(ids(quantityEdit).includes(r120)).toBe(expected);
        }
      }
    });
    it("preserves the stricter gross price identity before rounding", () => {
      for (const gross of ["159.99999", "160.00000", "160.00001"]) {
        const xml = syntax === "ubl"
          ? fixture.replace("</cac:Price>", `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount currencyID="EUR">10.00</cbc:Amount><cbc:BaseAmount currencyID="EUR">${gross}</cbc:BaseAmount></cac:AllowanceCharge>$&`)
          : fixture.replace("<ram:NetPriceProductTradePrice>", `<ram:GrossPriceProductTradePrice><ram:ChargeAmount>${gross}</ram:ChargeAmount><ram:AppliedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>10.00</ram:ActualAmount></ram:AppliedTradeAllowanceCharge></ram:GrossPriceProductTradePrice>$&`);
        expect(ids(xml).includes(r046)).toBe(gross !== "160.00000");
        expect(ids(convert(xml)).includes(r046)).toBe(gross !== "160.00000");
      }
    });
  });
}

it("sweeps signs, adjustments, HUF slack and decimal cancellation on JSON values", () => {
  expect(priceMatches(0.1, 0.3, 0.2)).toBe(true);
  for (const sign of [-1,1]) {
    const line = {quantity: sign, unitPrice: 100, charges: [{amount: 0.2}], allowances: [{amount: 0.1}]} as InvoiceLine;
    for (const delta of [-51,-50,-3,-2,-1,0,1,2,3,50,51]) {
      const total = (sign * 10000 + 10 + delta) / 100;
      expect(lineMatches(line,total,false)).toBe(Math.abs(delta)<=2);
      expect(lineMatches(line,total,true)).toBe(Math.abs(delta)<=50);
    }
  }
});

it("preflights the same prices as both XML generators for calculated JS numbers", () => {
  for (const [unitPrice, grossUnitPrice, priceDiscount] of [
    [0.1 + 0.2, 0.4, 0.1], [0.3 - 0.1, 0.3, 0.1],
    [0.2, 0.1 + 0.2, 0.1], [0.1, 0.3, 0.3 - 0.1],
  ] as const) {
    const inv = {...clean, profile:"peppol-bis-3" as const, lines:[cleanLine({unitPrice, grossUnitPrice, priceDiscount})]};
    expect(validateInput(inv).errors.map(e => e.rule)).not.toContain(r046);
    for (const xml of [generateXRechnungUBL(inv), generateCii(inv)]) {
      expect(ids(xml)).not.toContain(r046);
      expect(ids(xml)).not.toContain(r120);
    }
  }
});

it("applies inclusive R120 tolerance after formatting JSON amounts, prices and quantities", () => {
  for (const fields of [
    {unitPrice:0.1 + 0.2, quantity:1},
    {unitPrice:1, quantity:0.1 + 0.2},
    {unitPrice:0.06, quantity:1, baseQuantity:0.3 - 0.1},
  ]) {
    expect(lineMatches(cleanLine(fields),0.28,false)).toBe(true);
    expect(lineMatches(cleanLine(fields),0.27,false)).toBe(false);
  }
});

it("derives an omitted discount from the emitted prices without changing supplied values", () => {
  for (const [grossUnitPrice, unitPrice, amount] of [
    [100.1, 100, "0.10"], [0.0405, 0.0345, "0.006"], [101, 100.999999999, "0.000000001"],
  ] as const) {
    const inv = {...clean, profile:"peppol-bis-3" as const, lines:[cleanLine({unitPrice, grossUnitPrice})]};
    expect(validateInput(inv).errors.map(e => e.rule)).not.toContain(r046);
    const wrong = {...inv, lines:[cleanLine({unitPrice, grossUnitPrice, priceDiscount:0})]};
    expect(validateInput(wrong).errors.map(e => e.rule)).toContain(r046);
    for (const generate of [generateXRechnungUBL, generateCii]) {
      const xml = generate(inv);
      expect(xml).toContain(`>${amount}<`);
      expect(ids(xml)).not.toContain(r046);
      expect(ids(generate(wrong))).toContain(r046);
    }
  }
});

it("recognises explicit gross minus net in JSON and keeps imported XML exact", () => {
  const grossUnitPrice = 100;
  for (const unitPrice of [99.99,99.9,99.8,99.7,89.99]) {
    const priceDiscount = grossUnitPrice - unitPrice;
    const invoice = (discount: number) => ({...clean, profile:"peppol-bis-3" as const,
      lines:[cleanLine({grossUnitPrice, unitPrice, priceDiscount:discount})]});
    const right = invoice(priceDiscount), nearby = invoice(priceDiscount + 1e-10);
    expect(validateInput(right).errors.map(e => e.rule)).not.toContain(r046);
    expect(validateInput(nearby).errors.map(e => e.rule)).toContain(r046);
    for (const generate of [generateXRechnungUBL, generateCii]) {
      const xml = generate(right);
      const correct = `>${priceDiscount.toFixed(2)}<`;
      expect(xml).toContain(correct);
      expect(ids(xml)).not.toContain(r046);
      expect(ids(xml.replace(correct, `>${priceDiscount}<`))).toContain(r046);
      expect(ids(generate(nearby))).toContain(r046);
    }
  }
});
