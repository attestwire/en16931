import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { compareSourceFacts, type SourceFacts } from "./index.js";

const facts = {
  buyerReference:" 04011000-1234512345-06 ", orderReference:"BEST-2026-0451",
  sellerTelephone:"+49 30 1234567", buyerEndpoint:{schemeId:"0204",value:"04011000-1234512345-06"},
};

for (const syntax of ["ubl","cii"]) {
  const xml=readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url),"utf8");
  it(`matches only verified ${syntax} fields without retaining data`,()=>{
    const report=compareSourceFacts(xml,facts);
    expect(report.matches).toBe(true);
    expect(report.recipientAcceptance).toBe("unknown");
    expect(Object.values(report.checks)).toEqual(Array(4).fill("match"));
    const wrong=compareSourceFacts(xml,{...facts, buyerReference:"different",orderReference:"best-2026-0451",
      buyerEndpoint:{...facts.buyerEndpoint,schemeId:"204"},sellerTelephone:"+49301234567"});
    expect(wrong.matches).toBe(false);
    expect(Object.values(wrong.checks)).toEqual(Array(4).fill("mismatch"));
    expect(JSON.stringify(wrong)).not.toMatch(/different|04011000|BEST|204|4930/);
  });
  it(`refuses duplicate and empty ${syntax} references`,()=>{
    const tag=syntax==="ubl"?"cbc":"ram";
    const ref=`<${tag}:BuyerReference>${facts.buyerReference.trim()}</${tag}:BuyerReference>`;
    expect(compareSourceFacts(xml.replace(ref,ref+ref),facts).checks.buyerReference).toBe("ambiguous");
    expect(compareSourceFacts(xml.replace(ref,""),facts).checks.buyerReference).toBe("missing");
    expect(compareSourceFacts(xml.replace('schemeID="0204"',""),facts).checks.buyerEndpoint).toBe("missing");
  });
}
it("rejects bad evidence and never treats an unreadable document as a match",()=>{
  for (const bad of [null,[],{}, {unknown:"surprise"}, {buyerEndpoint:{value:"x"}}, {sellerTelephone:" "},
    {buyerReference:123}, {buyerEndpoint:{schemeId:"9930",value:"x",extra:"y"}}])
    expect(()=>compareSourceFacts("",bad as SourceFacts)).toThrow(TypeError);
  for(const xml of ["", "<Invoice/>","<Invoice>private-data", "<!DOCTYPE Secret><x/>"]) {
    const result=compareSourceFacts(xml,facts);
    expect(result.matches).toBe(false);
    expect(Object.values(result.checks)).toEqual(Array(4).fill("unreadable"));
  }
});
it("detects a swapped buyer reference without using a purchase order as a substitute",()=>{
  const xml=readFileSync(new URL("../fixtures/xrechnung-ubl-credit-note.xml", import.meta.url),"utf8");
  const draft=xml.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,"<cbc:BuyerReference>ORD-142</cbc:BuyerReference>");
  expect(compareSourceFacts(draft,{buyerReference:"ORD-124"}).checks.buyerReference).toBe("mismatch");
  expect(compareSourceFacts(draft.replace("ORD-142","ORD-124"),{buyerReference:"ORD-124"}).matches).toBe(true);
});

