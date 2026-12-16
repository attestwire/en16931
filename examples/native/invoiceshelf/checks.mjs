import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mapInvoice} from '@attestwire/en16931/invoiceshelf';
const fixture = JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)));
const run = (change = ()=>{}) => {
  const {sales,settings}=structuredClone(fixture);
  change(sales.data,settings);
  return mapInvoice(sales,settings);
};
test('mixed line rates, cents, date and units',()=>{
  const invoice=run();
  assert.deepEqual(invoice.declaredTotals,{taxExclusiveAmount:120,taxAmount:20.4,taxInclusiveAmount:140.4,payableAmount:140.4});
  assert.deepEqual(invoice.lines.map(l=>[l.vatRate,l.unitCode,l.unitPrice]),[[19,'HUR',50],[7,'C62',20]]);
  assert.equal(invoice.issueDate,'2026-12-16');
});
test('an explicitly reconciled advance reduces the payable amount',()=>{
  const invoice=run((s,c)=>{s.paid_status='PARTIALLY_PAID';s.base_due_amount=s.due_amount=12040;c.advanceMinor=2000;c.advanceInvoiceId=s.id;});
  assert.equal(invoice.paidAmount,20);
  assert.equal(invoice.declaredTotals.payableAmount,120.4);
});
test('foreign VAT uses posted values',()=>{
  const invoice=run((s,c)=>{
    s.currency.code='USD'; s.exchange_rate=.9; c.payment.meansCode='30';
    s.base_total=s.base_due_amount=12636;s.base_tax=1836;s.base_sub_total=10800;
  });
  assert.equal(invoice.vatAccountingCurrency,'EUR');
  assert.equal(invoice.taxAmountInAccountingCurrency,18.36);
});
test('private customer, note, item and bank metadata stay local',()=>{
 const out=run((s,c)=>{s.notes=s.unique_hash=s.customer.email=s.items[0].description=c.payment.secret=c.buyer.address.secret='PRIVATE';});
 assert.ok(!JSON.stringify(out).includes('PRIVATE'));
});
for (const [label, change] of Object.entries({
  draft:s=>s.status='DRAFT',
  credit:s=>s.status='CREDIT_NOTE',
  sign:s=>s.items[0].quantity=-1,
  date:s=>s.invoice_date='2026-02-29',
  company:s=>s.company.id++,
  customer:s=>s.customer_id++,
  unit:s=>s.items[0].unit_name='unknown',
  duplicate:s=>s.items[0].id=s.items[1].id,
  'different invoice':s=>s.items[0].invoice_id++,
  'different tax type':s=>s.items[0].taxes[0].tax_type_id+=1000,
  'fixed tax':s=>s.items[0].taxes[0].calculation_type='fixed',
  'compound VAT':s=>s.items[0].taxes[0].compound_tax=1,
  'stacked VAT':s=>s.items[0].taxes.push(s.items[0].taxes[0]),
  'both tax modes':s=>s.taxes=s.items[0].taxes,
  'unreconciled item VAT':s=>s.items[0].tax++,
  'odd cents':s=>s.items[0].price+=.1,
  discount:s=>s.discount_val=1,
  'tax included':s=>s.tax_included=1,
  'unexpected payment':s=>{s.paid_status='PARTIALLY_PAID';s.due_amount=s.base_due_amount=12040;},
  'wrong allocation':(s,c)=>{s.paid_status='PARTIALLY_PAID';s.due_amount=s.base_due_amount=12040;c.advanceMinor=2000;c.advanceInvoiceId=s.id+1;},
  'currency precision':s=>s.currency.precision=3,
  'base total':s=>s.base_total++,
  'base VAT':s=>s.base_tax++,
  'unmapped currency':s=>s.currency.code='JPY',
  'wrong rate':s=>s.exchange_rate=2,
  'missing contact':(s,c)=>delete c.seller.contact,
  'wrong payment':(s,c)=>c.payment.meansCode='59'
})) test('reject '+label,()=>assert.throws(()=>run(change)));
