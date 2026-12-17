import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compareShopifyOrder, generateCii, generateXRechnungUBL, validate,
  type InvoiceInput, type ShopifyOrder, type ShopifyOrderComparison, type ShopifyOrderCheck,
} from "./index.js";
import { cleanLine, withInvoice } from "./testkit.js";

const invoice = withInvoice({
  invoiceTypeCode: "380", orderReference: "PO-072", salesOrderReference: "#42",
  lines: [
    cleanLine({ sellerItemId: "100", unitCode: "C62", quantity: 2, unitPrice: 10 }),
    cleanLine({ sellerItemId: "001", unitCode: "H87", quantity: 1, unitPrice: 5, id: "2" }),
  ],
});
const order: ShopifyOrder = {
  amount: "29.7500", currencyCode: "EUR", name: "#42", poNumber: "PO-072",
  shipping: "0", discount: 0, tax: "4.75", taxesIncluded: false, linesComplete: true,
  lines: [
    { sku: "001", quantity: 1, unitPrice: 5, taxRate: "19.0" },
    { sku: "100", quantity: 2, unitPrice: "10.00", taxRate: 19 },
  ],
};
function fromXml(x: InvoiceInput) {
  const validated = validate(generateXRechnungUBL(x));
  expect(validated.errors).toEqual([]);
  return validated.invoice!;
}
const parsed = fromXml(invoice);
function compare(patch: Partial<ShopifyOrder>, data: InvoiceInput = parsed) {
  return compareShopifyOrder(data, { ...order, ...patch });
}
const which = (r: ShopifyOrderComparison, what: ShopifyOrderCheck["field"], sku?: string) =>
  r.checks.find(c => c.field === what && (!sku || c.sku === sku));