for (const syntax of ["cii","ubl"]) {
  it(`compares the exact signed ${syntax} accounting VAT without leaking values`,()=>{
    const original=readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url),"utf8");
    const cii=syntax==="cii";
    const tax=cii ? "<ram:TaxCurrencyCode>USD</ram:TaxCurrencyCode>" : "<cbc:TaxCurrencyCode>USD</cbc:TaxCurrencyCode>";
    const amount=cii ? '<ram:TaxTotalAmount currencyID="USD">-37.70</ram:TaxTotalAmount>' :
      '<cac:TaxTotal><cbc:TaxAmount currencyID="USD">-37.70</cbc:TaxAmount></cac:TaxTotal>';
    const xml=cii ? original.replace("<ram:InvoiceCurrencyCode>",tax+"<ram:InvoiceCurrencyCode>")
      .replace("</ram:TaxTotalAmount>","</ram:TaxTotalAmount>"+amount) :
      original.replace("</cbc:DocumentCurrencyCode>","</cbc:DocumentCurrencyCode>"+tax)
        .replace("</cac:TaxTotal>","</cac:TaxTotal>"+amount);
    const evidence={accountingVat:{currency:"USD",amount:"-37.7"}};
    const check=(s:string)=>compareSourceFacts(s,evidence);
    expect(check(xml).matches).toBe(true);
    expect(JSON.stringify(check(xml))).not.toMatch(/USD|37[.]7/);
    expect(check(xml.replace("-37.70","37.70")).checks.accountingVat).toBe("mismatch");
    expect(check(xml.replace("-37.70","-37.701")).matches).toBe(false);
    expect(check(xml.replace(amount,amount+amount)).matches).toBe(false);
    expect(check(xml.replace(tax,tax+tax)).matches).toBe(false);
    expect(check(xml.replace(tax,"")).matches).toBe(false);
    expect(check(xml.replace('currencyID="USD"','currencyID="EUR"')).matches).toBe(false);
    expect(check(xml.replace('currencyID="USD"','')).matches).toBe(false);
    expect(check(xml.replace(">USD<",">EUR<")).matches).toBe(false);
    for (const value of ["",1,"-37.701","1e3","-37,7","Infinity"]) {
      expect(()=>compareSourceFacts(xml,{accountingVat:{currency:"USD",amount:value as string}})).toThrow(TypeError);
    }
  });
}

for (const syntax of ["ubl","cii"]) {
  const xml=readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url),"utf8");
  const verified={deliveryDate:"2026-08-07",dueDate:"2026-09-08",paymentReference:"2026-000142"};
  it(`compares ${syntax} delivery, due date and remittance independently of issue and invoice ID`,()=>{
    const cii=syntax==="cii";
    expect(compareSourceFacts(xml,verified).matches).toBe(true);
    const wrong=compareSourceFacts(xml,{deliveryDate:"2026-08-06",dueDate:"2026-09-09",paymentReference:"wrong"});
    expect(wrong.checks).toEqual({deliveryDate:"mismatch",dueDate:"mismatch",paymentReference:"mismatch"});
    for (const date of ["2026-02-29","20260401","2026-4-30","2026-04-31"])
      expect(()=>compareSourceFacts(xml,{deliveryDate:date})).toThrow(TypeError);
    const tag=cii?"ram:PaymentReference":"cbc:PaymentID";
    const ref=`<${tag}>2026-000142</${tag}>`;
    expect(compareSourceFacts(xml.replace(ref,""),verified).checks.paymentReference).toBe("missing");
    expect(compareSourceFacts(xml.replace(ref,ref+ref),verified).checks.paymentReference).toBe("ambiguous");
    const due=cii?'<udt:DateTimeString format="102">20260908</udt:DateTimeString>':"<cbc:DueDate>2026-09-08</cbc:DueDate>";
    expect(compareSourceFacts(xml.replace(due,due+due),verified).checks.dueDate).toBe("ambiguous");
    expect(compareSourceFacts(xml.replace(due,""),verified).checks.dueDate).toBe("missing");
    expect(compareSourceFacts(xml.replace(due,cii?due.replace("102","101"):due.replace("09-08","02-29")),verified).checks.dueDate).toBe("unreadable");
  });
}
it("uses the credit note payment deadline and rejects conflicting UBL deadlines",()=>{
  const xml=readFileSync(new URL("../fixtures/xrechnung-ubl-credit-note.xml", import.meta.url),"utf8");
  const fact={dueDate:"2026-09-08"};
  expect(compareSourceFacts(xml,fact).matches).toBe(true);
  expect(compareSourceFacts(xml.replace("<cac:PaymentMeans>", "<cbc:DueDate>2026-09-09</cbc:DueDate><cac:PaymentMeans>"),fact).checks.dueDate).toBe("ambiguous");
});

