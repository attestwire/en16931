import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {validate} from "./index.js";

function sample(name: string) {
  return readFileSync(new URL(`../fixtures/xrechnung-${name}.xml`, import.meta.url), "utf8")
    .replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
}
function codes(xml: string) {
  return validate(xml).errors.map(e => e.rule);
}
function last(xml:string, target:string, replacement:string) {
  const i=xml.lastIndexOf(target);
  expect(i).toBeGreaterThan(0);
  return xml.slice(0,i)+replacement+xml.slice(i+target.length);
}

describe("VAT scheme identifiers on actual Peppol groups", () => {
  for(const kind of ["minimal","credit-note"]) {
    const ubl = sample("ubl-"+kind), cii = sample("cii-"+kind);
    it("checks the last UBL "+kind+" line and respects normalized VAT", () => {
      const doc=last(ubl,"<cbc:ID>VAT</cbc:ID>","<cbc:ID>GST</cbc:ID>");
      const e=validate(doc).errors.find(e=>e.rule==="BR-CO-04");
      expect(e?.location?.path).toContain("ClassifiedTaxCategory/cac:TaxScheme/cbc:ID");
      expect(codes(doc.replace(">GST<","> vat <"))).not.toContain("BR-CO-04");
      expect(codes(ubl.replace(">VAT<",">GST<"))).not.toContain("BR-CO-04");
    });
    it("catches a UBL "+kind+" breakdown with a different scheme", () => {
      const doc=ubl.replace(/(<cac:TaxCategory>[\s\S]*?<cbc:ID>)VAT</,"$1GST<");
      expect(codes(doc)).toContain("BR-47");
      expect(codes(doc)).not.toContain("BR-CO-04");
    });
    it("checks CII "+kind+" categories separately from literal TypeCode", () => {
      const type="<ram:TypeCode>VAT</ram:TypeCode>";
      const line=cii.replace(type,"<ram:TypeCode>GST</ram:TypeCode>");
      expect(codes(line)).toEqual(expect.arrayContaining(["BR-CO-04","CII-DT-037"]));
      expect(codes(line.replace(">GST<",">vat<"))).toContain("CII-DT-037");
      expect(codes(line.replace(">GST<",">vat<"))).not.toContain("BR-CO-04");
      expect(codes(last(cii,type,"<ram:TypeCode>GST</ram:TypeCode>"))).toEqual(expect.arrayContaining(["BR-47","CII-DT-037"]));
    });
  }
});

describe("DE-R-011 postcode scope", () => {
  const address=(code:string)=>`<cac:DeliveryLocation><cac:Address><cbc:CityName>Vienna</cbc:CityName>${code}<cac:Country><cbc:IdentificationCode>AT</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>`;
  for (const kind of ["minimal","credit-note"]) {
    const ubl=sample("ubl-"+kind);
    it("requires a supplied address to include a postcode on a domestic UBL "+kind,()=>{
      const xml=ubl.replace("</cac:Delivery>",address("")+"$&");
      expect(codes(xml)).toContain("DE-R-011");
      expect(codes(xml.replace("urn:fdc:peppol.eu:2017:poacc:billing:3.0","urn:xeinkauf.de:kosit:xrechnung_3.0"))).not.toContain("DE-R-011");
      expect(codes(ubl)).not.toContain("DE-R-011");
      expect(codes(xml.replace(">DE<",">BE<"))).not.toContain("DE-R-011");
      expect(codes(last(xml,">DE<",">NL<"))).not.toContain("DE-R-011");
      expect(codes(ubl.replace("</cac:Delivery>",address("<cbc:PostalZone>  </cbc:PostalZone>")+"$&"))).toContain("DE-R-011");
      expect(codes(ubl.replace("</cac:Delivery>",address("<cbc:PostalZone>1010</cbc:PostalZone>")+"$&"))).not.toContain("DE-R-011");
    });
  }
});
