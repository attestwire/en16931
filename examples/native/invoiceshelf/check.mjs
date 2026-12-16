import { readFileSync } from 'node:fs';
import { mapInvoice } from '@attestwire/en16931/invoiceshelf';
import { validateInput, generateXRechnungUBL, validate } from '@attestwire/en16931';

try {
  const { sales, settings } = JSON.parse(readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
  const invoice = mapInvoice(sales, settings);
  const input = validateInput(invoice);
  if (!input.valid) throw Error(input.errors[0].fix);
  const result = await validate(generateXRechnungUBL(invoice));
  if (!result.valid) throw Error(result.errors[0].fix);
  console.log('XML passed the local check. Nothing was sent.');
  console.log('Amount due', invoice.declaredTotals.payableAmount.toFixed(2), invoice.currency);
  for (const warning of input.warnings) console.warn(warning.message);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
