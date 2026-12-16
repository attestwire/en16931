// npm install @attestwire/en16931 @e-invoice-eu/core pdf-lib
// node run.mjs                    (fully local)
// node run.mjs --managed          (one managed call per integration)
import assert from 'node:assert/strict';
import { InvoiceService } from '@e-invoice-eu/core';
import { PDFDocument } from 'pdf-lib';
import { generateAndValidate, generateAndValidateHosted } from '@attestwire/en16931/e-invoice-eu';
import { validatePdf, validatePdfHosted } from '@attestwire/en16931/pdf-lib';
import { example } from './invoice.mjs';

const service = new InvoiceService(console);
const pdf = await PDFDocument.create();
const page = pdf.addPage([595,842]);
page.drawText([
  'TRAINING-12     2026-12-01', 'Demo Studio GmbH | Musterweg 1, 10115 Berlin DE',
  'VAT ID DE123456789', 'Sample Client GmbH | Musterweg 2, 10115 Berlin DE',
  'Design | 1 hour x EUR 100.00', 'VAT 19% | EUR 19.00', 'Total EUR 119.00 | Due 2026-12-31',
].join('\n'), { x: 36, y: 790, size: 14, lineHeight: 26 });
const nativeOptions = {
  format: 'Factur-X-EN16931', lang: 'en',
  pdf: { buffer: await pdf.save(), filename: 'training.pdf', mimetype: 'application/pdf' },
};
const managed = process.argv.includes('--managed');
const run = managed ? generateAndValidateHosted : generateAndValidate;
const { document, validation } = await run(service, example, nativeOptions);
assert.equal(validation.valid, true, 'E-Invoice-EU output failed strict validation');
const loaded = await PDFDocument.load(document, { updateMetadata: false });
const result = await (managed ? validatePdfHosted : validatePdf)(loaded);
assert.equal(result.valid, true, 'pdf-lib output failed strict validation');
console.log(managed ? 'Managed checks passed.' : 'Local checks passed.', result.syntax, result.profile);
