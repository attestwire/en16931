// Run after tsc. Keep the reviewed source tables readable, but spare every
// importer the cost of parsing thousands of messages before the first check.
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { guidance, TRANSLATED_RULES } from "../dist/translations.js";
import { FINDING_LANGUAGES } from "../dist/localize.js";
import { packedGuidance } from "../dist/packed-guidance.js";

const languages = FINDING_LANGUAGES.filter(code => code !== "en");
const tables = Object.fromEntries(languages.map(code => {
  const rows = TRANSLATED_RULES.map(rule => guidance(code, rule));
  const utf8 = Buffer.from(JSON.stringify(rows));
  return [code, [deflateRawSync(utf8, { level: 9 }).toString("base64"), utf8.length]];
}));

// Fail the build before writing if a row is missing, reordered or damaged.
const unpack = packedGuidance(TRANSLATED_RULES, tables);
for (const code of languages) {
  for (const rule of TRANSLATED_RULES) {
    const row = guidance(code, rule);
    assert.ok(row && row.length === 2, code + " " + rule);
    assert.deepEqual(unpack(code, rule), row, code + " " + rule);
  }
}
writeFileSync(new URL("../dist/translations.js", import.meta.url),
  'import { packedGuidance } from "./packed-guidance.js";\n' +
  'export const TRANSLATED_RULES = Object.freeze(' + JSON.stringify(TRANSLATED_RULES) + ');\n' +
  'export const guidance = packedGuidance(TRANSLATED_RULES, ' + JSON.stringify(tables) + ');\n');
