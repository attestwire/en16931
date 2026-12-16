// FNFE Flux 2 proof, separate from the dependency-free JS preflight. Download
// only the fixed public rule pack, on explicit setup. Never upload an invoice.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '1.4.0.04';
const commit = '97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d';
const source = 'https://raw.githubusercontent.com/fnfempe/France_RFE/' + commit + '/FNFE_RFE_INVOICE/';
const manifest = async () => JSON.parse(await readFile(new URL('./france-manifest.json', import.meta.url), 'utf8'));
function verify(bytes, path, [digest, length]) {
  if (bytes.length !== length || createHash('sha256').update(bytes).digest('hex') !== digest)
    throw new Error('French rule pack integrity check failed for ' + path);
}
async function localFile(dir, path, entry) {
  const file = resolve(dir, path);
  if ((await stat(file)).size !== entry[1]) throw new Error('Unexpected French rule file size for ' + path);
  verify(await readFile(file), path, entry);
}

export async function installFrenchRules(rulesDir) {
  if (!rulesDir || typeof rulesDir !== 'string') throw new TypeError('Provide a dedicated French rule directory.');
  const files = Object.entries(await manifest());
  let next = 0;
  async function download() {
    while (next < files.length) {
      const [path, entry] = files[next++];
      try { await localFile(rulesDir, path, entry); continue; }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      const response = await fetch(source + path, {
        method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error('French rule download failed for ' + path + ' (HTTP ' + response.status + ')');
      const bytes = Buffer.from(await response.arrayBuffer());
      verify(bytes, path, entry);
      const file = resolve(rulesDir, path);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    }
  }
  const settled = await Promise.allSettled(Array.from({length:4}, download));
  const failed = settled.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
  return { version, commit, files: files.length };
}

const en = 'urn:cen.eu:en16931:2017';
const extended = en + '#conformant#urn.cpro.gouv.fr:1p0:extended-ctc-fr';
const ram = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const rsm = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const ubl = 'urn:oasis:names:specification:ubl:schema:xsd:';
function one(el, namespace, name) {
  const nodes = el.children.filter(c => c.namespace === namespace && c.local === name);
  if (nodes.length !== 1) throw new TypeError('Expected one ' + name + ' for French profile selection (BT-24).');
  return nodes[0];
}
function select(root, pdf) {
  const cii = root.local === 'CrossIndustryInvoice' && root.namespace === rsm;
  if (!cii && (pdf || !['Invoice','CreditNote'].includes(root.local) || root.namespace !== ubl + root.local + '-2'))
    throw new TypeError('Expected French UBL Invoice or CreditNote, CII, or a Factur-X PDF with CII.');
  const bt24 = (cii
    ? one(one(one(root, rsm, 'ExchangedDocumentContext'), ram, 'GuidelineSpecifiedDocumentContextParameter'), ram, 'ID')
    : one(root, ubl + 'CommonBasicComponents-2', 'CustomizationID')).text.trim();
  const syntax = cii ? 'CII' : 'UBL';
  const french = syntax + '/EN16931/2xslt/BR-FR-Flux2-Schematron-' + syntax + '.xslt';
  if (pdf) {
    const level = bt24 === en ? 'EN16931' :
      ['urn:factur-x.eu:1p0:basicwl','urn:zugferd.de:2p0:basicwl'].includes(bt24) ? 'BASICWL' :
      [en+'#conformant#urn:factur-x.eu:1p0:extended',en+'#conformant#urn:zugferd.de:2p0:extended'].includes(bt24) ? 'EXTENDED' : null;
    if (!level) throw new TypeError('Expected Factur-X BASIC WL, EN16931 or EXTENDED in the PDF (BT-24).');
    const profile = 'Factur-X/' + level;
    return { profile, paths: [
      profile + '/1xsd/Factur-X_' + level + '.xsd',
      profile + '/2xslt/FACTUR-X_' + (level === 'BASICWL' ? 'BASIC-WL' : level) + '.xslt', french,
    ] };
  }
  if (bt24 !== en && bt24 !== extended) throw new TypeError('Expected EN16931 or EXTENDED-CTC-FR in the standalone XML (BT-24).');
  const level = bt24 === en ? 'EN16931' : 'EXTENDED-CTC-FR';
  const profile = syntax + '/' + level;
  return { profile, paths: [
    cii ? 'CII/1xsd-CII_D22B_uncoupled/CrossIndustryInvoice_100pD22B.xsd' : 'UBL/1xsd_UBL2.1/maindoc/UBL-' + root.local + '-2.1.xsd',
    profile + '/2xslt/' + level + '-' + syntax + (bt24 === en ? '-validation' : '') + '.xslt', french,
  ] };
}

function run(xml, jar, paths) {
  return new Promise((accept, reject) => {
    const child = spawn('java', ['-Xmx512m', '-cp', resolve(jar), fileURLToPath(new URL('./France.java', import.meta.url)), ...paths],
      { timeout: 90000, windowsHide:true, stdio:['pipe','pipe','ignore'] });
    let output = '';
    const fail = () => reject(new Error('French validation could not complete. Check JDK 17+, KOSIT_JAR and the FNFE rules. No verdict returned.'));
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > 6000000) { child.kill(); fail(); }
    });
    child.on('close', code => code === 0 ? accept(output) : fail());
    child.stdin.end(xml, 'utf8');
  });
}

export async function verifyFrenchInvoice(data, { rulesDir, kositJar = process.env.KOSIT_JAR } = {}) {
  if (!rulesDir || !kositJar) throw new TypeError('Set rulesDir and KOSIT_JAR for French verification.');
  if (!(data instanceof Uint8Array) && typeof data !== 'string') throw new TypeError('Supply XML text, UTF-8 bytes or PDF bytes.');
  if (data.length > 16 * 1024 * 1024) throw new RangeError('French verification accepts up to 16 MiB.');
  const { parseXml, extractFacturX } = await import('../dist/index.js');
  const pdf = typeof data !== 'string' && Buffer.from(data.subarray(0,5)).toString() === '%PDF-';
  const xml = pdf ? extractFacturX(data).xml : typeof data === 'string' ? data : new TextDecoder('utf-8',{fatal:true}).decode(data);
  const { profile, paths } = select(parseXml(xml), pdf);
  // The checked local directory must be operator-controlled and read-only to tenants.
  const entries = await manifest();
  for (const [path, entry] of Object.entries(entries)) await localFile(rulesDir, path, entry);
  const result = await run(xml, kositJar, paths.map(path => resolve(rulesDir, path)));
  const lines = result.trimEnd().split(/\r?\n/);
  const summary = /^DONE\t(\d+)\t(\d+)\t(all|xsd)$/.exec(lines.pop());
  if (!summary || lines.length !== Math.min(200, Number(summary[1]))) throw new Error('Incomplete French validation output.');
  const findings = lines.map(line => {
    const [phase, ...encoded] = line.split('\t');
    if (!['xsd','profile','france'].includes(phase) || encoded.length !== 4) throw new Error('Malformed French validation output.');
    const [rule, severity, location, message] = encoded.map(v => Buffer.from(v,'base64').toString());
    return { phase, rule, severity, location, message };
  });
  const errors = Number(summary[2]);
  return { version, commit, profile, valid: errors === 0 && summary[3] === 'all', errors, total: Number(summary[1]),
    checked: summary[3] === 'all' ? ['xsd','profile','france'] : ['xsd'], findings };
}
