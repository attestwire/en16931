import { describe, expect, test, vi } from "vitest";
import {
  compareRecoveryReports,
  reconcileShopifyCsv,
  recoveryCsv,
  recoveryHeaders,
  RecoveryCsvError,
} from "./recovery-csv.js";

const head = "Name,Currency,Total,Financial Status,Refunded Amount,Test,Cancelled at";
const docs = "Order,Invoice Number,Type,Currency,Total";
function compare(sales: string, entries: string) {
  return reconcileShopifyCsv(head + "\n" + sales, docs + "\n" + entries);
}
const sale = "#1001,EUR,100.00,paid,0,false,";
const inv = "#1001,A1001,Invoice,EUR,100";
const second = "#1002,EUR,11.00,paid,0,false,";
const secondInv = "#1002,A1002,Invoice,EUR,11.00";

describe("Read-only comparison of order and document exports", () => {
  test("Shopify continuation rows, multiline notes, quoted field, no sensitive columns in reports", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      const orders = [
        "\uFEFFName,Id,Lineitem quantity,Lineitem SKU,Lineitem name,Email,Financial Status,Currency,Total,Refunded Amount,Test,Cancelled at",
        '#1001,1001,1,L1,"Frame, ""large""\nsize",buyer@test.invalid,paid,EUR,100,0,false,',
        "#1001,,5,L2,Product 2,,,,,,,",
        ",,4,L3,Product 3,,,,,,,",
        "#1002,1002,1,L1,Product 1,client@test.invalid,paid,EUR,11,0,false,",
        "",
      ].join("\r\n");
      const report = reconcileShopifyCsv(orders, docs + "\n" + inv + "\n" + secondInv);
      expect(report).toMatchObject({
        orders: 2,
        documents: 2,
        matched: 2,
        review: 0,
        excluded: 0,
        findings: [],
        counts: {},
        warnings: [],
      });
      expect(JSON.stringify(report)).not.toMatch(/buyer|invalid|Product|Frame/);
      expect(recoveryCsv(report)).not.toMatch(/buyer|invalid|Product|Frame/);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  test("blank lines, CR, German decimal amounts, custom headings, tab delimiters", () => {
    const o =
      "\nBestell-ID;Gesamtbetrag;Währung;Erstatteter Betrag;Test;Zahlungsstatus\r000012;18,18;EUR;0,01;nein;teilweise erstattet\r";
    const d =
      "Bestellnummer\tRechnungsnummer\tBelegart\tBruttobetrag\tWährung\n000012\t001\tRechnung\t18,18\teur\n000012\t02\tGutschrift\t-0,01\tEUR";
    const report = reconcileShopifyCsv(o, d, { orders: { order: "Bestell-ID" }, locale: "de" });
    expect(report).toMatchObject({ matched: 1, matchedOrders: ["000012"], warnings: [] });
    expect(recoveryCsv(report)).toContain("Nächster Schritt");
    expect(recoveryHeaders(d)).toEqual([
      "Bestellnummer",
      "Rechnungsnummer",
      "Belegart",
      "Bruttobetrag",
      "Währung",
    ]);
  });
  test("maps invoice data explicitly and distinguishes decimal comma from a delimiter", () => {
    const r = reconcileShopifyCsv('Ref,Price,Cur\nA,"0,30",EUR', "Sale No,Ref,Cur,Price\nA,Z,EUR,0.30", {
      orders: { order: "Ref", total: "Price", currency: "Cur" },
      documents: { order: "Sale No", number: "Ref", currency: "Cur", total: "Price" },
    });
    expect(r).toMatchObject({ matched: 1, checks: { refunds: false, status: false, testOrders: false } });
    expect(r.warnings.length).toBeGreaterThanOrEqual(3);
    expect(recoveryCsv(r)).toContain("No test order column");
  });
  test("ambiguous headers and reusing a column never silently select a column", () => {
    const o = "Order,Name,Currency,Total\nZ,A,EUR,1";
    const d = "Order,Document,Total,Currency\nA,B,1,EUR";
    expect(() => reconcileShopifyCsv(o, d)).toThrow(/Orders.*column/);
    expect(reconcileShopifyCsv(o, d, { orders: { order: "Name" } }).matched).toBe(1);
    expect(() =>
      reconcileShopifyCsv(o, d, {
        orders: { order: "Name" },
        documents: { order: "Document", number: "Document" },
      }),
    ).toThrow(/Documents.*column/);
    expect(() => reconcileShopifyCsv(o, d, { orders: { order: "unknown" } })).toThrow(RecoveryCsvError);
  });
  test("exact reference only, no inferred # prefix, case changes or matching by amount", () => {
    const report = compare(sale, inv.replace("#1001", "1001"));
    expect(report.review).toBe(2);
    expect(report.counts).toEqual({ missing_invoice: 1, orphan_document: 1 });
    expect(report.warnings.join(" ")).toContain("No order numbers match");
  });
  test("reference grouping and multiple distinct reasons never inflate the review total", () => {
    const r = compare(sale + "\n" + second, [inv, inv, secondInv.replace("A1002", "A1001")].join("\n"));
    expect(r).toMatchObject({
      orders: 2,
      matched: 0,
      review: 2,
      eligible: false,
      ambiguous: true,
      counts: { duplicate_document: 2 },
    });
    expect(r.findings).toHaveLength(2);
  });
  test("multiple invoices are candidates for split deliveries and replacements, never auto-confirmed", () => {
    const r = compare(sale, "#1001,A,Invoice,EUR,40\n#1001,B,Invoice,EUR,60");
    expect(r.counts).toEqual({ multiple_invoices: 1 });
    expect(r.findings[0]?.action).toContain("split deliveries");
  });
  test("never add together different currencies or report a false arithmetic discrepancy", () => {
    const r = compare(sale, inv.replace("EUR,100", "USD,98"));
    expect(r.counts).toEqual({ currency: 1 });
  });
  test("distinguishes a one-cent discrepancy from IEEE-754 arithmetic", () => {
    const r = compare(sale, inv.replace("EUR,100", "EUR,99.99"));
    expect(r.findings[0]?.message).toContain("difference EUR 0.01");
    expect(r.matched).toBe(0);
  });
  test("paid status, cancellations and test orders are handled independently", () => {
    const r = compare(
      [
        sale,
        second.replace("false", "true"),
        "#1003,EUR,15,pending,0,false,",
        "#1004,EUR,45,paid,0,false,2026-01-01",
        "#1005,EUR,45,paid,0,true,",
        "#1006,EUR,45,voided,0,false,",
        "#1007,EUR,45,partially_paid,0,false,",
      ].join("\n"),
      [inv, secondInv, "#1006,I6,Invoice,EUR,45"].join("\n"),
    );
    expect(r).toMatchObject({
      orders: 7,
      matched: 1,
      review: 3,
      excluded: 3,
      counts: { test_order: 1, excluded_order: 1, status_unchecked: 1 },
    });
  });
  test("refund compared separately, mixed signs and multiple credits", () => {
    const o = "#1001,EUR,100.00,partially_refunded,0.30,false,";
    const d = inv + "\n#1001,C1,credit note,EUR,-0.10\n#1001,C2,381,EUR,0.20";
    expect(compare(o, d).matched).toBe(1);
    expect(compare(o, inv).counts).toEqual({ missing_credit: 1 });
    expect(compare(o, d.replace("EUR,0.20", "EUR,0.19")).counts).toEqual({ credit_amount: 1 });
    expect(compare(o, d.replace("C2", "C1")).counts).toEqual({ duplicate_document: 1 });
    expect(compare(sale, d).counts).toEqual({ unexpected_credit: 1 });
    expect(compare(o.replace(",0.30,", ",,"), d).counts).toEqual({ credit_unchecked: 1 });
    expect(compare(o.replace(",0.30,", ",0,"), inv).counts).toEqual({ credit_unchecked: 1 });
    expect(
      reconcileShopifyCsv(head + "\n" + o, "Order,Invoice,Total,Currency\n#1001,A,100,EUR").counts,
    ).toEqual({ credit_unchecked: 1 });
  });
  test("disappearing rows, cancellations and narrower reruns cannot claim resolution", () => {
    const before = compare(sale + "\n" + second, inv);
    expect(compareRecoveryReports(before, compare(sale + "\n" + second, inv + "\n" + secondInv))).toEqual({
      resolved: 1,
      remaining: 0,
      added: 0,
      unverified: 0,
    });
    expect(compareRecoveryReports(before, compare(sale, inv)).unverified).toBe(1);
    expect(
      compareRecoveryReports(before, compare(sale + "\n" + second.replace("paid", "voided"), inv))
        .unverified,
    ).toBe(1);
    expect(
      compareRecoveryReports(before, compare(sale + "\n" + second, inv.replace("EUR,100", "EUR,20"))),
    ).toEqual({ resolved: 0, remaining: 1, added: 1, unverified: 0 });
    const narrower = reconcileShopifyCsv("Name,Currency,Total\n#1002,EUR,11", docs + "\n" + secondInv);
    expect(compareRecoveryReports(before, narrower).unverified).toBe(1);
  });
  test("no formula-bearing identifiers or control characters in downloaded rows", () => {
    const r = compare(
      sale.replace("#1001", "=2+2"),
      inv.replace("#1001", "=2+2").replace("A1001", '"@X,""y"""').replace("EUR,100", "EUR,11"),
    );
    const csv = recoveryCsv(r);
    expect(csv).toContain(`"'=2+2","'@X,""y"""`);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(4);
    for (const id of ["＋SUM(A1)", "\u200b-1", "@cmd", "+22", "-123"]) {
      r.findings[0]!.order = id;
      expect(recoveryCsv(r)).toContain(`"'${id}"`);
    }
  });
  test.each([
    "",
    "a,b",
    "a,a\n1,2",
    "a,\n1,2",
    "a,b\n1,2,3",
    'a,b\n1,"2',
    'a,b\n1,"invalid"x',
    "a,b\nx\0,y",
    "a,b\n1,\uFFFD",
  ])("rejects malformed or empty file %j", (input) => {
    expect(() => reconcileShopifyCsv(input, docs + "\n" + inv)).toThrow(RecoveryCsvError);
  });
  test.each(["1e2", "12.345", "1.234,56", "-10", "$10", "NaN", "Infinity", "12 345", ""])(
    "rejects ambiguous amount %j",
    (input) => {
      expect(() => compare(sale.replace("100.00", input), inv)).toThrow(RecoveryCsvError);
    },
  );
  test("fails closed on conflicting or incomplete records without echoing cell contents", () => {
    expect(() => compare(sale + "\n" + sale, inv)).toThrow(/totals repeat/);
    expect(() => compare(sale, inv.replace("Invoice", "Void"))).toThrow(/document type/);
    expect(() => compare(sale, inv.replace("A1001", ""))).toThrow(/document number/);
    expect(() => compare(sale, inv.replace("EUR", "€"))).toThrow(/currency/);
    expect(() => compare(sale, inv.replace("Invoice", "buyer@test.invalid"))).not.toThrow(/buyer@test/);
    expect(() => compare(sale, inv.replace("1001,A", "1001\u202e,A"))).toThrow(RecoveryCsvError);
  });
  test("enforces file, column, row and total cell limits", () => {
    expect(() => recoveryHeaders("a,b\n" + "é".repeat(5_000_000))).toThrow(/10 MB/);
    expect(() => recoveryHeaders("a,".repeat(201) + "b")).toThrow(/200 columns/);
    expect(() => reconcileShopifyCsv("a,b\n" + "1,2\n".repeat(25001), "")).toThrow(/25,000/);
    const header = Array.from({ length: 100 }, (_, i) => "H" + i).join(",");
    expect(() => reconcileShopifyCsv(header + "\n" + ("0,".repeat(99) + "0\n").repeat(5001), "")).toThrow(
      /500,000/,
    );
  });
});

test("only datasets with overlapping references and a concrete review item qualify", () => {
  expect(compare(sale, inv)).toMatchObject({ linked: 1, eligible: false });
  expect(compare(sale, secondInv)).toMatchObject({ linked: 0, eligible: false });
  expect(compare(sale + "\n" + second, inv)).toMatchObject({ linked: 1, eligible: true });
  expect(compare(sale.replace("paid", "unknown"), inv)).toMatchObject({ linked: 1, eligible: false });
  const prior = compare(sale, inv.replace("EUR,100", "EUR,99"));
  const after = reconcileShopifyCsv(
    head.replace(",Cancelled at", "") + "\n" + sale.slice(0, -1),
    docs + "\n" + inv,
  );
  expect(compareRecoveryReports(prior, after).unverified).toBe(1);
});

describe("Order overlap and report eligibility are separate", () => {
  test.each([
    sale.replace("false", "true"),
    sale.replace("paid", "voided"),
    sale.replace("paid", "authorized"),
    sale.replace("paid", "unknown"),
    sale.replace("false", "?"),
    sale + "2026-12-01",
  ])("test, excluded or ambiguous status alone never qualifies (%#)", (input) => {
    const report = compare(input + "\n" + second, inv);
    expect(report).toMatchObject({ linked: 1, liveLinked: 0, eligible: false });
  });
  test("confirmed paid or refunded orders are counted once, independently of findings", () => {
    const rows = [sale, second.replace("paid,0", "partially_refunded,2"), "#3,EUR,1,paid,0,true,"].join("\n");
    const entries = [inv, secondInv, "#1002,C,Credit Note,EUR,2", "#3,I3,Invoice,EUR,1"].join("\n");
    expect(compare(rows, entries)).toMatchObject({ linked: 3, liveLinked: 2, eligible: true });
    expect(compare(sale, inv + "\n" + inv)).toMatchObject({ linked: 1, liveLinked: 1, eligible: false, ambiguous: true });
  });
  test("missing status cannot confirm a live overlap", () => {
    const report = reconcileShopifyCsv("Name,Currency,Total\n#1001,EUR,100", docs + "\n" + inv);
    expect(report).toMatchObject({ linked: 1, liveLinked: 0, checks: { status: false } });
    const known = reconcileShopifyCsv("Name,Currency,Total,Financial Status\n#1001,EUR,100,paid", docs + "\n" + inv);
    expect(known).toMatchObject({ linked: 1, liveLinked: 1, checks: { testOrders: false } });
  });
});
