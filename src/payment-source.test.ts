import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateCii, generateXRechnungUBL, validate, validateInput } from "./index.js";
import { withInvoice } from "./testkit.js";

const fixture = (syntax: string) => readFileSync(
  new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8",
);
const peppol = (s: string) => s.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const cii = fixture("cii");
const ubl = fixture("ubl");
const domestic = peppol(ubl);
const codes = (s: string) => validate(s).errors.map(e => e.rule);
const ciiPayment = /<ram:SpecifiedTradeSettlementPaymentMeans>[\s\S]*?<\/ram:SpecifiedTradeSettlementPaymentMeans>/;
const ublPayment = /<cac:PaymentMeans>[\s\S]*?<\/cac:PaymentMeans>/;
const ciiAccount = /<ram:PayeePartyCreditorFinancialAccount>[\s\S]*?<\/ram:PayeePartyCreditorFinancialAccount>/;
const ublAccount = /<cac:PayeeFinancialAccount>[\s\S]*?<\/cac:PayeeFinancialAccount>/;
const payment = (code: string, details = "") =>
  `<cac:PaymentMeans><cbc:PaymentMeansCode>${code}</cbc:PaymentMeansCode>${details}</cac:PaymentMeans>`;
const card = "<cac:CardAccount><cbc:PrimaryAccountNumberID>4111111111</cbc:PrimaryAccountNumberID><cbc:NetworkID>NA</cbc:NetworkID></cac:CardAccount>";
const account = "<cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayeeFinancialAccount>";
const debit = "<cac:PaymentMandate><cbc:ID>M1</cbc:ID></cac:PaymentMandate>";

describe("payment details in the source XML", () => {
  for (const network of ["XRechnung", "Peppol"]) {
    const c = network === "Peppol" ? peppol(cii) : cii;
    const u = network === "Peppol" ? domestic : ubl;
    it(`checks every transfer independently in ${network}`, () => {
      for (const [source, group, remove, rule] of [
        [c, ciiPayment, ciiAccount, "CII-SR-470"],
        [u, ublPayment, ublAccount, "BR-61"],
      ] as const) {
        const original = source.match(group)![0];
        const bad = original.replace(remove, "");
        for (const parts of [[bad], [original,bad], [bad,original], [original,bad,original]]) {
          const errors = validate(source.replace(group, parts.join(""))).errors;
          expect(errors.map(e => e.rule)).toContain(rule);
          expect(errors.find(e => e.rule === rule)?.message).not.toContain("DE02120300000000202051");
        }
      }
      expect(codes(c.replaceAll("ram:IBANID", "ram:ProprietaryID"))).not.toContain("CII-SR-470");
    });

    it(`checks reference and instruction cardinality in ${network}`, () => {
      for (const count of [0,1,2,3,8]) {
        for (const [s, field, rule] of [
          [c, /<ram:PaymentReference>[^<]*<\/ram:PaymentReference>/, "CII-SR-469"],
          [u, /<cbc:PaymentID>[^<]*<\/cbc:PaymentID>/, "UBL-SR-26"],
        ] as const) {
          expect(codes(s.replace(field, value => value.repeat(count))).includes(rule)).toBe(count > 1);
        }
        expect(codes(u.replace(ublPayment, payment("48", card).repeat(count))).includes("UBL-SR-54")).toBe(count > 1);
        expect(codes(u.replace(ublPayment, payment("59", debit).repeat(count))).includes("UBL-SR-55")).toBe(count > 1);
      }
    });

    it(`does not infer a transfer from a bank code alone in ${network}`, () => {
      for (const code of ["10","42"]) {
        const cash = c.replace(ciiAccount, "").replace(">58<", `>${code}<`);
        expect(codes(cash)).not.toContain("BR-50");
        expect(codes(cash)).not.toContain("CII-SR-470");
      }
      expect(codes(c.replace(/<ram:IBANID>[^<]+/, "<ram:IBANID> "))).toContain("BR-50");
      for (const code of ["49", "59"]) {
        expect(codes(c.replace(">58<", `>${code}<`))).toContain("PEPPOL-EN16931-R061");
        expect(codes(u.replace(ublPayment, payment(code)))).toContain("PEPPOL-EN16931-R061");
      }
    });
  }

  it("checks German payment groups by method and country", () => {
    const abroad = domestic.replace(">DE<", ">NL<");
    expect(codes(domestic.replace(ublPayment,""))).toContain("DE-R-001");
    expect(codes(abroad.replace(ublPayment,""))).not.toContain("DE-R-001");
    for (const [code, expected, required, wrong] of [
      ["30","023",account,card],["58","023",account,card],
      ["48","024",card,account],["54","024",card,account],["55","024",card,account],
      ["59","025",debit,account],
    ]) {
      const id = "DE-R-" + expected;
      const check = (s: string, details: string) => codes(s.replace(ublPayment, payment(code!, details)));
      expect(check(domestic, wrong!)).toEqual(expect.arrayContaining([id+"-1", id+"-2"]));
      expect(check(domestic, required!).filter(k=>k.startsWith(id))).toEqual([]);
      expect(check(abroad, wrong!).filter(k=>k.startsWith(id))).toEqual([]);
    }
  });

  it("checks the SEPA creditor and payer account on German mandates", () => {
    const xml = domestic.replace(ublPayment, payment("59",debit));
    expect(codes(xml)).toEqual(expect.arrayContaining(["DE-R-030", "DE-R-031"]));
    const complete = xml
      .replace("</cac:PaymentMandate>", "<cac:PayerFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayerFinancialAccount>$&")
      .replace("<cac:PartyName>", '<cac:PartyIdentification><cbc:ID schemeID="SEPA">DE98ZZZ09999999999</cbc:ID></cac:PartyIdentification>$&');
    expect(codes(complete).filter(r => /^DE-R-03[01]$/.test(r))).toEqual([]);
  });

  it("keeps separate accounts independent of prefixes, order and formatting", () => {
    const extra = cii.match(ciiPayment)![0];
    let seed = 41523;
    const random = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n);
    for (let i=0; i<48; i++) {
      const length = 1 + random(5), missing = random(length + 1);
      const groups = Array.from({length}, (_,j) => j === missing ? extra.replace(ciiAccount, "") : extra);
      const alias = "pay" + random(1024);
      const xml = peppol(cii).replace(ciiPayment, groups.join("\n".repeat(random(3))))
        .replaceAll("ram:", alias+":").replace("xmlns:ram=", "xmlns:"+alias+"=");
      expect(codes(xml).includes("CII-SR-470")).toBe(missing < length);
    }
  });
});

