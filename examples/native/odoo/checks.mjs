import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapInvoice } from '@attestwire/en16931/odoo';

const source=JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)));
const clone=()=>structuredClone(source);
test('mixed VAT on the posted German sale',()=>{
  const {sales,settings}=clone();
  sales.lines.reverse();
  const result=mapInvoice(sales,settings);
  assert.deepEqual(result.declaredTotals,{taxExclusiveAmount:120,taxAmount:20.4,taxInclusiveAmount:140.4,payableAmount:140.4});
  assert.deepEqual(result.lines.map(l=>[l.unitCode,l.vatRate]),[['HUR',19],['C62',7]]);
  assert.equal(result.paidAmount,undefined);
});
test('only chosen invoice fields leave the mapper',()=>{
  const {sales,settings}=clone();
  sales.move.narration='private';
  settings.seller.contact.note='private';
  settings.payment.token='private';
  const before=structuredClone({sales,settings});
  assert.ok(!JSON.stringify(mapInvoice(sales,settings)).includes('private'));
  assert.deepEqual({sales,settings},before);
});
test('a confirmed advance must match the posted balance, invoice and currency',()=>{
  const {sales,settings}=clone();
  const m=sales.move;
  m.amount_residual=120.4;
  m.payment_state='partial';
  assert.throws(()=>mapInvoice(sales,settings),/advance/);
  const paid={amount:20,currency:'EUR',moveId:m.id};
  for (const change of [{amount:10},{currency:'USD'},{moveId:m.id+1}]) {
    assert.throws(()=>mapInvoice(sales,{...settings,confirmedPayment:{...paid,...change}}));
  }
  const out=mapInvoice(sales,{...settings,confirmedPayment:paid});
  assert.equal(out.paidAmount,20);
  assert.equal(out.declaredTotals.payableAmount,120.4);
});
test('signed totals on a reconciled customer credit',()=>{
  const {sales,settings}=clone();
  const m=sales.move;
  sales.original={...m,id:500,name:'INV-500'};
  Object.assign(m,{move_type:'out_refund',reversed_entry_id:[500,'INV-500'],payment_state:'paid',amount_residual:0});
  for(const key of ['amount_untaxed_signed','amount_total_signed','amount_tax_signed']) m[key]*=-1;
  const out=mapInvoice(sales,settings);
  assert.equal(out.invoiceTypeCode,'381');
  assert.equal(out.declaredTotals.payableAmount,140.4);
  assert.equal(out.precedingInvoices[0].invoiceNumber,'INV-500');
  for (const change of [{id:12},{partner_id:[99,'Other']},{currency_id:[1,'GBP']},{state:'draft'}]) {
    assert.throws(()=>mapInvoice({...sales,original:{...sales.original,...change}},settings));
  }
});
test('company VAT uses Odoo invoice units per company unit',()=>{
  const {sales,settings}=clone();
  const m=sales.move;
  Object.assign(m,{currency_id:[1,'USD'],invoice_currency_rate:1.25,amount_total_signed:112.32,amount_tax_signed:16.32,amount_untaxed_signed:96});
  assert.throws(()=>mapInvoice(sales,settings),/transfer/);
  settings.payment.meansCode='30';
  const result=mapInvoice(sales,settings);
  assert.equal(result.taxAmountInAccountingCurrency,16.32);
  assert.equal(result.vatAccountingCurrency,'EUR');
  m.invoice_currency_rate=0.8;
  assert.throws(()=>mapInvoice(sales,settings),/exchange rate/);
});
for (const [label,change] of Object.entries({
  draft:s=>s.move.state='draft',
  vendor:s=>s.move.move_type='in_invoice',
  reversal:s=>s.move.payment_state='reversed',
  company:s=>s.move.company_id[0]++,
  buyer:s=>s.move.partner_id[0]++,
  tax:s=>s.taxes[0].amount=20,
  missing:s=>s.lines.pop(),
  duplicate:s=>s.lines[0].id=s.lines[1].id,
  relation:s=>s.lines[0].move_id[0]++,
  price:s=>s.lines[0].price_unit+=0.01,
  quantity:s=>s.lines[0].quantity=-2,
  discount:s=>s.lines[0].discount=10,
  stacked:s=>s.lines[0].tax_ids.push(17),
  inclusive:s=>s.taxes[0].price_include=true,
  subtotal:s=>s.lines[0].price_subtotal+=0.01,
  gross:s=>s.move.amount_total+=0.01,
  converted:s=>s.move.amount_tax_signed+=0.01,
  unconfirmed:s=>s.move.amount_residual=0,
  unknownUnit:s=>s.lines[0].product_uom_id=false
})) test('reject '+label,()=>{
  const {sales,settings}=clone();
  change(sales);
  assert.throws(()=>mapInvoice(sales,settings));
});

test('Odoo 18 posted invoice, advance, fractional, FX and reversal records',()=>{
  const posted=JSON.parse(readFileSync(new URL('./posted.json',import.meta.url)));
  const expected={open:140.4,advance:120.4,credit:140.4,partial:21.4,fx:140.4,fraction:59.5};
  for(const [name,{sales,journal,payment}] of Object.entries(posted)){
    const {settings}=clone();
    assert.ok(Math.abs(journal.reduce((sum,row)=>sum+row.balance,0))<1e-6);
    if(name==='sale'||name==='deposit'){
      assert.throws(()=>mapInvoice(sales,settings),name==='sale'?/reversed/:/advance/);
      continue;
    }
    if(name==='fx') settings.payment.meansCode='30';
    if(name==='advance'){
      assert.ok(payment.date<sales.move.invoice_date);
      assert.equal(payment.state,'paid');
      settings.confirmedPayment={moveId:sales.move.id,currency:payment.currency_id[1],amount:payment.amount};
    }
    const document=mapInvoice(sales,settings);
    assert.equal(document.declaredTotals.payableAmount,expected[name]);
    if (name==='fx') assert.equal(document.taxAmountInAccountingCurrency,16.32);
    if (sales.original) assert.equal(document.precedingInvoices[0].invoiceNumber,sales.original.name);
  }
});
