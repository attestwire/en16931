// Native PDFDocument objects stay caller-owned. Saving to bytes can flush
// pending edits, so use the exact original bytes for signed documents.
import { validate } from '../dist/index.js';
import { preserveLayout, validate as managed } from '../hosted/index.js';

async function snapshot(pdf) {
  if (typeof pdf?.save !== 'function' || typeof pdf.getPageCount !== 'function')
    throw new TypeError('Pass a pdf-lib PDFDocument.');
  if (pdf.isEncrypted || !pdf.getPageCount())
    throw new TypeError('Use an unencrypted PDFDocument with at least one page.');
  const bytes = await pdf.save({ addDefaultPage: false });
  if (!(bytes instanceof Uint8Array) || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
    throw new TypeError('PDFDocument.save did not return PDF bytes.');
  return bytes;
}

export async function validatePdf(pdf) {
  return validate(await snapshot(pdf));
}

export async function validatePdfHosted(pdf, options = {}) {
  return managed(await snapshot(pdf), { ...options, integration: 'pdf-lib' });
}

// Validate the XML before any metered conversion. Never guess business
// values from visible text or infer recipient agreement from the verdict.
export function checkLayoutXml(xml) {
  const result = validate(xml);
  if (result.container !== null || result.syntax !== 'cii' || !result.valid ||
      result.customizationId?.trim() !== 'urn:cen.eu:en16931:2017') {
    const err = new TypeError('Layout conversion needs valid Factur-X EN 16931 CII XML. Check the validation findings.');
    err.validation = result;
    throw err;
  }
}

export async function preservePdfLayout(pdf, xml, options) {
  checkLayoutXml(xml);
  return preserveLayout(await snapshot(pdf), xml, { ...options, integration: 'pdf-lib' });
}
