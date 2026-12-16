import { test,expect,vi,afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { mapInvoice as odoo } from '../adapters/odoo.js';
import { mapInvoice as invoiceshelf } from '../adapters/invoiceshelf.js';
import { mapInvoice as dolibarr } from '../adapters/dolibarr.js';
import { validateInput,generateXRechnungUBL,validate } from './index.js';
import { generateXmlWithDetails,validateInput as managed } from '../hosted/index.js';

const adapters={odoo,invoiceshelf,dolibarr};
const fixture=(name:string,file='fixture')=>JSON.parse(readFileSync(new URL('../examples/native/'+name+'/'+file+'.json',import.meta.url),'utf8'));
afterEach(()=>vi.unstubAllGlobals());
for (const name of Object.keys(adapters) as (keyof typeof adapters)[]) {
  test(name+' checks offline and labels the first managed export without adding invoice fields',async()=>{
    const {sales,settings}=fixture(name);
    const before=structuredClone({sales,settings});
    const request=vi.fn(async (_url:string,_init:RequestInit)=>Response.json({
      xml:'<Invoice/>',profile:'xrechnung-ubl',syntax:'ubl',valid:true,errors:[],warnings:[],information:[],provenance:{ruleset:'test'}
    }));
    vi.stubGlobal('fetch',request);
    const inv=adapters[name](sales,settings);
    expect({sales,settings}).toEqual(before);
    expect(validateInput(inv).valid).toBe(true);
    expect((await validate(generateXRechnungUBL(inv))).errors).toEqual([]);
    expect(inv.declaredTotals?.payableAmount).toBe(140.4);
    expect(request).not.toHaveBeenCalled();
    const key={apiKey:'private-fixture'};
    await generateXmlWithDetails(inv,key);
    expect(request).toHaveBeenCalledTimes(1);
    const init=(i:number)=>request.mock.calls[i]![1];
    const header=(i:number,k='integration')=>new Headers(init(i).headers).get('x-attestwire-'+k);
    expect(header(0)).toBe(name);
    expect(init(0).body).toBe(JSON.stringify(inv));
    expect(Object.getOwnPropertySymbols(inv)).toHaveLength(0);
    await managed(inv,key);
    expect(header(1)).toBe(name);
    const copy=structuredClone(inv);
    await generateXmlWithDetails(copy,key);
    expect(header(2)).toBe('node-xml');
    await generateXmlWithDetails(copy,{...key,integration:name,guidedSample:true});
    expect(header(3)).toBe(name);
    expect(header(3,'client')).toBe('guided-sample');
  });
}

test('InvoiceShelf invoice resources reconcile header and item VAT, FX, partial and full advances',async()=>{
 const cases=fixture('invoiceshelf','cases');
 expect(Object.keys(cases)).toHaveLength(8);
 for(const {sales,settings} of Object.values(cases) as any[]){
   const inv=invoiceshelf(sales,settings);
   expect(inv.declaredTotals?.payableAmount).toBe(sales.data.due_amount/100);
   expect(validateInput(inv).errors).toEqual([]);
   expect((await validate(generateXRechnungUBL(inv))).errors).toEqual([]);
 }
});
test('Dolibarr deposit, linked credit and foreign currency use separate amount conventions',async()=>{
 for(const [file,due] of [['advance-fixture',116.6],['credit-fixture',21.4],['fx-fixture',175.5]] as const){
  const {sales,settings}=fixture('dolibarr',file);
  const inv=dolibarr(sales,settings);
  expect(inv.declaredTotals?.payableAmount).toBe(due);
  expect(validateInput(inv).errors).toEqual([]);
  expect((await validate(generateXRechnungUBL(inv))).errors).toEqual([]);
 }
 const {sales,settings}=fixture('dolibarr','deposit-fixture');
 expect(()=>dolibarr(sales,settings)).toThrow();
});
