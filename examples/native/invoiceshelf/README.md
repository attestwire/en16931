# Export an InvoiceShelf sale as XRechnung XML

Check the amounts, VAT and balance before you send an invoice. This adapter reads the admin invoice JSON from InvoiceShelf 2.4.9. It runs locally and uses no documents.

## Try the sample

Use Node.js 22.15 or later. Run these commands from your project folder.

```sh
npm install @attestwire/en16931
node node_modules/@attestwire/en16931/examples/native/invoiceshelf/check.mjs
```

Look for **Amount due 140.40 EUR**. This fictional sale includes €100 at 19% VAT and €20 at 7%. The check uses no documents.

## Use your own invoice

On your server, read `GET /api/v1/invoices/{id}` with access to the correct company. Pass the full response as `sales`, including `data`. Copy the `settings` object in `fixture.json` into private configuration. Replace all sample values. Keep login credentials separate.

- Match `companyId` and `customerId` to this invoice. Confirm the buyer reference, addresses, contact, receiving account and seller VAT ID.
- Map each approved `tax_type_id` to a whole VAT percentage in `taxRates`. For example, `{"5":19,"6":7}` assigns 19% to type 5 and 7% to type 6.
- Set `companyCurrency` to the base currency. Check that the posted company VAT is the amount you need to report. For a bank transfer outside EUR, use `payment.meansCode` of `"30"`.
- For an allocated advance only, confirm the invoice ID in `advanceInvoiceId` and the amount in invoice cents in `advanceMinor`. Enter 2000 for €20. InvoiceShelf shows the balance after all payments. A later settlement must stay separate. The adapter stops if the amount or invoice ID differs.

```js
import { mapInvoice } from '@attestwire/en16931/invoiceshelf';
import { validateInput, generateXRechnungUBL } from '@attestwire/en16931';

const invoice = mapInvoice(sales, settings);
const check = validateInput(invoice);
if (!check.valid) throw new Error(check.errors[0].fix);
const xml = generateXRechnungUBL(invoice);
```

Review `check.warnings` and the XML before delivery. The adapter never emails a customer or changes InvoiceShelf.

## Supported sales

Use sent, viewed or completed sales in EUR, USD or GBP with two decimal places. Use one positive VAT rate per item or one rate for the whole invoice. Net prices must give exact cents. Supported units include hours, pieces and kilograms. Drafts, credit notes, discounts, tax-inclusive prices, stacked or fixed taxes, VAT rounding differences and later payments need separate handling. The adapter reads the item name. Check any extra terms in descriptions or notes separately.

## Optional hosted XML export

[Get a free key for InvoiceShelf](https://attestwire.com/pricing?via=invoiceshelf&utm_content=invoiceshelf#keyform). Save it as `ATTESTWIRE_API_KEY` on your server. Use the following call in place of local XML generation to receive XML and warnings together. It sends the mapped invoice and integration name to Attestwire. A successful export uses one document. An HTTP 422 rejection uses none.

When testing with your own API key, add `guidedSample: true` to the hosted options. This excludes the request from activation reporting. The usual document charge still applies.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';
const { xml, warnings } = await generateXmlWithDetails(invoice, { integration: 'invoiceshelf' });
```

Review the warnings and XML before delivery.
