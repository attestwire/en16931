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

const asPeppol = (xml: string) =>
  xml.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");

test("Peppol CII checks the declared D16B model before mapping the invoice", () => {
  const xml = asPeppol(cii);
  expect(validate(xml).valid).toBe(true);
  const missing = xml.replace(/<ram:OccurrenceDateTime>[\s\S]*?<\/ram:OccurrenceDateTime>/, "<ram:OccurrenceDateTime/>");
  const duplicate = xml.replace(/<ram:CityName>[^<]*<\/ram:CityName>/, "$&$&");
  for (const invalid of [missing, duplicate]) {
    const issue = expect.objectContaining({rule:"ATW-XSD-CII-SEQUENCE"});
    expect(validate(invalid).errors).toContainEqual(issue);
    expect(validate(invalid, {profile:"en16931"}).errors).toContainEqual(issue);
    const unrelated = invalid.replace("#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0", "");
    expect(validate(unrelated, {profile:"peppol-bis-3"}).errors).not.toContainEqual(issue);
  }
});

test("KoSIT's literal delivery prefix exception only applies to an empty XRechnung CII group", () => {
  const original = cii.replace(/<ram:ApplicableHeaderTradeDelivery>[\s\S]*?<\/ram:ApplicableHeaderTradeDelivery>/,
    "<ram:ApplicableHeaderTradeDelivery/>");
  const change = (text:string) => text.replace("xmlns:ram=", "xmlns:alias=").replaceAll("ram:", "alias:");
  const blank = change(original);
  for (const xml of [original,change(cii),asPeppol(blank)])
    expect(validate(xml).valid).toBe(true);
  expect(check(blank)).toBeUndefined(); // valid XSD even when rejected by KoSIT
  for (const mode of ["strict","kosit"] as const) {
    const [issue] = validate(blank,{mode}).errors;
    expect(issue?.rule).toBe("PEPPOL-EN16931-R008");
    expect(issue?.message).toContain("KoSIT");
    expect(issue?.fix).toContain("ram:ApplicableHeaderTradeDelivery");
    expect(issue?.fix).not.toContain("alias");
  }
});

test("CII descriptions and attachments require the supporting-document type on their own reference", () => {
  const name = "<ram:Name>Receipt</ram:Name>";
  const attachment = '<ram:AttachmentBinaryObject mimeCode="application/pdf" filename="receipt.pdf">AQ==</ram:AttachmentBinaryObject>';
  const type = "<ram:TypeCode>916</ram:TypeCode>";
  const ref = (inner:string) => "<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>A</ram:IssuerAssignedID>" +
    inner + "</ram:AdditionalReferencedDocument>";
  const append = (xml:string, refs:string) => xml.replace("</ram:ApplicableHeaderTradeAgreement>", refs+"$&");
  const ids = (xml:string) => validate(xml).errors.map(e=>e.rule).filter(id=>/^CII-DT-02[12]$/.test(id));
  for(const xml of [cii,asPeppol(cii)]) {
    expect(validate(append(xml,ref(type+name+attachment))).valid).toBe(true);
    expect(ids(append(xml,ref(type+name)+ref(name)))).toEqual(["CII-DT-021"]);
    expect(ids(append(xml,ref("<ram:TypeCode>50</ram:TypeCode>"+attachment)))).toEqual(["CII-DT-022"]);
    expect(ids(xml.replace("</ram:BuyerOrderReferencedDocument>",type+name+attachment+"$&"))).toEqual(["CII-DT-021","CII-DT-022"]);
  }
});

test("out-of-list units receive a documented warning only under the XRechnung compatibility policy", () => {
  for (const xml of [ubl,cii]) {
    const invalid = xml.replace('unitCode="HUR"', 'unitCode="z-unlisted"');
    expect(validate(invalid).errors.map(e=>e.rule)).toContain("BR-CL-23");
    const compatibility = validate(invalid,{mode:"kosit"});
    expect(compatibility.valid).toBe(true);
    expect(compatibility.warnings.map(e=>e.rule)).toContain("BR-CL-23");
    expect(validate(asPeppol(invalid),{mode:"kosit"}).valid).toBe(false);
  }
});

test("CII unit mismatches block acceptance even when KoSIT downgrades an unknown unit", () => {
  const basis = (unit: string) => `<ram:BasisQuantity unitCode="${unit}">1</ram:BasisQuantity>`;
  const both = cii.replace("</ram:NetPriceProductTradePrice>", basis("HUR")+"$&");
  for(const xml of [both,asPeppol(both)]) {
    expect(validate(xml).valid).toBe(true);
    const mismatches = (doc: string) => validate(doc,{mode:"kosit"}).errors.filter(e => e.rule==="PEPPOL-EN16931-R130");
    expect(mismatches(xml.replace(basis("HUR"),basis("C62")))).toHaveLength(1);
    expect(mismatches(xml.replace('BilledQuantity unitCode="HUR"', 'BilledQuantity unitCode="UNKNOWN"'))).toHaveLength(1);
    const gross = xml.replace("<ram:NetPriceProductTradePrice>",
      "<ram:GrossPriceProductTradePrice><ram:ChargeAmount>10</ram:ChargeAmount>"+basis("C62")+"</ram:GrossPriceProductTradePrice>$&");
    expect(mismatches(gross)[0]?.location?.path).toContain("GrossPriceProductTradePrice");
  }
});
