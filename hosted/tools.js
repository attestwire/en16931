// Explicit, local commands. Never evaluate pasted source or upload fixtures.
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validate,validateInput} from '../dist/index.js';

const read=(file,max=5242880)=>{
  const st=statSync(file);
  if(!st.isFile()||st.size>max)throw Error('Invalid file');
  return readFileSync(file);
};
const sample=name=>read(new URL('../fixtures/xrechnung-'+name+'.xml',import.meta.url)).toString();
const base=sample('ubl-minimal');
const cases=[
  ['ordinary invoice',base,true],
  ['credit note',sample('ubl-credit-note'),true],
  ['CII',sample('cii-minimal'),true],
  ['impossible date',base.replace('2026-08-09','2026-02-29'),false],
  ['missing buyer reference',base.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,''),false],
  ['missing invoice number',base.replace('2026-000142',''),false],
  ['payable mismatch',base.replace(/(<cbc:PayableAmount[^>]*>)[^<]+/,'$1'+'1.00'),false],
  ['VAT mismatch',base.replace(/(<cbc:TaxAmount[^>]*>)[^<]+/,'$1'+'1.00'),false],
];
const invoice=file=>extname(file).toLowerCase()==='.json'?validateInput(JSON.parse(read(file).toString())):validate(read(file));
const rules=r=>r.errors.map(e=>e.rule).sort();
export async function tools([command,...args],version){
 try{
  if(command==='readiness' && (!args.length || (args.length===2 && args[0]==='--adapter'))){
    // Only load code explicitly selected as a trusted adapter, never the migration source.
    const check=args.length?(await import(pathToFileURL(resolve(args[1])).href)).default:validate;
    const outcomes=[];
    for(const [name,xml,expected] of cases){
      const result=await check(xml);
      const actual=typeof result==='boolean'?result:result?.valid;
      if(typeof actual!=='boolean')throw Error('Invalid adapter');
      outcomes.push({name,expected,actual,passed:actual===expected});
    }
    const passed=outcomes.filter(o=>o.passed).length;
    console.log(JSON.stringify({version,target:args.length?'trusted adapter':'bundled validator',passed,total:outcomes.length,outcomes,
      scope:'Synthetic invoice checks only. No production, PDF or credential checks.',
      next:'Compare with managed validation at https://attestwire.com/pricing?utm_source=sdk#keyform'},null,2));
    return passed===outcomes.length?0:1;
  }
  if(command==='regression' && args.length===3){
    const [bad,fixed,out]=args;
    const before=invoice(bad),after=invoice(fixed);
    if(before.valid||!after.valid||!out.endsWith('.test.mjs'))throw Error();
    const ids=rules(before);
    const match=cases.filter(c=>!c[2]).map(([,xml])=>[xml,rules(validate(xml)).filter(x=>ids.includes(x))]).find(([,shared])=>shared.length);
    if(!match){console.error('No supported synthetic reproduction. No file written.');return 2;}
    const [xml,shared]=match;
    const source=[
      "import test from 'node:test';","import assert from 'node:assert/strict';","import {validate} from '@attestwire/en16931';",
      "test('Reject the original rule violation and accept a valid control',()=>{",
      '  const result=validate('+JSON.stringify(xml)+');',
      '  assert.equal(result.valid,false);',
      '  for(const rule of '+JSON.stringify(shared)+') assert(result.errors.some(e=>e.rule===rule));',
      '  assert.equal(validate('+JSON.stringify(base)+').valid,true);','});',''
    ].join('\n');
    writeFileSync(out,source,{flag:'wx',mode:0o600});
    console.log('Synthetic regression written for '+shared.join(', ')+'. Run node --test and add it to CI. https://github.com/attestwire/validate-einvoice-action');
    return 0;
  }
  if(command==='impact' && args.length>=2){
    const {comparison}=await import('./upgrade.js');
    const report=await comparison(args[0],args.slice(1),version);
    const newlyRejected=report.changed.filter(c=>c.previous.valid&&!c.next.valid).map(c=>c.position);
    const newlyAccepted=report.changed.filter(c=>!c.previous.valid&&c.next.valid).map(c=>c.position);
    console.log(JSON.stringify({...report,newlyRejected,newlyAccepted,next:'Review rule changes by 1-based file position. For automatic rule updates see https://attestwire.com/pricing#upgrade'},null,2));
    return report.changed.length?1:0;
  }
  if(command==='migrate' && args.length===4){
    const [library,source,file,verdict]=args;
    if(!['pdf-lib','e-invoice-eu','other'].includes(library)||!['valid','invalid'].includes(verdict))throw Error();
    const code=read(source,262144).toString();
    const result=invoice(file);
    const asyncStyle=/\bawait\b/.test(code);
    const esm=!/\brequire\s*\(/.test(code);
    const json=extname(file).toLowerCase()==='.json';
    const target=json?'other':library;
    const method=target==='pdf-lib'?'validatePdf':target==='e-invoice-eu'?'generateAndValidate':json?'validateInput':'validate';
    const spec='@attestwire/en16931'+(target==='other'?'':'/'+target);
    const call=target==='pdf-lib'?'await validatePdf(pdfDocument)':target==='e-invoice-eu'?'(await generateAndValidate(service, input, options)).validation':method+'(invoice)';
    const snippet=(esm?"import { "+method+" } from '"+spec+"';":"const { "+method+" } = await import('"+spec+"');")+
      '\nconst result = '+call+';\nif (!result.valid) console.error(result.errors.map(e => e.rule));';
    const adapter=library==='pdf-lib'?'Keep PDFDocument. Pass it and invoice XML to preserveLayout with explicit processor consent.':
      library==='e-invoice-eu'?'Keep the existing XML producer and pass the generated XML to validate.':'Map your existing validity field to result.valid.';
    console.log(JSON.stringify({library,detectedImport:library!=='other'&&code.includes(library),existingAsync:asyncStyle,
      suppliedVerdict:verdict,attestwire:result.valid?'valid':'invalid',rules:rules(result),same:result.valid===(verdict==='valid'),
      adapter,snippet,placement:esm?'ES module':'Inside an async function',managed:'https://api.attestwire.com/docs#production-options'},null,2));
    return result.valid===(verdict==='valid')?0:1;
  }
 }catch{console.error('Check the input files, versions, trusted adapter or output path. Existing files are never overwritten.');return 2;}
 console.error('Use readiness [--adapter trusted.mjs], regression bad.xml fixed.xml new.test.mjs, impact trusted-old-package-dir files..., or migrate pdf-lib|e-invoice-eu|other source.js invoice.xml valid|invalid');
 return 2;
}
