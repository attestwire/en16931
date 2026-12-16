import assert from 'node:assert/strict';
import test from 'node:test';
import {checkStripeReadiness} from '@attestwire/en16931/stripe-readiness';
import {recentInvoices} from './check.mjs';
const invoice={object:'invoice',number:'123',id:'in_fake',currency:'eur',customer_name:'Example',customer_address:{line1:'1',city:'Bonn',country:'DE',postal_code:'53111'},customer_email:'ap@example.org',metadata:{buyer_reference:'a'},lines:{data:[{description:'a',amount:12}]}};
test('flag incomplete records and preserve source',()=>{
 const before=structuredClone(invoice);
 assert.deepEqual(checkStripeReadiness(invoice).issues,[]);
 assert.deepEqual(invoice,before);
 assert.equal(checkStripeReadiness({...invoice,number:null,status:"open"}).draft,false);
 assert.throws(()=>checkStripeReadiness({}));
 const result=checkStripeReadiness({...invoice,number:null,metadata:{},lines:{data:[],has_more:true}});
 assert.deepEqual(result.issues.map(i=>i.field),['metadata.buyer_reference','lines','number']);
});
test('restricted read, fixed destination, no redirects or invoice contents in findings',async()=>{
 let calls=0;
 const send=async(url,o)=>{calls++;assert.equal(url,'https://api.stripe.com/v1/invoices?limit=10');assert.equal(o.method,'GET');assert.equal(o.redirect,'error');return Response.json({data:[invoice]})};
 for(const [k,n] of [['sk_test_bad',10],['rk_test_fake',0],['rk_test_fake',101]])await assert.rejects(recentInvoices(k,n,send));
 assert.deepEqual(await recentInvoices('rk_test_fake',10,send),[{draft:false,issues:[]}]);assert.equal(calls,1);
 await assert.rejects(recentInvoices('rk_test_fake',1,async()=>new Response(null,{status:403})),/403/);
});