describe("order reconciliation with parsed invoice data", () => {
  it("uses exact SKU, not position, and compares confirmed commercial fields for UBL and CII", () => {
    for (const x of [parsed, validate(generateCii({ ...invoice, profile: "xrechnung-cii" })).invoice]) {
      const result = compareShopifyOrder(x, order);
      expect(result.status).toBe("matched");
      expect(result.checks.every(c => c.status === "match")).toBe(true);
      expect(which(result, "price", "001")).toMatchObject({ order: "5", invoice: "5" });
    }
  });
  it("matches totals even when there is no reliable evidence for the items", () => {
    for (const syntax of ["cii", "ubl"]) {
      const bytes = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url));
      const result = compareShopifyOrder(validate(bytes).invoice, { name: "#12", amount: "1891.79", currencyCode: "EUR" });
      expect(result.status).toBe("partial");
      expect(which(result, "total")).toMatchObject({ status: "match" });
      expect(which(result, "sku")).toMatchObject({ status: "unchecked", reason: "incomplete" });
    }
  });
  it("requires commercial invoices and never treats a credit or unreadable file as a sale", () => {
    for (const x of [null, { ...parsed, invoiceTypeCode: "381" }, { ...parsed, invoiceTypeCode: undefined }]) {
      expect(compareShopifyOrder(x, order)).toMatchObject({ status: "unsupported", checks: [{ field: "type", status: "unchecked" }] });
    }
  });
  it("separates a buyer PO, buyer routing ID and seller order name", () => {
    const r = compare({}, { ...parsed, buyerReference: "PO-072", orderReference: undefined, salesOrderReference: "PO-072" });
    expect(which(r, "po")).toMatchObject({ status: "different", reason: "missing", order: "PO-072" });
    expect(which(r, "reference")).toMatchObject({ status: "different", order: "#42" });
    expect(which(compare({ poNumber: "PO-72" }), "po")?.status).toBe("different");
    expect(compare({ poNumber: null }).status).toBe("partial");
  });
  it("reports an item replaced at the same price and both sides of an unmatched pair", () => {
    const r = compare({ lines: [{ ...order.lines![0]!, sku: "1" }, order.lines![1]!] });
    expect(r.status).toBe("review");
    expect(r.checks.filter(c => c.status === "different")).toEqual([
      { field: "sku", status: "different", sku: "001", invoice: "001" },
      { field: "sku", status: "different", sku: "1", order: "1" },
    ]);
  });
  it("reports offsetting price and quantity changes and a different VAT rate", () => {
    const r = compare({ lines: [order.lines![0]!, { sku: "100", quantity: 1, unitPrice: 20, taxRate: 7 }] });
    expect(which(r, "total")?.status).toBe("match");
    expect(r.checks.filter(c => c.status === "different").map(c => c.field)).toEqual(["quantity", "price", "rate"]);
  });
  it("never pairs on a blank, repeated, substitute or incomplete item identifier", () => {
    for (const r of [
      compare({ linesComplete: false }),
      compare({ lines: [{ sku: " ", quantity: 1 }] }),
      compare({ lines: [...order.lines!, order.lines![0]!] }),
      compare({}, { ...parsed, lines: [parsed.lines[0]!, parsed.lines[0]!] }),
      compare({}, { ...parsed, lines: [{ ...parsed.lines[0]!, sellerItemId: undefined, buyerItemId: "100" }] }),
    ]) {
      expect(r.status).toBe("partial");
      expect(which(r, "sku")?.status).toBe("unchecked");
      expect(which(r, "price")).toBeUndefined();
    }
  });
  it("does not compare bulk pricing, services by hour, tax-inclusive pricing or ambiguous quantities", () => {
    const r = compare({}, { ...parsed, lines: [{ ...parsed.lines[0]!, baseQuantity: 2 }, { ...parsed.lines[1]!, unitCode: "HUR" }] });
    expect(which(r, "price", "100")?.reason).toBe("unit");
    expect(which(r, "quantity", "001")?.reason).toBe("unit");
    for (const taxesIncluded of [undefined, true]) {
      const t = compare({ taxesIncluded });
      expect(t.status).toBe("partial");
      expect(which(t, "price")?.reason).toBe("taxBasis");
    }
  });
  it("distinguishes explicit freight and discounts from bundled charges or undocumented price adjustments", () => {
    const rich = fromXml({
      ...invoice,
      charges: [{ reasonCode: "FC", vatRate: 19, vatCategory: "S", amount: 1.3 }],
      allowances: [0.1, 0.2].map(amount => ({ reasonCode: "95", vatCategory: "S", vatRate: 19, amount })),
    });
    const r = compare({ amount: "30.94", tax: "4.94", discount: "0.30", shipping: "1.30" }, rich);
    expect(r.status).toBe("matched");
    expect(which(compare({ shipping: "0.90" }, rich), "shipping")?.status).toBe("different");
    expect(which(compare({ discount: "0.10" }, rich), "discount")?.status).toBe("different");
    expect(which(compare({ shipping: "1" }), "shipping")?.reason).toBe("allocation");
    expect(which(compare({ discount: "1" }), "discount")?.reason).toBe("allocation");
    expect(which(compare({}, { ...rich, charges: [{ ...rich.charges![0]!, reasonCode: "SH" }] }), "shipping")?.reason).toBe("allocation");
  });
  it("does not infer a financial mismatch from an edit or compare amounts across currencies", () => {
    const edited = compare({ changed: true, amount: "17" });
    expect(edited.status).toBe("partial");
    expect(which(edited, "total")?.reason).toBe("changed");
    const other = compare({ currencyCode: "USD", amount: "150" });
    expect(other.status).toBe("review");
    expect(which(other, "currency")?.status).toBe("different");
    expect(which(other, "total")?.reason).toBe("currency");
    expect(which(other, "price")?.reason).toBe("currency");
  });
  it("leaves fractional quantities, incomplete rates and imprecise prices unchecked", () => {
    const lines = Object.freeze([
      Object.freeze({ ...order.lines![0]!, taxRate: undefined, quantity: 0.5, unitPrice: "5.0000001" }),
      Object.freeze({ ...order.lines![1]!, unitPrice: "10.000001" }),
    ]);
    const r = compare({ lines });
    expect(which(r, "quantity", "001")?.reason).toBe("unit");
    expect(which(r, "rate", "001")?.status).toBe("unchecked");
    expect(which(r, "price", "001")?.status).toBe("unchecked");
    expect(which(r, "price", "100")?.status).toBe("different");
    expect(compare({ lines, linesComplete: undefined }).status).toBe("partial");
  });
  it("refuses missing, unsafe or invalid amounts without rounding away a cent", () => {
    for (const amount of ["", " 29.75", "2.975e1", "29.751", "1000000000000", NaN, Infinity]) {
      expect(which(compare({ amount }), "total")?.status).toBe("unchecked");
    }
    expect(which(compare({ amount: "29.74" }), "total")?.status).toBe("different");
    expect(which(compare({ tax: "4.74" }), "tax")?.status).toBe("different");
    expect(which(compare({ tax: "4.75" }, { ...parsed, declaredTotals: { ...parsed.declaredTotals, taxTotalsInInvoiceCurrency: 2 } }), "tax")?.status).toBe("unchecked");
  });
});
