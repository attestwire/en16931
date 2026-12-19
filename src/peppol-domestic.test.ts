import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./index.js";

const xr = "urn:xeinkauf.de:kosit:xrechnung_3.0";
const peppol = "urn:fdc:peppol.eu:2017:poacc:billing:3.0";
const delivery = "<cac:DeliveryLocation><cac:Address><cbc:PostalZone>1010</cbc:PostalZone><cac:Country><cbc:IdentificationCode>AT</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>";
function findings(xml: string, id: string) {
  return validate(xml).errors.filter(e => e.rule === id);
}

for (const kind of ["minimal", "credit-note"]) {
  const source = readFileSync(new URL(`../fixtures/xrechnung-ubl-${kind}.xml`, import.meta.url), "utf8");
  const doc = source.replace(xr, peppol);
  describe("Peppol domestic requirements on a UBL " + kind, () => {
    const noEmail = doc.replace(/<cbc:ElectronicMail>[^<]*<\/cbc:ElectronicMail>/, "");
    const noPostcode = doc.replace("<cbc:PostalZone>80331</cbc:PostalZone>", "");
    const noCity = doc.replace("</cac:Delivery>", delivery + "$&");
    for (const [id, xml, group] of [
      ["DE-R-007", noEmail, "AccountingSupplierParty/cac:Party/cac:Contact"],
      ["DE-R-009", noPostcode, "AccountingCustomerParty/cac:Party/cac:PostalAddress"],
      ["DE-R-010", noCity, "DeliveryLocation/cac:Address"],
    ]) {
      it(id + " identifies the role and checks postal countries independently of tax or delivery", () => {
        const errors = findings(xml, id);
        expect(errors).toHaveLength(1);
        expect(errors[0].location?.path).toContain(group);
        expect(findings(doc, id)).toHaveLength(0);
        expect(findings(xml.replace(peppol, xr), id)).toHaveLength(0);
        expect(findings(xml.replace(">DE<", ">AT<"), id)).toHaveLength(0);
        expect(findings(xml.replace(/(<cac:AccountingCustomerParty>[\s\S]*?>)DE</, "$1FR<"), id)).toHaveLength(0);
      });
    }
    it("treats blank fields as missing and accepts a supplied delivery city", () => {
      expect(findings(noEmail.replace("</cac:Contact>", "<cbc:ElectronicMail>  </cbc:ElectronicMail>$&"), "DE-R-007")).toHaveLength(1);
      expect(findings(doc.replace(">80331<", "> \t<"), "DE-R-009")).toHaveLength(1);
      expect(findings(noCity.replace("<cac:Address>", "$&<cbc:CityName> </cbc:CityName>"), "DE-R-010")).toHaveLength(1);
      expect(findings(noCity.replace("<cac:Address>", "$&<cbc:CityName>Wien</cbc:CityName>"), "DE-R-010")).toHaveLength(0);
    });
  });

  it("counts payment references separately in each " + kind + " payment instruction", () => {
    for (const invoice of [source, doc.replace(">DE<", ">FR<")]) {
      const second = "<cac:PaymentMeans><cbc:PaymentMeansCode>10</cbc:PaymentMeansCode><cbc:PaymentID>next</cbc:PaymentID></cac:PaymentMeans>";
      const two = invoice.replace("</cac:PaymentMeans>", "$&" + second);
      expect(findings(two, "UBL-SR-26")).toHaveLength(0);
      const duplicate = two.replace("<cbc:PaymentID>next", "<cbc:PaymentID>other</cbc:PaymentID>$&");
      const errors = findings(duplicate, "UBL-SR-26");
      expect(errors).toHaveLength(1);
      expect(errors[0].location?.path).toContain("PaymentID");
    }
  });
}
