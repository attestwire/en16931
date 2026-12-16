# Export a Dolibarr invoice or linked credit note

Check mixed VAT, deposits and converted totals before you send XRechnung XML. The adapter reads one Dolibarr 24 invoice with its lines. The check runs locally and uses no Attestwire documents.

## Try the sample

Use Node.js 22.15 or later. Run these commands from your project folder.

```sh
npm install @attestwire/en16931
node node_modules/@attestwire/en16931/examples/native/dolibarr/check.mjs
```

Look for **Amount due 140.40 EUR**. This fictional sale includes €100 at 19% VAT and €20 at 7%. The check uses no documents.

## Use your own invoice

Read `GET /api/index.php/invoices/{id}` from your server using a Dolibarr account with read access to the invoice and customer. Keep the API key on your server. Pass the full JSON object with lines as `sales`. Copy the `settings` object in `fixture.json` to private configuration and replace the sample values.

- Match `entity` to the company ID and `socid` to the customer ID. Confirm the buyer reference, legal names, addresses, electronic addresses, seller VAT ID, contact and bank details.
- Set `timeZone` to the API server time zone, such as `Europe/Berlin`. Dolibarr sends dates as Unix seconds. The wrong time zone can shift midnight to the previous day.
- Set `units` by invoice line ID. For example, `{"6":"HUR","7":"C62"}` identifies line 6 as hours and line 7 as items.
- Set `companyCurrency` to the ledger currency. Confirm the recorded company VAT is the VAT you need to report. Dolibarr returns the balance in company currency even on a foreign invoice. Check the bank account and use `payment.meansCode` of `"30"` for a standard transfer. Use `"58"` only for SEPA transfers in euros.
- For a credit, fetch the original by `fk_facture_source`. Set `originalInvoice.id` and `originalInvoice.ref` to the original ID and printed number. Verify the customer and currency. Dolibarr reports negative prices. The adapter puts positive prices on the credit note and links the original number.

```js
import { mapInvoice } from '@attestwire/en16931/dolibarr';
import { validateInput, generateXRechnungUBL } from '@attestwire/en16931';

const invoice = mapInvoice(sales, settings);
const check = validateInput(invoice);
if (!check.valid) throw new Error(check.errors[0].fix);
const xml = generateXRechnungUBL(invoice);
```

Review `check.warnings`, the printed reference and the amount due before delivery. If the adapter stops, check the posted figures and settings. Keep the original accounting records intact.

## Which invoices work

Use open, validated sales or linked credits with bank transfer terms, EUR, USD or GBP, plain text descriptions, net prices in whole cents, quantities with up to six decimal places and one positive whole VAT percentage per line. Converted amounts must agree with the posted rate to the cent. Same-currency deposits allocated through `totaldeposits` reduce the amount due. A standalone deposit, foreign deposit, later payment, applied credit, discount, progress billing, stamp duty, retention or local tax needs separate handling.

## Optional hosted XML export

[Get a free key for Dolibarr](https://attestwire.com/pricing?via=dolibarr&utm_content=dolibarr#keyform). Save it as `ATTESTWIRE_API_KEY` on your server. Use the following call in place of local XML generation to receive XML and warnings together. It sends the mapped invoice and integration name to Attestwire. A successful export uses one document. An HTTP 422 rejection uses none.

When testing with your own API key, add `guidedSample: true` to the hosted options. This excludes the request from activation reporting. The usual document charge still applies.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';
const { xml, warnings } = await generateXmlWithDetails(invoice, { integration: 'dolibarr' });
```

Review the warnings and XML before delivery.
