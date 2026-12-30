import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareFinancialRecords as compare, type FinancialRecords } from "./financial-comparison.js";

const sellerVatId = "DE123456789";
const trustedIbans = ["DE02 1203 0000 0000 2020 51"];
const lines = [
  { sellerItemId: "ONE", quantity: "10", unitCode: "HUR", unitPrice: "300", baseQuantity: "2" },
  { sellerItemId: "TWO", quantity: "5", unitCode: "C62", unitPrice: "24.950" },
];
const purchaseOrder = { reference: "BEST-2026-0451", currency: "EUR", lines };
const historicalPrices = lines.map(l => ({ ...l, currency: "EUR" }));
const records: FinancialRecords = { sellerVatId, trustedIbans, purchaseOrder, historicalPrices };
const bank = { sellerVatId, trustedIbans };
const fixture = (name: string) => readFileSync(new URL("../fixtures/xrechnung-" + name + ".xml", import.meta.url), "utf8");

for (const syntax of ["cii", "ubl"]) describe(syntax + " local financial comparison", () => {
  const cii = syntax === "cii";
  const original = fixture(syntax + "-minimal");
  const item = (sku: string) => cii ? "<ram:SellerAssignedID>" + sku + "</ram:SellerAssignedID>"
    : "<cac:SellersItemIdentification><cbc:ID>" + sku + "</cbc:ID></cac:SellersItemIdentification>";
  let pos = 0;
  const xml = original.replace(cii ? /<ram:SpecifiedTradeProduct>/g : /<cac:ClassifiedTaxCategory>/g, tag => {
    const id = item(lines[pos++]!.sellerItemId);
    return cii ? tag + id : id + tag;
  });

  it("compares the order, history and supplier payee account in memory", () => {
    const result = compare(new TextEncoder().encode(xml), records);
    expect(result.status).toBe("matched");
    expect(result.checks.map(c => c.field)).toEqual(["supplier", "bank", "order", "price", "quantity", "price", "quantity", "history", "history"]);
    expect(JSON.stringify(result)).not.toMatch(/DE02|DE123|BEST-2026|24\.95|ONE|TWO/);
  });
  it("flags a valid but unknown destination even alongside a trusted one", () => {
    const section = cii ? /<ram:SpecifiedTradeSettlementPaymentMeans>[\s\S]*?<\/ram:SpecifiedTradeSettlementPaymentMeans>/
      : /<cac:PaymentMeans>[\s\S]*?<\/cac:PaymentMeans>/;
    const changed = xml.replace(section, s => s + s.replace("DE02120300000000202051", "DE89370400440532013000"));
    const result = compare(changed, bank);
    expect(result.status).toBe("review");
    expect(result.checks[1]).toMatchObject({ field: "bank", status: "different" });
    expect(JSON.stringify(result)).not.toContain("DE89");
    expect(compare(changed, { sellerVatId, trustedIbans: [...trustedIbans, "DE89370400440532013000"] }).status).toBe("matched");
  });
  it("rejects ambiguous or invalid bank evidence and never equates a missing account to a trusted one", () => {
    expect(compare(xml, { sellerVatId, trustedIbans: [] }).status).toBe("partial");
    expect(compare(xml, { sellerVatId, trustedIbans: ["bad"] }).status).toBe("partial");
    expect(compare(xml.replace("DE02120300000000202051", ""), bank).status).toBe("partial");
    expect(compare(xml.replace("DE02120300000000202051", "DE02120300000000202052"), bank).status).toBe("partial");
  });
  it("uses exact price ratios, including sub-cent digits beyond double precision", () => {
    const changed = xml.replace(">150.00<", ">150.00000000000000001<");
    expect(compare(changed, records).checks.filter(c => c.status === "different").map(c => [c.field, c.line]))
      .toEqual([["price", 1], ["history", 1]]);
    const base = cii ? '<ram:BasisQuantity unitCode="HUR">2</ram:BasisQuantity>' : '<cbc:BaseQuantity unitCode="HUR">2</cbc:BaseQuantity>';
    const doubled = xml.replace(">150.00<", ">300.00<").replace(cii ? "</ram:ChargeAmount>" : "</cbc:PriceAmount>", "$&" + base);
    expect(compare(doubled, records).status).toBe("matched");
    expect(compare(doubled.replace(base, base.replace("HUR", "KGM")), records).status).toBe("partial");
  });
  it("sums split deliveries against the remaining approved quantity", () => {
    const cost = cii ? /<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/
      : /<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/;
    const split = xml.replace(cost, s => s.replace(">10.0000<", ">7.01<") + s.replace(">10.0000<", ">2.99<"));
    expect(compare(split, records).status).toBe("matched");
    const over = compare(split.replace(">2.99<", ">2.9900000000000001<"), records);
    expect(over.checks.filter(c => c.status === "different")).toMatchObject([{ field: "quantity", line: 2 }]);
  });
  it("matches explicit order lines without relying on invoice line positions or product descriptions", () => {
    let i = 0;
    const orders = original.replace(cii ? /<ram:SpecifiedLineTradeAgreement>/g : /<cac:Item>/g, tag => {
      const id = ++i * 10;
      return cii ? tag + '<ram:BuyerOrderReferencedDocument><ram:LineID>' + id + '</ram:LineID></ram:BuyerOrderReferencedDocument>'
        : '<cac:OrderLineReference><cbc:LineID>' + id + '</cbc:LineID></cac:OrderLineReference>' + tag;
    });
    const byRef = lines.map(({ sellerItemId, ...rest }, idx) => ({ ...rest, orderLineReference: String(10 * (idx + 1)) })).reverse();
    expect(compare(orders, { sellerVatId, purchaseOrder: { ...purchaseOrder, lines: byRef } }).status).toBe("matched");
    const withReference = orders.replace(cii ? "<ram:LineID>10" : "</cac:OrderLineReference>",
      cii ? "<ram:IssuerAssignedID>UNRELATED</ram:IssuerAssignedID>$&"
        : "<cac:OrderReference><cbc:ID>UNRELATED</cbc:ID></cac:OrderReference>$&");
    const po = { sellerVatId, purchaseOrder: { ...purchaseOrder, lines: byRef } };
    expect(compare(withReference, po).status).toBe("review");
    expect(compare(withReference.replace("UNRELATED", purchaseOrder.reference), po).status).toBe("matched");
    const repeated = orders.replace(cii ? /<ram:SpecifiedTradeProduct>/g : /<cac:ClassifiedTaxCategory>/g,
      tag => cii ? tag + item("ONE") : item("ONE") + tag);
    const repeatedRows = byRef.map(row => ({ ...row, sellerItemId: "ONE" }));
    expect(compare(repeated, { sellerVatId, purchaseOrder: { ...purchaseOrder,
      lines: [...repeatedRows, { ...repeatedRows[0]!, orderLineReference: "30" }] } }).status).toBe("matched");
    const conflict = orders.replace(cii ? "<ram:SpecifiedTradeProduct>" : "<cac:ClassifiedTaxCategory>",
      tag => cii ? tag + item("TWO") : item("TWO") + tag);
    const conflictingRows = [{ ...byRef[0]!, sellerItemId: "TWO" }, byRef[1]!];
    expect(compare(conflict, { sellerVatId, purchaseOrder: { ...purchaseOrder, lines: conflictingRows } }).status).toBe("partial");
    expect(compare(original, records).status).toBe("partial");
    expect(compare(xml, { sellerVatId, historicalPrices: [...historicalPrices, historicalPrices[0]!] }).status).toBe("partial");
    expect(compare(xml, { sellerVatId, purchaseOrder: { ...purchaseOrder, lines: [...lines, lines[0]!] } }).status).toBe("partial");
  });
  it("rejects unknown record fields and duplicate order keys without suppressing a bank conflict", () => {
    for (const record of [
      { sellerVatId, purchaseOrder, trustedIBANs: trustedIbans },
      { ...bank, purchaseOrders: [purchaseOrder] },
      { ...bank, purchaseOrder: { ...purchaseOrder, extra: "unknown" } },
      { ...bank, purchaseOrder: { ...purchaseOrder, lines: lines.map(l => ({ ...l, orderLineReference: "same" })) } },
      { ...bank, purchaseOrder: { ...purchaseOrder, lines: lines.map(l => ({ ...l, qty: "2" })) } },
      { ...bank, historicalPrices: historicalPrices.map(l => ({ ...l, price: "1" })) },
    ]) expect(compare(xml, record).status).toBe("partial");
    const check = compare(xml, { sellerVatId, trustedIbans: ["bad", "DE89370400440532013000"] });
    expect(check.status).toBe("review");
    expect(check.checks[1]?.action).toContain("Pause payment");
    expect(compare(xml, { sellerVatId, trustedIbans: ["bad", ...trustedIbans] }).status).toBe("partial");
  });
  it("blocks unrelated supplier and order records before reporting any price match", () => {
    const mismatch = compare(xml, { ...records, sellerVatId: "DE999999999" });
    expect(mismatch.status).toBe("review");
    expect(mismatch.checks).toHaveLength(1);
    expect(compare(xml, { ...records, sellerVatId: "" }).status).toBe("partial");
    expect(compare(xml, { sellerVatId }).status).toBe("partial");
    expect(compare(xml, { sellerVatId, purchaseOrder: { ...purchaseOrder, currency: "USD" } }).status).toBe("review");
    expect(compare(xml, { sellerVatId, purchaseOrder: { ...purchaseOrder, reference: "other" } }).status).toBe("review");
    expect(compare(xml, { sellerVatId, historicalPrices: historicalPrices.map(row => ({ ...row, currency: "USD" })) }).status).toBe("partial");
  });
  it("does not compare a credit, an unreadable file or malformed records", () => {
    expect(compare(fixture(syntax + "-credit-note"), records).status).toBe("unsupported");
    expect(compare("<bad", records).status).toBe("unsupported");
    expect(compare(xml, null as unknown as FinancialRecords).status).toBe("partial");
    expect(compare(xml, { sellerVatId, purchaseOrder: { ...purchaseOrder, lines: [null as never] } }).status).toBe("partial");
  });
});
