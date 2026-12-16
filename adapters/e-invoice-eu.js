import { validate } from '../dist/index.js';
import { validate as managed, preserveLayout } from '../hosted/index.js';
import { checkLayoutXml } from './pdf-lib.js';

async function generate(service, input, options) {
  if (typeof service?.generate !== 'function')
    throw new TypeError('Pass an E-Invoice-EU InvoiceService.');
  const document = await service.generate(input, options);
  if (!(typeof document === 'string' || document instanceof Uint8Array) || !document.length)
    throw new TypeError('InvoiceService.generate did not return XML text or document bytes.');
  return document;
}

// Pass through every supported native generator option, including PDF
// attachments. Returned bytes are exactly what the generator produced.
export async function generateAndValidate(service, input, options = { format: 'CII', lang: 'en' }) {
  const document = await generate(service, input, options);
  return { document, validation: validate(document) };
}

export async function generateAndValidateHosted(service, input, options, hosted = {}) {
  const document = await generate(service, input, options);
  return { document, validation: await managed(document, { ...hosted, integration: 'e-invoice-eu' }) };
}

export async function preserveInvoiceLayout(service, input, pdf, options) {
  const xml = await generate(service, input, { format: 'CII', lang: 'en' });
  checkLayoutXml(xml);
  return preserveLayout(pdf, xml, { ...options, integration: 'e-invoice-eu' });
}