describe("BR-51 length boundaries for JSON and exported invoices", () => {
  const input = (primaryAccountNumber: string) => withInvoice({
    profile: "peppol-bis-3",
    payment: { meansCode: "48", card: { primaryAccountNumber } },
  });
  for (const [id, over] of [
    ["*".repeat(9), false], ["*".repeat(10), false], ["*".repeat(11), true],
    ["****    1234", false], ["🟢".repeat(10), false], ["*".repeat(10)+"\u00a0", true],
  ] as const) {
    it(`counts normalized code points for ${JSON.stringify(id)}`, () => {
      const inv = input(id);
      for (const report of [validateInput(inv, {syntax: "cii"}), validate(generateCii(inv))]) {
        expect(report.errors.some(e => e.rule === "BR-51")).toBe(over);
        expect(report.warnings.some(e => e.rule === "BR-51")).toBe(false);
      }
      for (const report of [validateInput(inv, {syntax: "ubl"}), validate(generateXRechnungUBL(inv))]) {
        expect(report.warnings.some(e => e.rule === "BR-51")).toBe(over);
        expect(report.errors.some(e => e.rule === "BR-51")).toBe(false);
      }
    });
  }

  it("infers syntax from CII-only profiles and never repeats card data in the finding", () => {
    const token = "masked**1234";
    for (const profile of ["xrechnung-cii", "facturx-en16931"] as const) {
      const finding = validateInput({...input(token), profile}).errors.find(e => e.rule === "BR-51");
      expect(finding?.severity).toBe("fatal");
      expect(JSON.stringify(finding)).not.toContain(token);
    }
    const xml = generateCii(input("1234")).replace(ciiPayment, part => part+part.replace(">1234<", `>${token}<`));
    const issues = validate(xml).errors.filter(e => e.rule === "BR-51");
    expect(issues).toHaveLength(1);
    expect(issues[0]?.location?.exact).toBe(true);
    expect(JSON.stringify(issues)).not.toContain(token);
  });
});

describe("XRechnung payment details on later instructions", () => {
  it("reports the missing creditor and payer IDs even when another instruction comes first", () => {
    const missing = ubl.replace(ublPayment, payment("10") + payment("10", debit));
    expect(codes(missing)).toEqual(expect.arrayContaining(["BR-DE-30", "BR-DE-31"]));
    expect(codes(peppol(missing))).toEqual(expect.arrayContaining(["DE-R-030", "DE-R-031"]));
    const foreign = peppol(missing).replace(">DE<", ">FR<");
    expect(codes(foreign).filter(r => /^(BR-DE-3[01]|DE-R-03[01])$/.test(r))).toEqual([]);
  });

  it("checks debit identifiers at settlement scope in CII", () => {
    const later = "<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>10</ram:TypeCode>" +
      "<ram:PayerPartyDebtorFinancialAccount><ram:IBANID>DE02120300000000202051</ram:IBANID>" +
      "</ram:PayerPartyDebtorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>";
    const incomplete = cii.replace(ciiPayment,
      "<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>10</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>"+later);
    expect(codes(incomplete)).toEqual(expect.arrayContaining(["BR-DE-30", "BR-DE-31"]));
    const complete = incomplete.replace("<ram:PaymentReference>", "<ram:CreditorReferenceID>DE98ZZZ09999999999</ram:CreditorReferenceID>$&");
    expect(codes(complete).filter(r=>/^BR-DE-3[01]$/.test(r))).toEqual([]);
    expect(codes(peppol(incomplete)).filter(r=>/^BR-DE-3[01]$/.test(r))).toEqual([]);
  });

  it("distinguishes an account with a blank ID from a missing transfer group", () => {
    const emptyID = account.replace("DE02120300000000202051", " ");
    const transfer = codes(ubl.replace(ublPayment, payment("58", emptyID)));
    expect(transfer).toContain("BR-50");
    expect(transfer).not.toContain("BR-DE-23-a");
    expect(transfer).not.toContain("BR-61");
    const wrong = codes(ubl.replace(ublPayment, payment("48", emptyID)));
    expect(wrong).toEqual(expect.arrayContaining(["BR-DE-24-a", "BR-DE-24-b"]));
    expect(wrong).not.toContain("BR-50");
  });
});
