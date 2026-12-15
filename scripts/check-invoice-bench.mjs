// Usage after npm run build: node scripts/check-invoice-bench.mjs /path/to/invoice-bench/cases
// See https://github.com/ritoon/invoice-bench/tree/HEAD/cases for the external KoSIT fixtures.
// This is a verdict comparison, not a complete XSD validator or official conformance test.
import { readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { validate } from "../dist/index.js";

if (!process.argv[2]) throw new Error("Provide the path to the populated invoice-bench cases directory.");
const root = resolve(process.argv[2]);
const rows = readFileSync(join(root, "cases.tsv"), "utf8").trimEnd().split(/\r?\n/).slice(1);
const totals = { valid: 0, accepted: 0, invalid: 0, rejected: 0, matched: 0 };
for (const line of rows) {
  const [, file, , hash, expected, rules, intent] = line.split("\t");
  if (expected === "excluded") continue;
  const path = resolve(root, file);
  if (!path.startsWith(root + sep) || !/^[0-9a-f]{12,64}$/.test(hash)) throw new Error("Bad case entry: " + file);
  const bytes = readFileSync(path);
  if (!createHash("sha256").update(bytes).digest("hex").startsWith(hash))
    throw new Error("Fixture mismatch: " + file);
  const { errors } = validate(bytes);
  // The reference omits BR-CO-25, which the benchmark tolerates on valid files.
  const rejected = errors.some((e) => expected !== "valid" || e.rule !== "BR-CO-25");
  if (expected === "valid") {
    totals.valid++;
    if (!rejected) totals.accepted++;
  } else if (expected === "invalid") {
    totals.invalid++;
    if (rejected) totals.rejected++;
    // The upstream Judge accepts an intended rule when KoSIT stopped at XSD.
    const canonical = id => id.toUpperCase().replace(/^BR-AF-/, "BR-IP-").replace(/^BR-AG-/, "BR-IG-");
    const got = new Set(errors.map(e => e.rule.startsWith("ATW-XSD-") ? "XSD" : canonical(e.rule)));
    const allowed = rules === "XSD" ? [rules, ...(intent || "").split(" ")] : rules.split(" ");
    if (allowed.some(id => got.has(canonical(id)))) totals.matched++;
    else console.log(file, "missing expected rule", rules, "got", [...got].join(" "));
  } else throw new Error("Unknown verdict for " + file);
  if (rejected === (expected === "valid")) {
    console.log(file, "expected", expected, rules ?? "", "got", errors.map((e) => e.rule).join(" ") || "accepted");
  }
}
console.log(totals);
if (!totals.invalid || !totals.valid || totals.rejected < totals.invalid || totals.matched < totals.invalid || totals.accepted < totals.valid)
  process.exitCode = 1;
