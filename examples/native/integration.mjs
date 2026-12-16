import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InvoiceService } from '@e-invoice-eu/core';
import { PDFDocument } from 'pdf-lib';
import { generateAndValidate, generateAndValidateHosted, preserveInvoiceLayout } from '@attestwire/en16931/e-invoice-eu';
import { validatePdf, validatePdfHosted, preservePdfLayout } from '@attestwire/en16931/pdf-lib';
import { validate } from '@attestwire/en16931';
import { example } from './invoice.mjs';

test('real InvoiceService and PDFDocument, independent offline checks and tagged managed calls', async t => {
  const service = new InvoiceService(console);
  const pdf = await PDFDocument.create();
  const network = t.mock.method(globalThis,'fetch',async()=>assert.fail('unexpected network call'));
  await assert.rejects(validatePdf(pdf), /at least one page/);
  pdf.addPage().drawText('Training invoice');
  const options = { format:'CII',lang:'en' };
  const {document:xml,validation} = await generateAndValidate(service,example);
  assert.equal(validation.valid,true);
  const {document} = await generateAndValidate(service,example,{
    format:'Factur-X-EN16931',lang:'en',pdf:{buffer:await pdf.save(),filename:'test.pdf',mimetype:'application/pdf'},
  });
  const hybrid = await PDFDocument.load(document);
  assert.equal((await validatePdf(hybrid)).valid,true);
  const hosted = {apiKey:'fixture', processor:'hostup-no-dpa', prepaid:true};
  await assert.rejects(preservePdfLayout(pdf,'<invalid/>',hosted),/valid Factur-X/);
  await assert.rejects(preserveInvoiceLayout(service,example,pdf,{apiKey:'fixture'}),/consent/);
  assert.equal(network.mock.callCount(),0);
  const labels = [];
  network.mock.mockImplementation(async(url,init)=>{
    assert.equal(init.headers['attestwire-credits'],'use');
    labels.push(init.headers['x-attestwire-integration']);
    if (url.endsWith('/validate')) {
      const result = validate(init.body);
      assert.equal(result.valid,true);
      return Response.json({...result,provenance:{ruleset:'test'}});
    }
    assert.equal(url,'https://api.attestwire.com/v1/layout');
    assert.equal(init.headers['attestwire-processor'],'hostup-no-dpa');
    assert.equal((await init.body.get('xml').text()),xml);
    assert.equal((await PDFDocument.load(await init.body.get('pdf').arrayBuffer())).getPageCount(),1);
    return new Response(document,{headers:{'attestwire-layout':'original'}});
  });
  assert.ok((await generateAndValidateHosted(service,example,options,hosted)).validation.valid);
  assert.ok((await validatePdfHosted(hybrid,hosted)).valid);
  assert.equal((await preserveInvoiceLayout(service,example,pdf,hosted)).layout,'original');
  assert.equal((await preservePdfLayout(pdf,xml,hosted)).layout,'original');
  assert.deepEqual(labels,['e-invoice-eu','pdf-lib','e-invoice-eu','pdf-lib']);
});
