import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { clean, cleanLine } from "./testkit.js";
import { generateCii, generateXRechnungUBL, parseUblInvoice, validate, validateInput } from "./index.js";
import { withinUblBaseTolerance } from "./rule-kit.js";

const sample = (name: string) =>
  readFileSync(new URL("../fixtures/xrechnung-" + name + ".xml", import.meta.url), "utf8");
const errors = (xml: string) => validate(xml).errors.map(e=>e.rule);

test("group VAT by the actual rate even when the difference is less than 0.005", () => {
  for (const name of ["ubl-minimal","cii-minimal"]) {
    const xml = sample(name);
    for (const rate of ["19","19.0000","18.9999","19.0001","19.001","19.005"]) {
      const variant = xml.replace(">19.00<", ">"+rate+"<");
      expect(variant).not.toBe(xml);
      expect(errors(variant).includes("BR-S-08"), name+" "+rate).toBe(Number(rate)!==19);
      expect(errors(xml.replaceAll(">19.00<",">"+rate+"<"))).not.toContain("BR-S-08");
    }
  }
});

test("UBL requires a matching rate even when the entire group has a zero base", () => {
  const xml = sample("ubl-minimal").replaceAll(">1500.00<",">0.00<").replace(">150.00<",">0.00<");
  expect(errors(xml)).not.toContain("BR-S-08");
  expect(errors(xml.replace(">19.00<",">21.00<"))).toContain("BR-S-08");
});

test("BR-S-08 compares the signed UBL bounds against an exact decimal sum", () => {
  // KoSIT 1.6.3 UBL decision at the two edges depends on the fractional cents.
  for (let cents=0;cents<100;cents++) {
    const base = (1600+cents)/100;
    for (const sign of [-1,1]) {
      expect(withinUblBaseTolerance(base+sign*0.99,base)).toBe(true);
      expect(withinUblBaseTolerance(base+sign*1.01,base)).toBe(false);
    }
  }
  expect(withinUblBaseTolerance(17.13,16.13)).toBe(true);
  expect(withinUblBaseTolerance(17.25,16.25)).toBe(false);
  const xml = sample("ubl-minimal").replaceAll(">1500.00<",">16.13<")
    .replace(">150.00<",">1.613<").replace(">16.13<",">17.13<");
  expect(validate(xml).warnings.some(f => f.rule==="BR-S-08")).toBe(true);
});

test("BR-DEC counts trailing XML whitespace after the decimal point", () => {
  for (const [name,tag] of [["ubl-minimal",'cbc:LineExtensionAmount currencyID="EUR"'],["cii-minimal","ram:LineTotalAmount"]] as const) {
    const xml = sample(name);
    for (const value of [" 1500.00","1500.00 ","1500.00&#9;","1500.0 ","1500.000"]) {
      const variant = xml.replace("<"+tag+">1500.00<","<"+tag+">"+value+"<");
      expect(variant).not.toBe(xml);
      expect(errors(variant).includes("BR-DEC-23")).toBe(![" 1500.00","1500.0 "].includes(value));
    }
  }
});

test("tax registration satisfies presence rules without relabelling a local ID as VAT", () => {
  const xml = sample("ubl-minimal");
  for(const code of ["vat","VaT"," VAT "]) {
    const variant = xml.replace(">VAT<",">"+code+"<");
    expect(parseUblInvoice(variant).invoice.seller.vatId).toBe(parseUblInvoice(xml).invoice.seller.vatId);
    expect(errors(variant)).not.toContain("BR-S-02");
  }
  const other = xml.replace(">VAT<",">LOCAL<");
  expect(parseUblInvoice(other).invoice.seller.vatId).toBeUndefined();
  expect(errors(other)).not.toContain("BR-S-02");
  expect(errors(other)).not.toContain("BR-DE-16");
});

test("check the category of each adjustment and the reason in the actual breakdown", () => {
  const adjusted = sample("ubl-discount").replace(">S<",">AA<");
  expect(errors(adjusted)).toContain("BR-CL-17");
  for (const syntax of ["cii","ubl"]) {
    const xml = sample(syntax+"-reverse-charge");
    const noReason = xml.replace(/<[^<>]*ExemptionReason>Reverse charge<[^<>]+>/,"");
    expect(errors(noReason).filter(id=>id==="BR-AE-10")).toHaveLength(1);
    const tag = syntax==="ubl" ? "cbc:Percent" : "ram:RateApplicablePercent";
    const missingRate = xml.replaceAll("<"+tag+">0.00</"+tag+">","");
    expect(errors(missingRate)).toContain("BR-AE-05");
  }
});


test("small lines beside a large one retain every cent when the invoice is read back", () => {
  const items = Array.from({length:600},(_,i)=>cleanLine({id:String(i+2),quantity:1,unitPrice:0.01}));
  const large = cleanLine({quantity:1,unitPrice:240_000_000_000});
  for(const lines of [[large,...items],[...items,large]]) {
    const doc = {...clean,lines};
    for(const xml of [generateXRechnungUBL(doc),generateCii({...doc,profile:"xrechnung-cii"})]){
      expect(xml).toContain("240000000006.00");
      expect(errors(xml)).toEqual([]);
    }
  }
});

test("warn before an export changes the VAT rate, excluding floating point noise", () => {
  const check = (vatRate: number) => validateInput({ ...clean, lines: [cleanLine({ vatRate })] });
  const result = check(5.125);
  expect(result.valid).toBe(true);
  expect(result.warnings.find(w => w.rule === "ATW-VAT-RATE-ROUNDED")?.message).toContain("5.13%");
  expect(check(0.1 + 0.2).warnings.map(w => w.rule)).not.toContain("ATW-VAT-RATE-ROUNDED");
});

test("CII validates each party scheme and exemption code before flattening the model", () => {
  const xml = sample("cii-reverse-charge");
  const party = (id: string) => xml.replace("<ram:BuyerTradeParty>", "<ram:BuyerTradeParty>" + id);
  const local = '<ram:ID schemeID="UNKNOWN">A</ram:ID>';
  const global = '<ram:GlobalID schemeID="0088">1234567890128</ram:GlobalID>';
  expect(errors(party(local + global))).toContain("BR-CL-11");
  expect(errors(party(local))).not.toContain("BR-CL-10");
  expect(errors(party(global.replace("0088","UNKNOWN")))).toContain("BR-CL-10");
  const code = (value: string) => xml.replace(/(<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:CategoryCode>AE<\/ram:CategoryCode>)/, "$1<ram:ExemptionReasonCode>"+value+"</ram:ExemptionReasonCode>");
  expect(errors(code(" "))).toContain("BR-CL-22");
  expect(errors(code("vatex-eu-ae"))).toEqual([]);
});
