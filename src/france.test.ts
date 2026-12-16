import { test, expect, vi } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readdir, rmdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { checkFrenchInvoice, type FrenchInput } from "./index.js";
import { installFrenchRules, verifyFrenchInvoice } from "../proof/index.js";

const seller = {
  name: "Example SAS", address: { countryCode: "FR" }, legalRegistrationId: "443061841",
  legalRegistrationSchemeId: "0002", vatId: "FR64443061841",
  electronicAddress: { schemeId: "0225", value: "443061841" },
};
const buyer = {
  name: "Example SA", address: { countryCode: "FR" }, legalRegistrationId: "356000000",
  legalRegistrationSchemeId: "0002", electronicAddress: { schemeId: "0225", value: "356000000_site" },
};
const invoice: FrenchInput = { invoiceNumber: "INV_01+1/2", issueDate: "2024-02-29", seller, buyer, currency: "EUR" };
const rules = (overrides: Partial<FrenchInput>, context = "B1") =>
  checkFrenchInvoice({ ...invoice, ...overrides }, context).findings.map(f => f.rule);

test("French preflight keeps party-only checks and flags routing, tax and registration inconsistencies", () => {
  expect(rules({})).toEqual([]);
  expect(checkFrenchInvoice({ seller, buyer: { ...buyer, electronicAddress: undefined } }, "B1").passed).toBe(true);
  expect(rules({ buyer: { ...buyer, electronicAddress: undefined } })).toEqual(["BR-FR-12"]);
  expect(rules({ seller: { ...seller, identifier: { schemeId: "0009", value: "35600000000000" } } })).toContain("BR-FR-09");
  expect(rules({ buyer: { ...buyer, electronicAddress: {schemeId: "0225",value:"443061841 wrong"} } }))
    .toEqual(["BR-FR-23","ATW-FR-ROUTING"]);
  expect(rules({ seller: { ...seller, vatId: "FR00443061841" } })).toContain("ATW-FR-VAT");
  expect(rules({}, "B3")).toEqual(["BR-FR-08"]);
});

test("French SIREN and endpoint checks distinguish seller, buyer and self-billing", () => {
  expect(rules({ seller:{...seller, legalRegistrationId:"000000000"}, buyer:{...buyer, legalRegistrationSchemeId:"0009"} }))
    .toEqual(["BR-FR-10","BR-FR-11"]);
  expect(rules({ seller:{...seller, electronicAddress:undefined} })).toEqual(["BR-FR-13"]);
  const email = { schemeId:"EM", value:"company@example.org" };
  expect(rules({ buyer:{...buyer, electronicAddress:email} })).toEqual(["BR-FR-21"]);
  expect(rules({ invoiceTypeCode:"389", seller:{...seller, electronicAddress:email} })).toEqual(["BR-FR-22"]);
  expect(rules({ buyer:{...buyer, electronicAddress:{schemeId:"0225",value:"356000000_"+"0".repeat(116)}} })).toEqual(["BR-FR-25"]);
  expect(rules({ invoiceTypeCode:"325" })).toEqual(["BR-FR-04"]);
});

test("French number, dates, correction, discount and settlement checks apply their exceptions", () => {
  expect(rules({ invoiceNumber: "A ".repeat(20), issueDate: "2026-02-29" })).toEqual(["BR-FR-01","BR-FR-02","BR-FR-03"]);
  expect(checkFrenchInvoice({ ...invoice, issueDate: "2026-02-29" }, "B1").findings[0]?.message).toContain("2026 is not a leap year");
  expect(rules({ dueDate: "2023-12-01" })).toContain("BR-FR-CO-07");
  expect(rules({ dueDate: "2023-12-01", invoiceTypeCode:"386" })).toEqual([]);
  expect(rules({ invoiceTypeCode:"386" }, "S4")).toEqual(["BR-FR-CO-08"]);
  expect(rules({ invoiceTypeCode:"384" })).toContain("BR-FR-CO-04");
  expect(rules({ invoiceTypeCode:"384", precedingInvoices:[{invoiceNumber:"A", issueDate:"1999-12-31"}] })).toEqual(["BR-FR-03"]);
  expect(rules({ invoiceTypeCode:"262" })).toContain("BR-FR-CO-03");
  expect(rules({}, "S2")).toContain("BR-FR-CO-09");
  expect(rules({ dueDate:"2024-01-22", paidAmount:10, declaredTotals:{ payableAmount:0,taxInclusiveAmount:10 } }, "S2")).toEqual([]);
});

test("French tax rates, accounting currency and attachment codes", () => {
  expect(rules({ currency:"USD" })).toEqual(["BR-FR-CO-12"]);
  expect(rules({ currency:"USD", vatAccountingCurrency:"EUR",taxAmountInAccountingCurrency:0 })).toEqual([]);
  expect(rules({ lines:[{ vatRate:19, vatCategory:"L" }] as FrenchInput["lines"] })).toEqual(["BR-FR-15","BR-FR-16"]);
  expect(rules({ supportingDocuments:[{reference:"1",description:"LISIBLE"},{reference:"2",description:"LISIBLE"},{reference:"3",description:"unknown"}] }))
    .toEqual(["BR-FR-17","BR-FR-18"]);
});

test("French proof rejects unrelated profiles, hostile XML and missing rules without network access", async () => {
  const noNetwork = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network use forbidden"));
  try {
    const xml = readFileSync(new URL("../fixtures/xrechnung-cii-minimal.xml", import.meta.url), "utf8");
    const opts = { rulesDir: "absent-test-rules", kositJar:"test.jar" };
    await expect(verifyFrenchInvoice(xml, opts)).rejects.toThrow("BT-24");
    await expect(verifyFrenchInvoice("<!DOCTYPE xml><a/>",opts)).rejects.toThrow();
    await expect(verifyFrenchInvoice(xml.replace("#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0",""),opts)).rejects.toThrow("ENOENT");
    await expect(installFrenchRules("")).rejects.toThrow("directory");
    expect(noNetwork).not.toHaveBeenCalled();
  } finally { noNetwork.mockRestore(); }
});

test("the explicit rule installer rejects substituted data before creating executable rule files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "attestwire-fr-"));
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("unexpected response"));
  try {
    await expect(installFrenchRules(dir)).rejects.toThrow("integrity");
    expect(fetch.mock.calls.length).toBeGreaterThan(0);
    for (const [url, opts] of fetch.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/raw\.githubusercontent\.com\/fnfempe\/France_RFE\/[0-9a-f]{40}\/FNFE_RFE_INVOICE\//);
      expect(opts?.redirect).toBe("error");
      expect(opts?.body).toBeUndefined();
    }
    expect(await readdir(dir)).toEqual([]);
  } finally {
    fetch.mockRestore();
    await rmdir(dir);
  }
});
