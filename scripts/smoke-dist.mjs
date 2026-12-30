#!/usr/bin/env node
// Smoke-test the BUILT package (dist/) with nothing but Node itself.
//
// `engines` promises Node >=18, but the dev toolchain does not run there:
// vitest 4 and vite need Node 20+. So CI builds and runs the full suite on 20
// and 22, and on 18 runs this instead — the published entry point, exercised
// end to end with no test framework, which is exactly what a Node 18 user gets.
//
//   npm run build && node scripts/smoke-dist.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = new URL("../dist/index.js", import.meta.url);
const fixture = new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url);

const {
  AmountRangeError,
  MAX_MONETARY_AMOUNT,
  computeTotals,
  generateXRechnungUBL,
  parseUbl,
  validateInput,
} = await import(dist.href);

const xml = readFileSync(fixture, "utf8");

// 1. A shipped fixture parses, validates clean, and regenerates to itself.
const { invoice } = parseUbl(xml);
const result = validateInput(invoice);
assert.equal(result.valid, true, `fixture did not validate: ${JSON.stringify(result.errors)}`);
assert.equal(generateXRechnungUBL(invoice), xml, "parse then generate did not round-trip");

// 2. The old trillion-unit ceiling now passes. Test the current boundary too.
const formerLimit = { ...invoice, lines: [{ ...invoice.lines[0], quantity: 1, unitPrice: 1_000_000_000_000 }] };
assert.equal(computeTotals(formerLimit).taxExclusiveAmount, 1_000_000_000_000);
const over = {
  ...invoice,
  lines: [{ ...invoice.lines[0], quantity: 1, unitPrice: MAX_MONETARY_AMOUNT + 1 }],
};
assert.throws(() => computeTotals(over), AmountRangeError);
const overResult = validateInput(over);
assert.equal(overResult.valid, false);
assert.ok(overResult.errors.some((e) => e.rule === "ATW-AMOUNT-OUT-OF-RANGE"));
assert.ok(!overResult.errors.some((e) => e.rule === "BR-24"), "over-limit line also reported as BR-24");

// 3. The command line, run as npx would run it: exit 0 on a conformant file,
//    1 on a failing one, 2 on a usage error.
const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
const pass = cli(fileURLToPath(fixture));
assert.equal(pass.status, 0, pass.stdout + pass.stderr);
assert.match(pass.stdout, /1 document: 1 passed, 0 failed/);
const pdf = fileURLToPath(new URL("../fixtures/facturx/facturx-minimum-rechnung.pdf", import.meta.url));
assert.equal(cli(pdf).status, 1);
assert.equal(cli("--no-such-flag").status, 2);

// 4. Exercise the actual packed tables. Vitest otherwise tests the readable
// source data, which deliberately has no build-time compression.
const { FINDING_LANGUAGES, localizeFinding } = await import(dist.href);
const source = { rule: "BR-01", message: "Missing specification", fix: "Add specification" };
for (const lang of FINDING_LANGUAGES.slice(1)) {
  const result = localizeFinding(source, lang);
  assert.equal(result.translated, true);
  assert.equal(result.language, lang);
  assert.equal(localizeFinding(result, "en").message, source.message);
  assert.equal(localizeFinding({ ...source, rule: "constructor" }, lang).translated, false);
}
const german = cli("--lang", "de", "--json", pdf);
assert.equal(german.status, 1);
assert.ok(JSON.parse(german.stdout).results[0].findings.some(e => e.language === "de" && e.translated));

console.log(`dist smoke test passed on Node ${process.versions.node}`);
