import { describe, expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate, validateInput } from "./index.js";
import { clean, cleanLine, withInvoice } from "./testkit.js";
import type { InvoiceInput } from "./types.js";

const address = { countryCode: "NL", city: "Utrecht", postalCode: "3511 AA", line1: "Voorbeeld 1" };
const seller = { ...clean.seller, address };
const buyer = { ...clean.buyer, address };
const nl = (options: Partial<InvoiceInput>) => withInvoice({ profile:"peppol-bis-3", seller, buyer, ...options });

for (const syntax of ["ubl", "cii"] as const) describe("Dutch Peppol " + syntax, () => {
  const generate = syntax === "ubl" ? generateXRechnungUBL : generateCii;
  const expectRule = (inv: InvoiceInput, rule: string, fires: boolean) => {
    for (const result of [validateInput(inv,{syntax}), validate(generate(inv))]) {
      expect(result.errors.some(e=>e.rule===rule), rule + " in " + syntax).toBe(fires);
    }
  };
  it("requires the original invoice for credits, including when the invoice number itself is present", () => {
    const credit = nl({invoiceTypeCode:"381"});
    expectRule(credit, "NL-R-001", true);
    expectRule({...credit, precedingInvoices:[{invoiceNumber:"ORD-INV-1"}]}, "NL-R-001", false);
    expectRule(nl({}), "NL-R-001", false);
  });
  it("checks the right address and leaves foreign addresses alone", () => {
    const incomplete = { ...address, line1:undefined, line2:"Other detail" };
    expectRule(nl({seller:{...seller,address:incomplete}}),"NL-R-002",true);
    expectRule(nl({buyer:{...buyer,address:incomplete}}),"NL-R-004",true);
    expectRule(nl({buyer:clean.buyer}),"NL-R-004",false);
    const taxRepresentative = { name:"Representative", vatId:"NL123", address:incomplete };
    expectRule(nl({taxRepresentative}),"NL-R-006",true);
    expectRule(nl({taxRepresentative:{...taxRepresentative,address:{...incomplete,countryCode:"BE"}}}),"NL-R-006",false);
    for(const id of ["NL-R-002","NL-R-004","NL-R-006"]) expectRule(nl({taxRepresentative:{...taxRepresentative,address}}),id,false);
  });
  it("limits buyer legal registration schemes only for Dutch domestic supplies and only when provided", () => {
    const registered = { ...buyer, legalRegistrationId:"12345678" };
    for(const scheme of ["0106","0190","0088",undefined])
      expectRule(nl({buyer:{...registered, legalRegistrationSchemeId:scheme}}),"NL-R-005",scheme!=="0106"&&scheme!=="0190");
    expectRule(nl({}),"NL-R-005",false);
    expectRule(nl({buyer:{...registered, address:clean.buyer.address}}),"NL-R-005",false);
    expectRule(nl({seller:clean.seller, buyer:registered}),"NL-R-005",false);
  });
  it("requires a method only for a payment from buyer to seller", () => {
    for(const invoiceTypeCode of ["380","381"]) for(const quantity of [-2,0,2]) {
      const inv = nl({invoiceTypeCode,payment:undefined,lines:[cleanLine({quantity})]});
      expectRule(inv,"NL-R-007",invoiceTypeCode==="381" ? quantity<0 : quantity>0);
    }
  });
  it("limits Dutch domestic payments, preserving other profiles and foreign sellers", () => {
    for (const meansCode of ["30","48","49","57","58","59","10","31"]) {
      const inv = nl({payment:{meansCode}});
      expectRule(inv,"NL-R-008",["10","31"].includes(meansCode));
      expectRule({...inv, buyer:clean.buyer},"NL-R-008",false);
      expectRule({...inv, seller:clean.seller},"NL-R-008",false);
      expectRule({...inv, profile:syntax==="cii" ? "xrechnung-cii" : "xrechnung-ubl"},"NL-R-008",false);
    }
  });
});
