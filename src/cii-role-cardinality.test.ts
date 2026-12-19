import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {validate} from "./index.js";

const form = readFileSync(new URL("../fixtures/xrechnung-cii-minimal.xml", import.meta.url), "utf8");
const contact = form.match(/<ram:DefinedTradeContact>[\s\S]*?<\/ram:DefinedTradeContact>/)![0];
const invoice = form.replace(/(<ram:BuyerTradeParty>[\s\S]*?)<ram:PostalTradeAddress>/, "$1" + contact + "<ram:PostalTradeAddress>");
for (const [profile, xml] of [
  ["XRechnung", invoice],
  ["Peppol", invoice.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0")],
]) {
  describe("CII party fields in " + profile, () => {
    for (const [role, group, id] of [
      ["SellerTradeParty", "DefinedTradeContact", "455"],
      ["BuyerTradeParty", "DefinedTradeContact", "456"],
      ["SellerTradeParty", "URIUniversalCommunication", "459"],
      ["BuyerTradeParty", "URIUniversalCommunication", "460"],
    ]) {
      it(`checks ${role}/${group} independently of the other party`, () => {
        const start = xml.indexOf(`<ram:${role}>`);
        const pattern = new RegExp(`<ram:${group}>[\\s\\S]*?</ram:${group}>`);
        for (const count of [0, 1, 2, 5]) {
          const doc = xml.slice(0,start) + xml.slice(start).replace(pattern, match => match.repeat(count));
          const errors = validate(doc).errors.filter(e => /^CII-SR-(455|456|459|460)$/.test(e.rule));
          expect(errors.map(e => e.rule)).toEqual(count > 1 ? ["CII-SR-" + id] : []);
          if (count > 1) expect(errors[0].location?.path).toContain(`${role}/ram:${group}`);
        }
      });
    }
  });
}
