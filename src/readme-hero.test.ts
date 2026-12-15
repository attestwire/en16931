// The terminal output at the top of the README is the first thing anyone
// reads, on GitHub and on npmjs.com, and a published tarball's README cannot
// be edited. It is a factual claim about what the command line prints, so it
// is checked here: the quickstart invoice without its buyer reference and its
// seller email, written as XRechnung UBL, run through the real CLI.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { main } from "./cli.js";
import { generateXRechnungUBL, type InvoiceInput } from "./index.js";

const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");

const invoice = {
  profile: "xrechnung-ubl",
  invoiceNumber: "2026-000142",
  issueDate: "2026-08-09",
  currency: "EUR",
  deliveryDate: "2026-08-31",
  seller: {
    name: "Acme GmbH",
    vatId: "DE123456789",
    address: { line1: "Chausseestr. 1", city: "Berlin", postalCode: "10115", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
    contact: { name: "Buchhaltung", phone: "+49 30 1234567" },
  },
  buyer: {
    name: "Stadt Bonn",
    address: { line1: "Berliner Platz 2", city: "Bonn", postalCode: "53111", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
  },
  payment: { meansCode: "58", iban: "DE02120300000000202051" },
  lines: [
    { id: "1", description: "Consulting, August 2026", quantity: 10, unitCode: "HUR", unitPrice: 150, vatCategory: "S", vatRate: 19 },
  ],
} satisfies InvoiceInput;

const scratch = mkdtempSync(join(tmpdir(), "en16931-readme-hero-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("README: the command-line output under What it does", () => {
  it("is what the command line prints for that file", async () => {
    const block = /```console\n\$ npx @attestwire\/en16931 (\S+)\n([\s\S]*?)```/.exec(readme);
    expect(block, "the README has no ```console block running npx @attestwire/en16931").not.toBeNull();
    const [, name, shown] = block!;

    writeFileSync(join(scratch, name!), generateXRechnungUBL(invoice));
    let stdout = "";
    const cwd = process.cwd();
    process.chdir(scratch);
    try {
      await main([name!], { stdout: (t) => (stdout += t), stderr: () => {}, color: false, version: "0.0.0" });
    } finally {
      process.chdir(cwd);
    }
    expect(stdout).toBe(shown);
  });
});
