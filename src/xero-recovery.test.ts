import { describe, expect, test } from "vitest";
import {
  reconcileShopifyCsv, compareRecoveryReports, recoveryCsv, RecoveryCsvError, type RecoveryOptions,
} from "./recovery-csv.js";
import { reconcileShopifyOrders } from "./shopify-recovery.js";

// Synthetic sales exports, including Xero's one-row-per-item shape.
// https://central.xero.com/0/article/Export-invoices-and-bills
const orderHeader = "Name,Currency,Total,Financial Status,Refunded Amount,Test,Cancelled at";
const paid = orderHeader + "\n#001,EUR,100,paid,0,false,";
const refund = orderHeader + "\n#001,EUR,100,partially_refunded,25,false,";
const ledger = "Reference,InvoiceNumber,Currency,Total";
const header = ledger + ",Description,Status,Type,ContactName,LineAmount,TaxAmount";
const one = "#001,INV-1,EUR,100,A,Paid,Sales Invoice,Customer,35,5";
const two = "#001,INV-1,EUR,100,B,Paid,Sales Invoice,Customer,50,10";
const full = [header, one, two].join("\n");
const credits = "Reference,CreditNoteNumber,Currency,Total,Type\n#001,CN-2,EUR,-25,Sales Credit Note";
const xero = { posting: "per-order", basis: "document" } as const;
const line = { ...xero, basis: "line" } as const;
const run = (csv: string, opts: RecoveryOptions = { xero }) => reconcileShopifyCsv(paid, csv, opts);

