import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateXRechnungUBL, parseUblInvoice, validate } from "./index.js";

function issues(xml: string) {
  return validate(xml).errors.filter(e => /^DE-R-(00[2-9]|01[014568]|022)$/.test(e.rule));
}
const xr = "urn:xeinkauf.de:kosit:xrechnung_3.0";
const pp = "urn:fdc:peppol.eu:2017:poacc:billing:3.0";
for (const kind of ["minimal", "credit-note"]) {
  const doc = readFileSync(new URL(`../fixtures/xrechnung-ubl-${kind}.xml`, import.meta.url), "utf8").replace(xr, pp);
  describe("German Peppol UBL fields on " + kind, () => {
    it("preserves a complete document through generation", () => {
      expect(issues(generateXRechnungUBL(parseUblInvoice(doc).invoice))).toEqual([]);
    });

    it("sweeps role, presence, whitespace and both postal countries", () => {
      for (const [rule, local, text] of [
        ["003", "CityName", "Berlin"], ["004", "PostalZone", "10115"],
        ["005", "Name", "Buchhaltung"], ["006", "Telephone", "+49 30 1234567"],
        ["008", "CityName", "München"], ["009", "PostalZone", "80331"],
        ["015", "BuyerReference", "04011000-1234512345-06"],
      ]) {
        const tag = `<cbc:${local}>${text}</cbc:${local}>`;
        expect(doc).toContain(tag);
        for (const content of [null, "", " \t\n", " A "]) {
          const edited = doc.replace(tag, content == null ? "" : `<cbc:${local}>${content}</cbc:${local}>`);
          const result = issues(edited);
          expect(result.map(x => x.rule)).toEqual(content?.trim() ? [] : ["DE-R-" + rule]);
          if (result.length) expect(result[0].location?.exact).toBe(true);
          expect(issues(edited.replace(">DE<", ">FR<"))).toEqual([]);
          expect(issues(edited.replace(/(<cac:AccountingCustomerParty>[\s\S]*?>)DE</, "$1AT<"))).toEqual([]);
          expect(issues(edited.replace(pp, xr))).toEqual([]);
        }
      }
    });

    it("reports one missing group or specific missing fields, even with a complete buyer contact", () => {
      const contact = doc.match(/<cac:Contact>[\s\S]*?<\/cac:Contact>/)![0];
      const moved = doc.replace(contact, "").replace("</cac:AccountingCustomerParty>", contact + "$&");
      expect(issues(moved).map(x=>x.rule)).toEqual(["DE-R-002"]);
      const empty = doc.replace(contact, "<cac:Contact/>");
      expect(issues(empty).map(x=>x.rule).sort()).toEqual(["DE-R-005", "DE-R-006", "DE-R-007"]);
      expect(issues(doc.replace(contact, "$&<cac:Contact/>"))).toHaveLength(3);
    });

    it("distinguishes a missing rate from zero and reads only seller tax details", () => {
      const amount = /<cbc:Percent>[^<]*<\/cbc:Percent>/;
      expect(issues(doc.replace(amount, "")).map(x=>x.rule)).toEqual(["DE-R-014"]);
      expect(issues(doc.replace(amount, "<cbc:Percent>0</cbc:Percent>"))).toEqual([]);
      const missing = doc.replace(/<cac:AccountingSupplierParty>[\s\S]*?<\/cac:AccountingSupplierParty>/,
        seller=>seller.replace(/<cac:PartyTaxScheme>[\s\S]*?<\/cac:PartyTaxScheme>/g,""));
      expect(issues(missing).map(x=>x.rule)).toEqual(["DE-R-016"]);
      expect(issues(missing.replace("</cac:AccountingCustomerParty>", "$&<cac:TaxRepresentativeParty/>"))).toEqual([]);
      expect(issues(missing.replaceAll(">S<", ">O<"))).toEqual([]);
    });

    it("checks the precision and line ending of structured discounts only", () => {
      const terms = (line:string) => doc.replace(/<cac:PaymentTerms>[\s\S]*?<\/cac:PaymentTerms>/,"")
        .replace("<cac:TaxTotal>", `<cac:PaymentTerms><cbc:Note>${line}</cbc:Note></cac:PaymentTerms>$&`);
      for (const digits of ["0","00","000"]) for (const end of ["","\n","\r\n"]) {
        const line = "#SKONTO#TAGE=5#PROZENT=1." + digits + "#" + end;
        expect(issues(terms(line)).map(x=>x.rule)).toEqual(digits.length===2 && end ? [] : ["DE-R-018"]);
      }
      expect(issues(terms("Quote reference #12"))).toEqual([]);
    });

    it("compares filenames across references exactly as in the 3.0.21 XPath", () => {
      const ref = (name:string) => `<cac:AdditionalDocumentReference><cbc:ID>receipt</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject filename="${name}" mimeCode="application/pdf">YQ==</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
      const pair = (name:string) => doc.replace("<cac:AccountingSupplierParty>", ref("a.pdf") + ref(name) + "$&");
      expect(issues(pair("a.pdf")).map(x=>x.rule)).toEqual(["DE-R-022"]);
      expect(issues(pair("A.pdf"))).toEqual([]);
    });
  });
}
