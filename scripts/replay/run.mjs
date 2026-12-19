// Rebuild synthetic documents in memory from the fictional Dolibarr example. No local invoice input.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate, generateXRechnungUBL, generateCii } from '../../dist/index.js';
import { mapInvoice } from '../../adapters/dolibarr.js';

const read = name => readFileSync(new URL(name, import.meta.url));
const sha = b => createHash('sha256').update(b).digest('hex');
const version = JSON.parse(read('../../package.json')).version;
const evidence = JSON.parse(read('../blind/'+version+'.json'));
const manifest = read('manifest.json'), labels = read('labels.json');
assert.equal(sha(manifest),evidence.manifest);
assert.equal(sha(labels),evidence.labelsHash);
const rows = JSON.parse(labels);
assert.equal(rows.length,evidence.cases.length);
const {sources,templates,edits} = JSON.parse(read('changes.json'));
assert.equal(edits.length,rows.length);
const all = process.argv.includes('--all');
const output = process.argv.includes('--export') ? process.argv[process.argv.indexOf('--export')+1] : undefined;
if (process.argv.includes('--export')) {
  assert(output,'Pass an unused directory after --export');
  mkdirSync(output);
  for (const syntax of ['XRechnung','UBL','CII','templates']) mkdirSync(join(output,syntax));
  writeFileSync(join(output,'manifest.json'),manifest);
}
const { sales, settings } = JSON.parse(read('../../examples/native/dolibarr/fixture.json'));
const invoice = mapInvoice(sales, settings);
const seeds = new Map();
for (const [syntax,generate] of [['UBL',generateXRechnungUBL],['CII',generateCii]]) {
  const b = Buffer.from(generate({...invoice,profile:'xrechnung-'+syntax.toLowerCase()}));
  assert.equal(sha(b),sources[syntax],syntax);
  seeds.set(syntax,b);
  if (output) writeFileSync(join(output,'templates',syntax+'.xml'),b,{flag:'wx'});
}
function patch(input,edits) {
  return Buffer.concat(edits.map(e => typeof e==='string' ? Buffer.from(e,'hex') : input.subarray(e[0],e[0]+e[1])));
}
const originals = new Map(Object.entries(templates).map(([key,ops])=>[key,patch(seeds.get(key.split('/')[0]),ops)]));
const docs = rows.map((row,i)=>{
  const [key,ops]=edits[i];
  const bytes=patch(originals.get(key),ops);
  assert.equal(sha(bytes),row.sha256,row.file);
  assert.match(row.file,/^(XRechnung|UBL|CII)\/\d+\.xml$/);
  const [hash,profile,syntax,stage]=evidence.cases[i];
  assert.deepEqual([hash,profile,syntax,stage],[row.sha256,row.file.startsWith('XRechnung/')?'XRechnung':'Peppol',row.syntax,row.stage]);
  if(output) writeFileSync(join(output,row.file),bytes,{flag:'wx'});
  return bytes;
});
console.log('Verified',docs.length,'XML files for',version);
const methods = new Map([[2,b=>validate(b,{mode:'strict'})],[3,b=>validate(b,{mode:'kosit'})]]);
if(all) for(const [id,run] of await (await import('./comparators.mjs')).load()) methods.set(id,run);
const mismatches=[];
for(const [id,run] of methods) {
  const meta=evidence.methods[id];
  const counts={};
  for(const [i,row] of rows.entries()){
    const [,profile,,stage,results]=evidence.cases[i];
    const totals=counts[profile]??={agree:0,miss:0,extra:0,exception:0,excluded:0};
    let actual;
    try {
      const verdict=await run(Buffer.from(docs[i]));
      assert.equal(typeof verdict.valid,'boolean');
      actual=verdict.valid?'P':verdict.errors.some(e=>row.codes.includes(e.rule))?'M':'R';
    } catch(e) {
      if(id<4) throw e;
      actual='E';
    }
    if(actual!==results[id]) mismatches.push({file:row.file,method:id,expected:results[id],actual});
    if(stage==='excluded') totals.excluded++;
    else if(actual==='E') totals.exception++;
    else if((actual==='P')===(stage==='pass')) totals.agree++;
    else if(actual==='P') totals.miss++;
    else totals.extra++;
  }
  console.log(meta.pkg,meta.version,id<4?(id%2?'kosit':'strict'):'',counts);
}
assert(!mismatches.length,JSON.stringify(mismatches.slice(0,10)));
console.log('Every replayed outcome matched the published record.');
