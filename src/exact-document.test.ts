import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
import { createValidationSession, deliveryReadiness, runInvoiceRegression, validate, validateInput, generateCii, generateXRechnungUBL } from "./index.js";
import { clean, cleanLine } from "./testkit.js";

// Build independent expectations from integer cents. The final digit is
// deliberately not representable by a JS number at most test sizes.
const money=(v:bigint)=>String(v/100n)+"."+String(v%100n).padStart(2,"0");
const read=(syntax:string)=>readFileSync(new URL("../fixtures/xrechnung-"+syntax+"-minimal.xml",import.meta.url),"utf8");
function documentOf(syntax:string, power:number) {
  const cents=10n**BigInt(power)+7n;
  const tax=(cents*19n+50n)/100n;
  const gross=cents+tax+10679n;
  const values:Record<string,string>={
    "10.0000":"1","150.00":money(cents),"1500.00":money(cents),
    "285.00":money(tax),"1599.80":money(cents+9980n),
    "291.99":money(tax+699n),"1891.79":money(gross),
  };
  const xml=read(syntax).replace(/>([0-9.]+)</g,(m,n)=>values[n]?">"+values[n]+"<":m);
  return {xml,cents,gross,tax};
}

for (const syntax of ["ubl","cii"]) describe(syntax+" source precision",()=>{
  for(const power of [16,18,25,48,97]) it("retains each cent at magnitude 10^"+power,()=>{
    const {xml,cents,gross,tax}=documentOf(syntax,power);
    const result=validate(xml,{mode:"strict"});
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.invoice).toBeNull();
    expect(result.invoiceTypeCode).toBe("380");
    expect(result.exactTotals).toMatchObject({
      currency:"EUR",taxExclusiveAmount:money(cents+9980n),taxAmount:money(tax+699n),
      taxInclusiveAmount:money(gross),payableAmount:money(gross),
    });
    expect(()=>JSON.stringify(result)).not.toThrow();
    const start=xml.lastIndexOf(money(gross));
    for(const offset of [-1n,1n]) {
      const changed=xml.slice(0,start)+xml.slice(start).replace(money(gross),money(gross+offset));
      for(const mode of ["strict","kosit"] as const) {
        const bad=validate(changed,{mode});
        expect(bad.valid).toBe(false);
        expect(bad.invoice).toBeNull();
        expect(bad.errors.some(e=>e.rule==="BR-CO-16")).toBe(true);
        expect(bad.exactTotals?.payableAmount).toBe(money(gross+offset));
      }
    }
  });
  it("separates receiver behaviour from exact money",()=>{
    const {xml}=documentOf(syntax,25);
    const strict=validate(xml,{mode:"strict"});
    const receiver=validate(xml,{mode:"kosit"});
    expect(strict.valid).toBe(true);
    expect(strict.verdicts?.kositAccepted).toBe(false);
    expect(receiver.valid).toBe(false);
    expect(receiver.verdicts?.strictValid).toBe(true);
    expect(receiver.errors.every(e=>!e.correction)).toBe(true);
    expect(receiver.exactTotals).toEqual(strict.exactTotals);
    expect(deliveryReadiness(receiver).nextAction).toContain("Keep the exact");
    expect(runInvoiceRegression([{id:"large",document:xml}]).passed).toBe(true);
    const check=createValidationSession({mode:"kosit"}).check(xml);
    expect(check.nextAction).toContain("Keep the exact");
    expect(check.trackingNote).toContain("numeric invoice model");
    expect(check.issues.every(issue=>issue.fix.includes("Keep the exact"))).toBe(true);
  });
  it("keeps independent errors visible and fails closed on ambiguous operands",()=>{
    const {xml,cents,gross}=documentOf(syntax,25);
    for (const bad of [
      xml.replace("2026-08-09","2026-02-30").replace("20260809","20260230"),
      xml.replace(money(gross),money(gross)+".5"),
      xml.replace(money(cents+9980n),money(cents+9981n)),
      xml.replace(money(cents),money(cents+500n)),
      xml.replace('currencyID="EUR"','currencyID="USD"'),
    ]) expect(validate(bad).valid).toBe(false);
    const raw=syntax==="ubl" ? /<cbc:PayableAmount[^>]*>.*?<\/cbc:PayableAmount>/ : /<ram:DuePayableAmount>.*?<\/ram:DuePayableAmount>/;
    for (const replacement of ["","$&$&"]) {
      const bad=validate(xml.replace(raw,replacement));
      expect(bad.valid).toBe(false);
      expect(bad.invoice).toBeNull();
      expect(bad.exactTotals).toBeUndefined();
    }
    const beyond=validate(documentOf(syntax,101).xml);
    expect(beyond.valid).toBe(false);
    expect(beyond.invoice).toBeNull();
    expect(beyond.exactTotals).toBeUndefined();
  });
  it("does not turn an unsupported price into a passing small invoice",()=>{
    const result=validate(read(syntax).replace(">150.00<",">1000000000000000000000.01<"));
    expect(result.valid).toBe(false);
    expect(result.invoice).toBeNull();
    expect(result.exactTotals).toBeUndefined();
  });
});
it("keeps object inputs and number-based generators bounded",()=>{
  const invoice={...clean,lines:[cleanLine({quantity:1,unitPrice:2**46})]};
  expect(validateInput(invoice).valid).toBe(false);
  for(const gen of [generateXRechnungUBL,generateCii]) expect(()=>gen({...invoice,profile:"peppol-bis-3"})).toThrow(/exceeds the supported/);
});

for (const [syntax,generate] of [["ubl",generateXRechnungUBL],["cii",generateCii]] as const) {
  it(syntax+" never falls back to approximate line or gross price comparisons after padding",()=>{
    const original=generate({...clean,profile:"peppol-bis-3",lines:[cleanLine({quantity:1,unitPrice:4500,grossUnitPrice:9000,priceDiscount:4500,baseQuantity:3})]});
    const check=(xml:string)=>validate(xml,{profile:"peppol-bis-3"}).errors.map(e=>e.rule);
    const padded=(value:string)=>original.replace(">4500.00<",">"+value+"<");
    const base="4500.060003".padEnd(256,"0");
    // Only replace the net price, leaving the gross discount unchanged.
    const net=syntax==="cii" ? "<ram:NetPriceProductTradePrice>" : "<cac:Price>";
    const start=original.indexOf(net);
    expect(start).toBeGreaterThan(0);
    const replaceNet=(value:string)=>original.slice(0,start)+original.slice(start).replace(">4500.00<",">"+value+"<");
    expect(check(replaceNet(base))).toContain("PEPPOL-EN16931-R120");
    expect(check(replaceNet(base+"1"))).toContain("ATW-NUMBER-TOO-LARGE");
    expect(check(padded("4500.00".padEnd(256,"0")))).not.toContain("ATW-NUMBER-TOO-LARGE");
    const price="9000.00".padEnd(256,"0");
    expect(check(original.replace(">9000.00<",">"+price+"1<"))).toContain("ATW-NUMBER-TOO-LARGE");
  });
}
