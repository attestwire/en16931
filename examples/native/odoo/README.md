# Check an Odoo sale or credit note before you export XML

Compare a posted Odoo 18 customer invoice with its lines, VAT and balance before you send it. The adapter reads the records you supply. It never connects to Odoo, changes your accounts or sends an invoice to a buyer.

## Try the example

Use Node.js 22.15 or later in your project folder.

```sh
npm install @attestwire/en16931
node node_modules/@attestwire/en16931/examples/native/odoo/check.mjs
```

Look for **140.40 EUR** due. The fictional sale includes €100 at 19% VAT and €20 at 7%. This check runs locally and uses no documents.

## Read a posted invoice

Use a server-side Odoo account with read access to the required records. Keep credentials outside the export. The [sample data](./fixture.json) shows the exact field names and settings.

Build `sales` from Odoo's ORM `read()` results. Preserve each related record as the pair of ID and display name that Odoo returns. Use the invoice's own company context. Take all reads from one consistent snapshot.

| Property | Odoo source | What to include |
|---|---|---|
| `move` | `account.move` | A single posted `out_invoice` or `out_refund` record. Request the fields in the sample, including signed totals, invoice currency rate and residual balance. |
| `lines` | `account.move.line` | All rows named by `invoice_line_ids`. Use the invoice lines only. |
| `taxes` | `account.tax` | Each sales tax named in the lines' `tax_ids`, once. |
| `original` | `account.move` | For a credit note, read the original invoice named by `reversed_entry_id`. Include `id`, `name`, `state`, `move_type`, `partner_id`, `company_id` and `currency_id`. |

Copy `settings` from the sample into a private file. Replace both record IDs, buyer reference, legal names, seller VAT ID, addresses, contact details and payment account. Confirm each party against Odoo. Set `companyCurrency` to the currency used for your books. In `taxRates`, map each approved Odoo sales tax ID to its percentage. In `units`, map each Odoo unit ID to `HUR` for hours or `C62` for individual units. These IDs vary between databases.

```js
import { mapInvoice } from '@attestwire/en16931/odoo';
import { validateInput } from '@attestwire/en16931';

const invoice = mapInvoice(sales, settings);
const result = validateInput(invoice);
if (!result.valid) throw new Error(result.errors[0].fix);
```

Review the mapped values and `result.warnings`. If the figures disagree, check the original entries in Odoo. The adapter stops before export.

## Check the payment and currency

- **Allocated advance.** Verify the advance and its allocation in Odoo. Only then set `settings.confirmedPayment` to an object such as `{ moveId: 10, amount: 20, currency: 'EUR' }`. Use the invoice ID and the amount allocated in invoice currency. Enter 20 for €20. The amount must match the difference between the total and the outstanding balance. The adapter cannot tell a deposit from a later payment, credit or write-off by the balance alone. Exclude those cases.
- **Credit note.** Use the linked refund. A settled credit can show zero outstanding. The XML states the original credit amount as positive and references the invoice it corrects. Reversed sales and partially settled credits are excluded.
- **Foreign currency.** Use EUR, USD or GBP. Odoo stores invoice units per company unit. For example, US$20.40 VAT at 1.25 dollars per euro equals €16.32. Confirm the posted company VAT is the amount required for VAT reporting. Use payment code `30` for a standard bank transfer. This adapter also accepts `58` for SEPA credit transfers on euro invoices.

This adapter accepts positive quantities with up to six decimal places, two-decimal prices and exact line amounts in cents. Each item needs one positive whole-number VAT rate on the net price. Invoices with discounts, stacked taxes, prices including VAT, section or note rows, or incompatible rounding require separate handling.

## Optional hosted XML export

[Get a free API key](https://attestwire.com/pricing?via=odoo&utm_content=odoo#keyform) and save it as `ATTESTWIRE_API_KEY` on your server. The call below sends the mapped invoice and integration name to Attestwire. A successful export uses one document. An HTTP 422 rejection uses none.

When testing with your own API key, add `guidedSample: true` to the hosted options. This excludes the request from activation reporting. The usual document charge still applies.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';
const { xml, warnings } = await generateXmlWithDetails(invoice, { integration: 'odoo' });
```

Review the XML and warnings before delivery.