for (const syntax of ["ubl","cii"]) {
  it("checks one preceding invoice against the ledger in " + syntax, () => {
    const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-credit-note.xml`, import.meta.url),"utf8");
    const block = syntax === "ubl" ? /<cac:BillingReference>[\s\S]*?<\/cac:BillingReference>/ :
      /<ram:InvoiceReferencedDocument>[\s\S]*?<\/ram:InvoiceReferencedDocument>/;
    const check = (draft:string) => compareSourceFacts(draft, {precedingInvoiceReference:"2026-000142"}).checks.precedingInvoiceReference;
    expect(check(xml)).toBe("match");
    expect(check(xml.replaceAll("2026-000142","2026-000143"))).toBe("mismatch");
    expect(check(xml.replace(block,""))).toBe("missing");
    expect(check(xml.replace(block,"$&$&"))).toBe("ambiguous");
  });
}

for (const syntax of ["ubl", "cii"]) {
  const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  const tag = syntax === "ubl" ? "cbc:PayableAmount" : "ram:DuePayableAmount";
  const amount = syntax === "ubl" ? ' currencyID="EUR"' : "";
  const due = `<${tag}${amount}>1891.79</${tag}>`;
  const fact = { currency: "EUR", amount: "1891.79" };
  const check = (doc: string) => compareSourceFacts(doc, { orderTotal: fact, amountDue: fact });
  it(`compares ${syntax} checkout totals separately from the unpaid balance`, () => {
    expect(check(xml).matches).toBe(true);
    for (let cent = -20; cent <= 20; cent++) {
      const changed = xml.replace(due, due.replace("1891.79", ((189179 + cent) / 100).toFixed(2)));
      const r = check(changed);
      expect(r.checks).toEqual({ orderTotal: "match", amountDue: cent === 0 ? "match" : "mismatch" });
      expect(r.matches).toBe(cent === 0);
      expect(JSON.stringify(r)).not.toMatch(/EUR|1891/);
    }
    expect(check(xml.replace(due, due + due)).checks.amountDue).toBe("ambiguous");
    expect(check(xml.replace(due, "")).checks.amountDue).toBe("missing");
    expect(check(xml.replace(due, due.replace("1891.79", "1891.7901"))).checks.amountDue).toBe("unreadable");
    expect(check(xml.replace(due, due.replace(amount + ">", ' currencyID="USD">'))).checks.amountDue).toBe("ambiguous");
    expect(compareSourceFacts(xml, {orderTotal:{...fact,currency:"USD"}}).matches).toBe(false);
    expect(() => compareSourceFacts(xml, {amountDue:{...fact, amount:"1e2"}})).toThrow(TypeError);
    expect(() => compareSourceFacts(xml, {amountDue:{...fact, amount:"1.009"}})).toThrow(TypeError);
  });
}

it("compares gross and payable credit amounts without inferring payment or reversing the sign", () => {
  for (const syntax of ["ubl", "cii"]) {
    const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-credit-note.xml`, import.meta.url), "utf8");
    const tag = syntax==="ubl" ? 'cbc:PayableAmount currencyID="EUR"' : "ram:DuePayableAmount";
    const money = (amount:string) => ({currency:"EUR",amount});
    const review = (due:string, expected:string) => compareSourceFacts(
      xml.replace("<"+tag+">1891.79", "<"+tag+">"+due),
      {orderTotal: money("1891.79"), amountDue: money(expected)});
    expect(review("1871.79","1871.79").matches).toBe(true);
    expect(review("-0.00","0").matches).toBe(true);
    expect(review("-1.10","1.10").matches).toBe(false);
    expect(review("-1.10","-1.1").matches).toBe(true);
  }
});
