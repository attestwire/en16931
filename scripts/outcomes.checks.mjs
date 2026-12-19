import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutcomeTracker } from '../adapters/outcomes.js';

const verified = {verified:true,live:true,expectedId:'in_42'};
const invoice = {object:'invoice', id:'in_42',livemode:true,status:'paid',amount_paid:4321,amount_remaining:0,customer_email:'private@example.invalid'};
const event = {object:'event',type:'invoice.paid',livemode:true,data:{object:invoice}};
const shop = {id:123,test:false,cancelled_at:null,financial_status:'paid',total_price:'42.50'};
const woo = {id:123,date_paid_gmt:'2026-12-18T17:10:15',status:'processing',total:'42.50',refunds:[]};
const shopContext = {...verified,expectedId:'123',topic:'orders/paid'};
const wooContext = {...shopContext,topic:'order.updated'};
const xml = `<ApplicationResponse xmlns="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"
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

test('authentication, production and expected reference are all required',()=>{
  const tracker=createOutcomeTracker();
  for(const [source,input,context] of [['peppol',xml,verified],['stripe',event,verified],['shopify',shop,shopContext],['woocommerce',woo,wooContext]]) {
    for(const opts of [undefined,null,{...context,live:false},{...context,verified:'true'},{...context,expectedId:'other'}])
      assert.deepEqual(tracker.record(source,input,opts),{status:'ignored'});
  }
  assert.deepEqual(tracker.stats(),{marked_paid:0,payment_failed:0,buyer_accepted:0,buyer_rejected:0});
});

test('Stripe failed attempt then marked paid, without claiming buyer approval',()=>{
  const t=createOutcomeTracker();
  const failed={...event,type:'invoice.payment_failed',data:{object:{...invoice,amount_paid:0,amount_remaining:4321,status:'open'}}};
  assert.equal(t.record('stripe',failed,verified).signal,'payment_failed');
  assert.deepEqual(t.record('stripe',event,verified),{status:'recorded',source:'stripe',signal:'marked_paid'});
  assert.deepEqual(t.record('stripe',{...event,id:'another_event'},verified),{status:'duplicate'});
  for(const e of [{...event,livemode:false},{...event,type:'invoice.payment_failed'},{...event,type:'invoice.sent'},...[
    {status:'open'},{amount_paid:0},{amount_remaining:1},{livemode:false}
  ].map(changes=>({...event,data:{object:{...invoice,...changes}}}))])
    assert.equal(t.record('stripe',e,verified).status,'ignored');
  const counts=t.stats();
  counts.marked_paid=99;
  assert.deepEqual(t.stats(),{marked_paid:1,payment_failed:1,buyer_accepted:0,buyer_rejected:0});
  assert.equal(JSON.stringify(t),'{}');
  t.clear();
  assert.equal(t.stats().marked_paid,0);
  assert.equal(t.record('stripe',event,verified).status,'recorded');
});

test('store orders require a matching topic, evidence and safe ID',()=>{
  const t=createOutcomeTracker();
  for(const [source,body,options,bad] of [
    ['shopify',shop,shopContext,[{cancelled_at:'2026-01-01'},{test:true},{financial_status:'pending'},{total_price:'0.00'}]],
    ['woocommerce',woo,wooContext,[{refunds:[{}]},{status:'failed'},{date_paid_gmt:'2026-02-29T12:00:00'},{date_paid_gmt:null}]]
  ]){
    for(const delta of bad) assert.equal(t.record(source,{...body,...delta},options).status,'ignored');
    assert.equal(t.record(source,body,{...options,topic:'other'}).status,'ignored');
    const id=Number.MAX_SAFE_INTEGER+1;
    assert.equal(t.record(source,{...body,id},{...options,expectedId:id}).status,'ignored');
    assert.equal(t.record(source,body,options).signal,'marked_paid');
    assert.equal(t.record(source,body,{...options,expectedId:123}).status,'duplicate');
  }
  assert.equal(t.stats().marked_paid,2);
});

test('only explicit T111 responses for one matching invoice count',()=>{
  const t=createOutcomeTracker();
  for(const body of [null,'',xml.replace('trns:invoice_response','trns:mlr'),xml.replace('380','381'),
    xml.replace('ApplicationResponse-2','Other-2'),xml.replace('>AP<','>RE<').replace('in_42','wrong'),
    xml.replace('<c:ResponseCode>','<c:ResponseCode>RE</c:ResponseCode><c:ResponseCode>'),
    '<!DOCTYPE html>'+xml,...['AB','IP','CA','PD','UQ'].map(code=>xml.replace('>AP<','>'+code+'<'))])
    assert.deepEqual(t.record('peppol',body,verified),{status:'ignored'});
  assert.equal(t.record('peppol',xml.replace('>AP<','>RE<'),verified).signal,'buyer_rejected');
  assert.equal(t.record('peppol',xml,verified).signal,'buyer_accepted');
  assert.equal(t.record('peppol',xml,verified).status,'duplicate');
  assert.deepEqual(t.stats(),{marked_paid:0,payment_failed:0,buyer_accepted:1,buyer_rejected:1});
});

test('a full tracker refuses new observations without evicting duplicates',()=>{
  const t=createOutcomeTracker();
  for(let i=1;i<=10000;i++)
    assert.equal(t.record('shopify',{...shop,id:i},{...shopContext,expectedId:i}).status,'recorded');
  assert.equal(t.record('shopify',{...shop,id:10001},{...shopContext,expectedId:10001}).status,'full');
  assert.equal(t.record('shopify',shop,shopContext).status,'duplicate');
});
