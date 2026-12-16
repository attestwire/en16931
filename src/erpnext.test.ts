import { expect, test } from 'vitest';
import { validateInput, generateXRechnungUBL, validate } from './index.js';
import { clean } from './testkit.js';
import { mapInvoice } from '../adapters/erpnext.js';
import { example } from '../examples/native/erpnext/cases.mjs';

test.each(['xrechnung-ubl','xrechnung-cii','facturx-en16931','en16931'] as const)('duplicate VAT total in %s', profile=>{
  const result=validateInput({...clean,profile,vatAccountingCurrency:'EUR',taxAmountInAccountingCurrency:285});
  expect(result.errors.map(e=>e.rule)).toContain('ATW-DUPLICATE-VAT-CURRENCY');
  const bare=validateInput({...clean,profile,vatAccountingCurrency:'EUR'});
  expect(bare.errors.some(e=>e.rule==='ATW-DUPLICATE-VAT-CURRENCY')).toBe(profile.startsWith('xrechnung'));
});
test.each(['xrechnung-ubl','xrechnung-cii'] as const)('converted VAT sign in %s',profile=>{
  const result=validateInput({...clean,profile,vatAccountingCurrency:'USD',taxAmountInAccountingCurrency:-15});
  expect(result.errors.map(e=>e.rule)).toContain('ATW-CONVERTED-VAT-SIGN');
});
test.each(['58','59','30'])('non-euro settlement with payment code %s',meansCode=>{
  const invoice={...clean,currency:'USD',payment:{...clean.payment,meansCode}};
  const result=validateInput(invoice);
  expect(result.warnings.some(e=>e.rule==='ATW-SEPA-SETTLEMENT-CURRENCY')).toBe(meansCode!=='30');
  expect(result.errors.some(e=>e.rule==='ATW-SEPA-SETTLEMENT-CURRENCY')).toBe(false);
  expect(invoice.payment.meansCode).toBe(meansCode);
});
test.each([['basic',142.8],['mixed',140.4],['advance',122.8],['credit',142.8],['usd',142.8]] as const)('ERPNext %s',async(name,due)=>{
  const {sales,settings}=example(name);
  const inv=mapInvoice(sales,settings);
  expect(validateInput(inv).errors).toEqual([]);
  expect(inv.declaredTotals?.payableAmount).toBe(due);
  const xml=generateXRechnungUBL(inv);
  expect((await validate(xml)).errors).toEqual([]);
  if(name==='credit') expect(xml).toContain('<cbc:CreditNoteTypeCode>381');
  if(name==='usd') expect(xml).toContain('currencyID="EUR">20.52');
  if(name==='advance') expect(xml).toContain('<cbc:PrepaidAmount currencyID="EUR">20.00');
});
test.each(['outstanding_amount','grand_total','total_advance','base_grand_total','base_net_total','conversion_rate','base_total_taxes_and_charges'])('reject unexplained change in %s',key=>{
  const {sales,settings}=example('usd');
  sales.data[key]=(sales.data[key]??0)+1;
  expect(()=>mapInvoice(sales,settings)).toThrow();
});

// Selected fields from submitted, fictional ERPNext 15.129.1 REST responses.
// The original invoices after application of a credit must never look prepaid.
import { readFileSync } from 'node:fs';
const {cases}=JSON.parse(readFileSync(new URL('../scripts/erpnext-v15.json',import.meta.url),'utf8'));
test.each(Object.entries({open:140.4,fx:140.4,credit:140.4,prepayment:120.4,partial:21.4,multi:140.4,full:0,fraction:51.15,fxadvance:120.4}))('posted ERPNext sale or return %s',async(name,due)=>{
  const {sales,settings}=cases[name];
  const invoice=mapInvoice(sales,settings);
  expect(invoice.declaredTotals?.payableAmount).toBe(due);
  expect(validateInput(invoice).errors).toEqual([]);
  const xml=generateXRechnungUBL(invoice);
  expect((await validate(xml)).errors).toEqual([]);
  if (name==='fxadvance') {
    expect(invoice.paidAmount).toBe(20);
    expect(invoice.taxAmountInAccountingCurrency).toBe(18.36);
    expect(()=>mapInvoice(sales,{...settings,convertBaseAdvances:false})).toThrow(/convertBaseAdvances/);
    const changed=structuredClone(sales);
    changed.data.advances[0].exchange_gain_loss=0.01;
    expect(()=>mapInvoice(changed,settings)).toThrow();
  }
});
test.each(['mixed','partial_original'])('credited original %s',name=>{
  const {sales,settings}=cases[name];
  expect(()=>mapInvoice(sales,settings)).toThrow(/outstanding balance/);
});
test('negative invoice VAT needs a negative converted total',()=>{
 const r=validateInput({...clean,lines:[{...clean.lines[0]!,quantity:-1}],vatAccountingCurrency:'USD',taxAmountInAccountingCurrency:15});
 expect(r.errors.find(e=>e.rule==='ATW-CONVERTED-VAT-SIGN')?.example).toContain('-15.00');
});
