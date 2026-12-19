import { test, expect } from "vitest";
import { validateInput, validate, generateCii, generateXRechnungUBL, runInputRules } from "./index.js";
import { clean, cleanLine } from "./testkit.js";
import type { InvoiceInput } from "./types.js";

const german = { ...clean, profile: "peppol-bis-3", dueDate: "2026-09-08" } as const;

test("selecting UBL checks domestic fields, while CII and syntax-neutral preflight stay separate", () => {
  for (const invoiceTypeCode of ["380","381"]) {
    for (const [id, patch] of [
      ["DE-R-002", {seller:{...clean.seller,contact:undefined}}],
      ["DE-R-006", {seller:{...clean.seller,contact:{...clean.seller.contact,phone:undefined}}}],
      ["DE-R-015", {buyerReference:undefined,orderReference:"PO-2"}],
      ["DE-R-010", {deliverTo:{countryCode:"DE"}}],
      ["DE-R-031", {payment:{meansCode:"49",directDebit:{mandateReference:"M-2"}}}],
    ] as const) {
      const invoice = {...german, invoiceTypeCode, ...patch};
      expect(validateInput(invoice).valid,id).toBe(true);
      expect(validateInput(invoice,{syntax:"cii"}).valid,id).toBe(true);
      expect(validate(generateCii(invoice)).valid,id).toBe(true);
      const findings = validateInput(invoice,{syntax:"ubl"}).errors;
      expect(findings.map(f=>f.rule),id).toContain(id);
      expect(runInputRules(invoice,{syntax:"ubl"}).filter(e=>e.rule===id),id).toHaveLength(1);
      expect(validate(generateXRechnungUBL(invoice)).errors.map(f=>f.rule),id).toContain(id);
      const foreign = {...invoice,buyer:{...clean.buyer,address:{...clean.buyer.address,countryCode:"AT"}}};
      expect(validateInput(foreign,{syntax:"ubl"}).errors.map(f=>f.rule),id).not.toContain(id);
    }
  }
});

test("a valid mixed-rate invoice survives its chosen export, including credit notes and rounding", () => {
  for (const profile of ["xrechnung-ubl","xrechnung-cii","facturx-en16931","en16931","peppol-bis-3"] as const) {
    for (const syntax of ["ubl","cii"] as const) {
      if (syntax==="ubl" ? ["xrechnung-cii","facturx-en16931"].includes(profile) : profile==="xrechnung-ubl") continue;
      for (const invoiceTypeCode of ["380","381"]) {
        for (const roundingAmount of [-0.01,0,0.01]) {
          const inv: InvoiceInput = {...german, profile, invoiceTypeCode, roundingAmount, paidAmount:1.23,
            lines:[cleanLine({unitPrice:1.005}),cleanLine({id:"2",unitPrice:2.675,vatRate:7})]};
          expect(validateInput(inv,{syntax}).errors).toEqual([]);
          const xml=(syntax==="ubl"?generateXRechnungUBL:generateCii)(inv);
          expect(validate(xml).errors).toEqual([]);
        }
      }
    }
  }
});

test("syntax options cannot be injected into an invoice, and malformed JSON does not throw", () => {
  const invoice = {...german, syntax:"cii", seller:{...clean.seller,contact:undefined}};
  expect(validateInput(invoice,{syntax:"ubl"}).valid).toBe(false);
  expect([invoice].map(validateInput)[0]?.valid).toBe(true);
  for (const countryCode of [false,42,{},null]) {
    const seller = {...clean.seller,address:{...clean.seller.address,countryCode:countryCode as never}};
    expect(()=>validateInput({...invoice,seller},{syntax:"ubl"})).not.toThrow();
  }
});

test("malformed lists and optional groups produce named findings before export", () => {
  const invalid = [true,1,"x",{}, { entries: "invalid" }];
  for (const key of ["allowances","charges"]) {
    for (const v of invalid) {
      const result=validateInput({...german,[key]:v}, {syntax:"ubl"});
      expect(result.errors.some(f=>f.rule==="ATW-INPUT-TYPE" && f.message.includes(key))).toBe(true);
    }
  }
  for (const value of [true,1,"text",[],[null]]) {
    for (const key of ["contact","identifier","electronicAddress"]) {
      const seller={...clean.seller,[key]:value};
      const result=validateInput({...german,seller});
      expect(result.errors.some(f=>f.rule==="ATW-INPUT-TYPE" && f.message.includes("seller."+key))).toBe(true);
    }
  }
  const withMetadata={...german, metadata:{contact:"extension", identifier:"custom"}};
  expect(validateInput(withMetadata).valid).toBe(true);
});

test("only dual-syntax profiles use the caller's export selection for card checks", () => {
  const payment = {meansCode:"48",card:{primaryAccountNumber:"411111**1111"}};
  for (const profile of ["xrechnung-cii","facturx-en16931","xrechnung-ubl","peppol-bis-3","en16931"] as const) {
    for (const syntax of ["ubl","cii",undefined] as const) {
      const invoice={...german,profile,payment};
      const result=validateInput(invoice,{syntax});
      const cii=profile==="xrechnung-cii" || profile==="facturx-en16931" ||
        ((profile==="peppol-bis-3" || profile==="en16931") && syntax==="cii");
      expect(result.valid,profile+" "+syntax).toBe(!cii);
      expect((cii ? result.errors : result.warnings).map(f=>f.rule)).toContain("BR-51");
    }
  }
});
