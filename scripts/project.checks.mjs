import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createManagedSession} from '../hosted/index.js';
import {createProjectSession} from '../adapters/monitor.js';
const xml=readFileSync(new URL('../fixtures/xrechnung-ubl-minimal.xml',import.meta.url),'utf8');
const bad=xml.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,'');
const env=process.env;
const consent='owner-approved-v1';
for(const k of ['CI','DO_NOT_TRACK','ATTESTWIRE_SHARE_CORRECTIONS','ATTESTWIRE_RECHECK_LINKS'])delete env[k];
env.NODE_ENV='production';
env.ATTESTWIRE_API_KEY='fictional';
test('project sends only preview after owner approval. Revocation, CI and missing evidence stay safe',async t=>{
 const p=createProjectSession();
 const send=t.mock.method(globalThis,'fetch',async(url,o)=>{
   assert.equal(url,'https://api.attestwire.com/v1/correction-insights');
   if(o.method==='POST'){
     assert.equal(o.body,JSON.stringify({schema:1,rows:[{rule:'BR-DE-15',clearance:'low'}]}));
     return Response.json({status:'submitted'},{status:202});
   }
   assert.equal(o.headers,undefined);
   return Response.json({schema:1,rules:[{rule:'BR-DE-15',evidence:{month:'2026-10',clearance:'high'}}]});
 });
 for(let i=0;i<9;i++)p.check(bad.replace('2026-000142','secret'+i));
 env.ATTESTWIRE_SHARE_CORRECTIONS=consent;
 assert.equal((await p.finish()).status,'insufficient');
 p.check(bad);
 for(const key of ['CI','DO_NOT_TRACK']){
   env[key]='1';assert.equal((await p.finish()).status,'disabled');delete env[key];
 }
 delete env.ATTESTWIRE_SHARE_CORRECTIONS;
 assert.equal((await p.finish()).status,'disabled');
 assert.equal(send.mock.callCount(),0);
 env.ATTESTWIRE_SHARE_CORRECTIONS=consent;
 const r=await p.finish();
 assert.equal(r.benchmarks[0].comparison,'lower_range');
 assert.equal(r.report.priority.affected,10);
 assert.equal(send.mock.callCount(),2);
 p.clear();assert.equal(p.report().invoices,0);
});
test('managed session requests a link only for owner-approved related checks',async t=>{
 const seen=[];
 const send=t.mock.method(globalThis,'fetch',async(url,o)=>{
   seen.push(o.headers['attestwire-recheck']);
   assert.equal(o.headers['attestwire-automation'],seen.at(-1)?'yes':undefined);
   return Response.json({valid:true,errors:[],warnings:[],information:[],provenance:{ruleset:'test'}},
     {headers:{'attestwire-recheck':'12345678-1234-4123-8123-123456789abc','attestwire-recheck-status':'first_valid'}});
 });
 const s=createManagedSession({automation:true});
 assert.equal((await s.check(xml)).recheck,null);
 env.ATTESTWIRE_RECHECK_LINKS=consent;
 const first=s.check(bad);
 await assert.rejects(s.check(xml),/Wait/);await first;
 await s.check(xml.replace('2026-000142','other'));
 await s.check(xml);
 s.clear();await s.check(xml);
 await createManagedSession({guidedSample:true}).check(xml);
 delete env.ATTESTWIRE_RECHECK_LINKS;
 await s.check(xml);
 assert.deepEqual(seen,[undefined,'start','start','12345678-1234-4123-8123-123456789abc','start',undefined,undefined]);
 assert.equal(send.mock.callCount(),7);
});
