import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { validate } from "./index.js";
import { schemaError } from "./schema.js";
import { parseXml } from "./xml-parse.js";

const sample = (file: string) => readFileSync(new URL("../fixtures/xrechnung-" + file + ".xml",import.meta.url),"utf8");
const ubl = sample("ubl-minimal");
const cii = sample("cii-minimal");
const check = (text: string) => schemaError(parseXml(text), null);

test("prefixes, default namespaces and schema location hints do not change the model", () => {
  const alternative = ubl.replaceAll("xmlns:ubl=", "xmlns=").replaceAll("ubl:Invoice", "Invoice")
    .replaceAll("xmlns:cac=", "xmlns:group=").replaceAll("cac:", "group:")
    .replace("<Invoice ", '<Invoice xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="urn:ignored local.xsd" ');
  expect(check(alternative)).toBeUndefined();
  expect(validate(alternative).valid).toBe(true);
  expect(check(cii.replaceAll("xmlns:ram=", "xmlns:other=").replaceAll("ram:", "other:"))).toBeUndefined();
});

test("the same field can be mandatory in one type, repeatable in another and unrecognized in a third", () => {
  const amount = /<cbc:PriceAmount.*?<\/cbc:PriceAmount>/;
  expect(check(ubl.replace(amount, ""))).toMatchObject({location:{exact:false}, message:expect.stringContaining("PriceAmount")});
  expect(check(ubl.replace(amount, "$&$&"))).toMatchObject({location:{exact:true}, message:expect.stringContaining("only one")});
  expect(check(ubl.replace(amount, '<cbc:PriceAmount xmlns:cbc="urn:other">3</cbc:PriceAmount>'))?.message).toContain("schema");
  expect(check(ubl)).toBeUndefined();
  expect(check(cii)).toBeUndefined();
});

test("mandatory attributes and lexical types are checked on each occurrence", () => {
  const credit = sample("ubl-credit-note");
  expect(check(credit)).toBeUndefined();
  const damaged = credit.replace(/<cbc:PriceAmount currencyID="[^"]*"/, "<cbc:PriceAmount");
  expect(check(damaged)?.message).toContain("currencyID");
  expect(validate(damaged,{mode:"kosit"}).valid).toBe(false);
  for (const v of ["", "1e2", "1,50", "Infinity", "."]) {
    expect(check(cii.replace(/(<ram:ChargeAmount>)[^<]*/, "$1"+v))?.message).toContain("ChargeAmount");
  }
  expect(check(ubl.replace("2026-08-09","2025-02-29"))?.fix).toContain("calendar date");
  expect(check(ubl.replace("2026-08-09","2024-02-29"))).toBeUndefined();
});

test("CII date choice allows one child and points to the real node on a duplicate", () => {
  const extra = cii.replace("</udt:DateTimeString>", "$&<udt:DateTime>2026-08-09T00:00:00</udt:DateTime>");
  expect(schemaError(parseXml(extra),"invoice.xml")).toMatchObject({
    rule:"ATW-XSD-CII-SEQUENCE", message:expect.stringContaining("exactly one"),
    location:{exact:true,attachment:"invoice.xml"},
  });
});

test("one bad line in a long invoice is still checked without echoing its contents", () => {
  const line = ubl.match(/<cac:InvoiceLine>[^]*?<\/cac:InvoiceLine>/)![0];
  const document = ubl.replace(line, line.repeat(90) + line.replace("150.00","PRIVATE_VALUE"));
  const problem = check(document);
  expect(problem?.message).toContain("PriceAmount");
  expect(JSON.stringify(problem)).not.toContain("PRIVATE_VALUE");
  expect(problem?.location?.line).toBeGreaterThan(1000);
});

test("Peppol BIS Billing 3 UBL invoices and credit notes use the same schema, independent of caller overrides", () => {
  const peppol = "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0";
  for (const original of [ubl, sample("ubl-credit-note")]) {
    const clean = original.replace(/<cbc:CustomizationID>[^<]*/, "<cbc:CustomizationID>" + peppol);
    expect(validate(clean).valid).toBe(true);
    const broken = clean.replace(/<cbc:PriceAmount currencyID="[^"]*"/, "<cbc:PriceAmount");
    const fieldError = { rule: "ATW-XSD-UBL-STRUCTURE", message: expect.stringContaining("currencyID") };
    expect(validate(broken).errors).toContainEqual(expect.objectContaining(fieldError));
    expect(validate(broken, {profile:"en16931"}).errors).toContainEqual(expect.objectContaining(fieldError));
    const unrelated = broken.replace(peppol, "urn:cen.eu:en16931:2017");
    expect(validate(unrelated, {profile:"peppol-bis-3"}).errors).not.toContainEqual(expect.objectContaining(fieldError));
  }
});
