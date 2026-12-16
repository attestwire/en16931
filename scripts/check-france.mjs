// Optional reference run. Files come from a local checkout of the FNFE
// version in proof/FRANCE.md. No network or mutations to the supplied files.
import { strict as assert } from 'node:assert';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { verifyFrenchInvoice } from '../proof/index.js';

const [source, rulesDir] = process.argv.slice(2);
if (!source || !rulesDir || !process.env.KOSIT_JAR)
  throw new Error('Set KOSIT_JAR, then run node scripts/check-france.mjs <France_RFE checkout> <rulesDir>');
const base = resolve(source, 'FNFE_RFE_INVOICE', 'Z.example', 'TEST');
let total = 0;
for (const [format, level, count] of [
  ['UBL','EN16931',8], ['UBL','EXTENDED-CTC-FR',5],
  ['CII','EN16931',8], ['CII','EXTENDED-CTC-FR',5],
  ['FX','EN16931',8], ['FX','BASICWL',2], ['FX','EXTENDED',5],
]) {
  const dir = join(base, format, level);
  const files = (await readdir(dir)).filter(f => f.endsWith(format === 'FX' ? '.pdf' : '.xml'));
  assert.equal(files.length, count, 'Unexpected FNFE example set for ' + dir);
  for (const file of files) {
    const report = await verifyFrenchInvoice(await readFile(join(dir,file)),{rulesDir});
    assert.equal(report.profile, (format === 'FX' ? 'Factur-X' : format) + '/' + level);
    assert.deepEqual(report.checked, ['xsd','profile','france']);
    assert.equal(report.valid, true, file + ' ' + report.findings.map(f => f.rule).join(' '));
    total++;
  }
  console.log(format, level, count, 'accepted');
}
const example = await readFile(join(base, 'CII', 'EN16931', 'UC1_F202500003_00-INV_20250701_EN16931_FX_CII_Commentee.xml'), 'utf8');
const badDate = await verifyFrenchInvoice(example.replace('>20250701<', '>20260229<'), {rulesDir});
assert.equal(badDate.valid, false);
assert.ok(badDate.findings.some(f => f.phase === 'france' && f.rule === 'BR-FR-03_BT-2'));
const badNote = await verifyFrenchInvoice(example.replace('>PMT<', '>AAI<'), {rulesDir});
assert.equal(badNote.valid, false);
assert.ok(badNote.findings.some(f => f.phase === 'france' && f.rule === 'BR-FR-05_BT-22_PMT'));
const badSchema = await verifyFrenchInvoice(example.replace('<ram:TypeCode>', '<ram:UnknownElement/><ram:TypeCode>'), {rulesDir});
assert.equal(badSchema.valid, false);
assert.deepEqual(badSchema.checked, ['xsd']);
console.log(total, 'FNFE invoices accepted. Three invalid variants rejected.');
