import { mapInvoice } from '@attestwire/en16931/erpnext';
import { validateInput, generateXRechnungUBL, validate } from '@attestwire/en16931';
import { example } from './cases.mjs';

try {
  const { sales, settings } = example(process.argv[2] ?? 'mixed');
  const invoice = mapInvoice(sales, settings);
  const input = validateInput(invoice);
  if (!input.valid) throw Error(input.errors[0].fix);
  const result = await validate(generateXRechnungUBL(invoice));
  if (!result.valid) throw Error(result.errors[0].fix);
  console.log('XML passed the local check. Nothing was sent.');
  console.log(invoice.invoiceTypeCode === '381' ? 'Credit' : 'Amount due',
    invoice.declaredTotals.payableAmount.toFixed(2), invoice.currency);
  for (const warning of input.warnings) console.warn(warning.message);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
