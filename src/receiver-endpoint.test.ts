import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { validate, validateInput } from "./index.js";
import { clean } from "./testkit.js";

const sample = readFileSync(new URL("../fixtures/xrechnung-cii-minimal.xml", import.meta.url),"utf8");
for (const [role,rule] of [["Seller","BR-62"],["Buyer","BR-63"]]) {
  test("CII checks empty " + role + " endpoints separately from missing ones", () => {
    const replace = (content:string) => sample.replace(new RegExp(
      "(<ram:" + role + "TradeParty>[\\s\\S]*?)<ram:URIUniversalCommunication>[\\s\\S]*?</ram:URIUniversalCommunication>"
    ), "$1" + content);
    expect(replace("")).not.toBe(sample);
    expect(validate(replace("")).errors.map(e=>e.rule)).not.toContain(rule);
    for (const text of ["", "<ram:URIID>ABC</ram:URIID>", '<ram:URIID schemeID=" ">ABC</ram:URIID>']) {
      const errors = validate(replace("<ram:URIUniversalCommunication>" + text + "</ram:URIUniversalCommunication>")).errors;
      const hits = errors.filter(e=>e.rule===rule);
      expect(hits).toHaveLength(1);
      expect(hits[0].location?.path).toContain(role+"TradeParty");
    }
  });
}
test("Peppol email routing guidance asks for both registered fields", () => {
  const result = validateInput({ ...clean, profile: "peppol-bis-3", buyer: {
    ...clean.buyer, electronicAddress:{schemeId:"EM",value:"billing@example.org"}
  }});
  const finding = result.errors.find(e=>e.rule==="PEPPOL-EN16931-CL008");
  expect(finding?.fix).toContain("buyer.electronicAddress.value");
  expect(finding?.fix).toContain("buyer.electronicAddress.schemeId");
});

test("CII explains why two standard-rated lines do not replace the missing VAT breakdown", () => {
  const xml = sample.replace(/<ram:ApplicableHeaderTradeSettlement>[\s\S]+$/, header =>
    header.replaceAll("<ram:CategoryCode>S<", "<ram:CategoryCode>E<"));
  const result = validate(xml, {mode:"kosit"});
  expect(result.errors.map(e=>e.rule)).toContain("BR-S-01");
  expect(result.verdicts?.explanation).toContain("two standard-rated lines");
  expect(result.valid).toBe(false);
});
