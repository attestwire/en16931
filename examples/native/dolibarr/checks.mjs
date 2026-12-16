import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mapInvoice} from '@attestwire/en16931/dolibarr';

const sample=(name='')=>JSON.parse(readFileSync(new URL((name?name+'-':'')+'fixture.json',import.meta.url)));
test('Dolibarr mixed sale uses local dates, exact quantity and two VAT bands',()=>{
  const {sales,settings}=sample();
  const before=structuredClone({sales,settings});
  const result=mapInvoice(sales,settings);
  assert.deepEqual({sales,settings},before);
  assert.equal(result.issueDate,'2026-12-16');
  assert.equal(result.dueDate,'2027-01-15');
  assert.equal(result.lines[0].quantity,0.5);
  assert.equal(result.lines[0].unitCode,'HUR');
  assert.deepEqual(result.lines.map(x=>x.vatRate),[19,7]);
  assert.deepEqual(result.declaredTotals,{taxExclusiveAmount:120,taxAmount:20.4,taxInclusiveAmount:140.4,payableAmount:140.4});
});
test('Dolibarr preserves day at local midnight and excludes private properties',()=>{
  const {sales,settings}=sample();
  settings.timeZone='Europe/Berlin';
  sales.date-=3600;
  sales.date_lim_reglement-=3600;
  sales.online_payment_url=sales.note_private=settings.seller.address.internal=settings.payment.apiKey='PRIVATE';
  const result=mapInvoice(sales,settings);
  assert.equal(result.issueDate,'2026-12-16');
  assert.equal(result.dueDate,'2027-01-15');
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});
test('Dolibarr applied deposit reduces only the payable amount',()=>{
  const {sales,settings}=sample('advance');
  const result=mapInvoice(sales,settings);
  assert.equal(result.paidAmount,23.8);
  assert.equal(result.declaredTotals.taxInclusiveAmount,140.4);
  assert.equal(result.declaredTotals.payableAmount,116.6);
});
test('Dolibarr credit references the printed invoice and reverses direction just once',()=>{
  const {sales,settings}=sample('credit');
  const result=mapInvoice(sales,settings);
  assert.equal(result.invoiceTypeCode,'381');
  assert.equal(result.precedingInvoices[0].invoiceNumber,'ATW-4-mixed');
  assert.equal(result.lines[0].unitPrice,20);
  assert.equal(result.declaredTotals.payableAmount,21.4);
  assert.ok(!result.dueDate);
});
test('Dolibarr dollar invoice keeps the company balance separate',()=>{
  const {sales,settings}=sample('fx');
  const result=mapInvoice(sales,settings);
  assert.equal(result.currency,'USD');
  assert.equal(result.declaredTotals.payableAmount,175.5);
  assert.equal(result.declaredTotals.taxAmount,25.5);
  assert.equal(result.vatAccountingCurrency,'EUR');
  assert.equal(result.taxAmountInAccountingCurrency,20.4);
});
for(const [title,name,mutate] of [
  ['standalone deposit','deposit',()=>{}],
  ['draft','',s=>s.status=0],
  ['cancelled','',s=>s.status=3],
  ['later payment','',s=>s.totalpaid='10.00'],
  ['credit already applied','',s=>s.totalcreditnotes=5],
  ['company mismatch','',s=>s.entity='2'],
  ['customer mismatch','',s=>s.socid='5'],
  ['discount','',s=>s.lines[0].remise_percent='5'],
  ['local tax','',s=>s.total_localtax1=2],
  ['mistyped amount','',s=>s.total_ttc='140,40'],
  ['duplicate line','',s=>s.lines[1].id=s.lines[0].id],
  ['wrong invoice link','',s=>s.lines[0].fk_facture='88'],
  ['markup in description','',s=>s.lines[0].desc='<p>item</p>'],
  ['missing line unit','',(_,c)=>c.units={}],
  ['missing balance','',s=>delete s.remaintopay],
  ['missing time zone','',(_,c)=>delete c.timeZone],
  ['bad payment date','',s=>s.date_lim_reglement=-3600],
  ['misapplied deposit','advance',s=>s.totaldeposits=20],
  ['missing credit link','credit',(_,c)=>delete c.originalInvoice],
  ['incorrect credit sign','credit',s=>s.lines[0].subprice=20],
  ['different exchange rate','fx',s=>s.multicurrency_tx='1.27'],
  ['inconsistent base net','fx',s=>s.total_ht='121'],
  ['foreign currency balance used as base','fx',s=>s.remaintopay=175.5],
  ['SEPA on dollar invoice','fx',(_,c)=>c.payment.meansCode='58'],
  ['foreign advance','fx',s=>{s.totaldeposits=20;s.remaintopay=120.4;}]
]){
  test('Dolibarr stops '+title,()=>{
    const {sales,settings}=sample(name);
    mutate(sales,settings);
    assert.throws(()=>mapInvoice(sales,settings),e=>e.constructor===Error);
  });
}
