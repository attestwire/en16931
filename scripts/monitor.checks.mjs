import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createResolutionMonitor} from '../adapters/monitor.js';
const template=readFileSync(new URL('../fixtures/xrechnung-ubl-minimal.xml',import.meta.url),'utf8');
function corrected(m,n){
  const xml=template.replace('2026-000142','private-'+n);
  m.track(xml.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,''));
  assert.ok(m.track(xml).comparison.resolved.includes('BR-DE-15'));
  return xml;
}
const response = `<ApplicationResponse xmlns="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"
 xmlns:c="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
 xmlns:a="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
 <c:CustomizationID>urn:fdc:peppol.eu:poacc:trns:invoice_response:3</c:CustomizationID>
 <c:ProfileID>urn:fdc:peppol.eu:poacc:bis:invoice_response:3</c:ProfileID>
 <c:ID>response_42</c:ID>
 <a:DocumentResponse>
   <a:Response><c:ResponseCode>AP</c:ResponseCode></a:Response>
   <a:DocumentReference><c:ID>in_42</c:ID><c:DocumentTypeCode>380</c:DocumentTypeCode></a:DocumentReference>
 </a:DocumentResponse>
</ApplicationResponse>`;
function reply(m,xml,i,answer='AP'){
  return m.record(xml,'peppol',response.replace('in_42','private-'+i).replace('>AP<','>'+answer+'<'),
    {revisionMatched:true,verified:true,live:true,expectedId:'private-'+i});
}
test('separate invoice revisions, conflicting buyer responses and replay',()=>{
  const m=createResolutionMonitor(), xml=corrected(m,1);
  assert.equal(m.record(xml,'peppol',response.replace('in_42','private-1'),{verified:true,live:true,expectedId:'private-1'}).status,'ignored');
  assert.equal(reply(m,xml,2).status,'ignored');
  assert.equal(reply(m,xml+' ',1).status,'ignored');
  assert.equal(reply(m,xml,1).status,'recorded');
  assert.equal(reply(m,xml,1).status,'duplicate');
  m.track(xml);
  assert.equal(m.report().rules[0].accepted,1);
  assert.equal(reply(m,xml,1,'RE').status,'recorded');
  assert.equal(m.report().rules[0].accepted,0);
  assert.equal(m.report().rules[0].rejected,0);
  const b=corrected(m,2);
  reply(m,b,2);m.track(b+' ');
  assert.equal(m.report().rules[0].accepted,0);
  assert.ok(!JSON.stringify(m.report()).includes('private-'));
  m.clear(); assert.equal(m.report().invoices,0);
});
test('offline by default, explicit consent, suppressed small groups and fixed payload',async t=>{
  const m=createResolutionMonitor(),opts={apiKey:'test',production:true,ownerConsent:true};
  const outbound=t.mock.method(globalThis,'fetch',async(url,o)=>{
    assert.equal(url,'https://api.attestwire.com/v1/correction-insights');
    assert.equal(o.redirect,'error');
    if(o.method==='POST'){
      assert.equal(o.body,'{"schema":1,"rows":[{"rule":"BR-DE-15","clearance":"high","buyer":"high"}]}');
      return new Response('{}',{status:202});
    }
    assert.equal(o.headers,undefined);assert.equal(o.body,undefined);
    return Response.json({schema:1,rules:[]});
  });
  for(let i=1;i<=9;i++)reply(m,corrected(m,i),i);
  assert.equal((await m.contribute(opts)).status,'insufficient');
  const last=corrected(m,10);
  assert.deepEqual(m.preview().rows,[{rule:'BR-DE-15',clearance:'high'}]);
  reply(m,last,10);
  for(const override of [{production:false},{ownerConsent:false},{apiKey:''},{ownerConsent:1}]){
    assert.equal((await m.contribute({...opts,...override})).status,'disabled');
  }
  assert.equal(outbound.mock.callCount(),0);
  assert.equal((await m.contribute(opts)).status,'submitted');
  assert.equal((await m.recommendations()).length,1);
  assert.equal(outbound.mock.callCount(),2);
});