describe("Xero order-level reconciliation", () => {
  test("normalizes repeated document totals once in native Shopify mode and keeps private fields local", () => {
    const amount = (amount: string) => ({ presentmentMoney: { currencyCode: "EUR", amount } });
    const report = reconcileShopifyOrders([{
      name: "#001", test: false, cancelledAt: null, displayFinancialStatus: "PARTIALLY_REFUNDED",
      totalPriceSet: amount("100"), totalRefundedSet: amount("25"),
    }], full, { xero: { ...xero, credits } });
    expect(report).toMatchObject({ documents: 2, matched: 1, review: 0, eligible: false, warnings: [] });
    expect(JSON.stringify(report) + recoveryCsv(report)).not.toContain("Customer");
  });
  test("distinct gross line amounts require explicit choice", () => {
    const csv = ledger + "\n#001,I,EUR,40\n#001,I,EUR,60";
    expect(() => run(csv)).toThrow(/another item/);
    expect(run(csv, { xero: line })).toMatchObject({ documents: 1, matched: 1, eligible: false });
  });
  test("supports European decimals, repeated totals with item identities, and custom credit columns", () => {
    const r = reconcileShopifyCsv(refund,
      "Reference;*InvoiceNumber;Currency;Total;LineItemID\n#001;01;EUR;100,00;A\n#001;01;EUR;100;B",
      { xero: { ...xero, credits: "Ref;CN;Currency;Total\n#001;G;EUR;25,00",
        creditDocuments: { number: "CN", order: "Ref" } } });
    expect(r.matched).toBe(1);
  });
  test("unconfirmed credits do not imply missing credit notes or paid eligibility", () => {
    const report = reconcileShopifyCsv(refund, full, { xero });
    expect(report).toMatchObject({ eligible: false, counts: { credit_unchecked: 1 }, checks: { refunds: false } });
    expect(report.warnings[0]).toMatch(/credit note export/);
    const combined = reconcileShopifyCsv(refund, full, { xero: { ...xero, combined: true } });
    expect(combined).toMatchObject({ eligible: true, counts: { missing_credit: 1 } });
    expect(compareRecoveryReports(combined, report).resolved).toBe(0);
  });
  test("combined files need explicit type and support partial credits", () => {
    const csv = ledger + ",Type\n#001,I,EUR,100,ACCREC\n#001,A,EUR,-10,ACCRECCREDIT\n#001,B,EUR,15,Credit Note";
    const opts = { xero: { ...xero, combined: true } };
    expect(() => run(csv)).toThrow(/document type/);
    expect(() => run(ledger + "\n#001,I,EUR,100", opts)).toThrow(/Type/);
    expect(() => run(csv, { xero: { ...opts.xero, credits } })).toThrow(/never both/);
    expect(reconcileShopifyCsv(refund, csv, opts).matched).toBe(1);
    expect(reconcileShopifyCsv(refund, csv.replace("EUR,15", "EUR,15.01"), opts).counts).toEqual({ credit_amount: 1 });
  });
  test("separate credit file errors identify the affected input", () => {
    expect(() => run(full, { xero: { ...xero, credits: full } })).toThrow(/Credit notes.*document type/);
    expect(() => run(full, { xero: { ...xero, credits: "" } })).toThrow(/Credit notes/);
    expect(() => run(credits.replace("-25", "25").replace(",Type", "").replace(",Sales Credit Note", ""))).toThrow(RecoveryCsvError);
  });
  test("preserves exact scope, currencies and genuine separate documents", () => {
    expect(run(full.replaceAll("#001", "#1"))).toMatchObject({ linked: 0, eligible: false });
    expect(run(full.replaceAll("EUR", "GBP")).counts).toEqual({ currency: 1 });
    expect(run(full.replaceAll(",100,", ",99.99,")).counts).toEqual({ amount: 1 });
    expect(run([header, one, two.replace("INV-1", "INV-2")].join("\n")).counts).toEqual({ multiple_invoices: 1 });
    expect(reconcileShopifyCsv(paid + "\n#002,EUR,5,paid,0,false,", full, { xero })).toMatchObject({
      eligible: true, counts: { missing_invoice: 1 },
    });
  });
  test.each([
    one, two.replace("100", "10"), two.replace("EUR", "USD"), two.replace("#001", "#002"),
    two.replace("Customer", "Other"), two.replace("Paid", "Draft"), two.replace("Paid", "Voided"),
    two.replace("Sales Invoice", "Bill"), two.replace("#001", "Daily summary"),
    two.replace("#001", "Shopify Payout 22"), two.replace("#001", "#001 and #002"),
  ])("stops on ambiguous, unsupported or incomplete records (%#)", (row) => {
    expect(() => run([header, one, row].join("\n"))).toThrow(RecoveryCsvError);
  });
  test("only sales exports with gross amounts qualify", () => {
    expect(() => run(full, { xero: { ...xero, posting: "daily" as "per-order" } })).toThrow(/Daily/);
    expect(() => run(full, { xero: { ...xero, basis: "net" as "line" } })).toThrow(/gross totals/);
    expect(() => run(full, { xero, documents: { total: "LineAmount" } })).toThrow(/including tax/);
    expect(() => run(full, { xero, documents: { total: "TaxAmount" } })).toThrow(/including tax/);
    expect(() => run(full, { xero: line })).toThrow(/gross line/);
    expect(() => run(full.replace("Paid", "Draft"), { xero, locale: "de" })).toThrow(/Status/);
  });
  test("Xero's record limit counts distinct documents in each file", () => {
    const rows = Array.from({ length: 499 }, (_, i) => "#001,X" + i + ",EUR,1,Item");
    const csv = [ledger + ",Description", ...rows, "#001,X0,EUR,1,Freight"].join("\n");
    expect(run(csv).documents).toBe(499);
    expect(() => run(csv + "\n#001,X499,EUR,1,Item")).toThrow(/500/);
  });
  test.each(["40\n#001,I,EUR,60", "100\n#001,I,EUR,100"])("generic repeated totals never unlock a paid offer (%#)", (rows) => {
    const r = run("Order,Invoice Number,Currency,Total\n#001,I,EUR," + rows, {});
    expect(r).toMatchObject({ ambiguous: true, eligible: false, counts: { duplicate_document: 1 } });
    expect(r.counts.multiple_invoices).toBeUndefined();
    expect(r.warnings[0]).toMatch(/line items/);
  });
});

test("Xero US native four-decimal sales and credit totals remain exact", () => {
  const csv = [
    "InvoiceNumber,Reference,Total,Description,LineAmount,TaxAmount,Currency,Type,Status",
    "INV-33,#001,100.0000,One,30.0000,10.0000,EUR,Sales invoice,Paid",
    "INV-33,#001,100.0000,Two,50.0000,10.0000,EUR,Sales invoice,Paid",
    "CN-34,#001,-25.0000,Return,-20.0000,-5.0000,EUR,Sales credit note,Paid",
  ].join("\n");
  const opts = { xero: { ...xero, combined:true } };
  expect(reconcileShopifyCsv(refund, csv, opts)).toMatchObject({documents:2, matched:1, review:0});
  for (const bad of ["100.0010","100.0001","100.000"])
    expect(() => reconcileShopifyCsv(refund, csv.replace("100.0000", bad), opts)).toThrow();
  expect(() => reconcileShopifyCsv(refund, csv, {xero:{...line, combined:true}})).toThrow();
});
