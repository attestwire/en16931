// Public regression gate. Expectations come from independent reference reports.
// Run after building. The optional export lets reviewers rerun the exact XML.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {validate} from '../dist/index.js';

const cases=JSON.parse(readFileSync(new URL('reference-cases.json',import.meta.url),'utf8'));
const roots={};
for(const syntax of ['ubl','cii']){
  const original=readFileSync(new URL('../fixtures/xrechnung-'+syntax+'-minimal.xml',import.meta.url),'utf8');
  roots[syntax]=Buffer.from(original.trimEnd().replace(/^<\?xml.*\?>/,"<?xml version='1.0' encoding='UTF-8'?>"));
}
assert.equal(cases.length,471);
assert.equal(new Set(cases.map(row=>row[0])).size,cases.length);
const counts={accept:0,schema:0,rules:0,excluded:0};
const failures=[];
const totals={};
for(const [name,change,[at,n,insert],digest,reference,codes] of cases){
  const root=roots[name.slice(0,3)];
  const bytes=Buffer.concat([root.subarray(0,at),Buffer.from(insert),root.subarray(at+n)]);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,name);
  if(process.argv[2])writeFileSync(join(process.argv[2],name+'.xml'),bytes,{flag:'wx'});
  counts[reference]++;
  for(const mode of ['strict','kosit']){
    const result=validate(bytes,{mode});
    const actual=result.errors.map(e=>e.rule);
    const stats=totals[mode]??={falsePass:0,falseRejection:0,missingReason:0};
    if(reference==='excluded')continue;
    if(reference==='accept'){
      if(!result.valid){
        stats.falseRejection++;
        // Intentionally narrower than the reference on a VAT boundary.
        // A different failure, including a structural rejection, is a regression.
        if(change!=='increase'||actual.some(k=>k!=='BR-S-08'))failures.push({name,mode,actual});
      }
      continue;
    }
    if(result.valid)stats.falsePass++;
    const reason=reference==='schema'?actual.some(k=>k.startsWith('ATW-XSD-')):codes.some(k=>actual.includes(k));
    if(!reason)stats.missingReason++;
    if(!reason||result.valid)failures.push({name,mode,change,reference,codes,actual});
  }
}
assert.deepEqual(counts,{accept:29,schema:193,rules:235,excluded:14});
console.log('KoSIT 1.6.3 / XRechnung 3.0.2 regression cases',counts,totals);
assert.deepEqual(failures.slice(0,10),[]);
for(const stats of Object.values(totals))assert.ok(stats.falseRejection<=1);
