# Invoice JSON Export for Odoo 18.0

Download one posted customer invoice or credit note with its lines and taxes. This lets your developer check totals without matching rows across multiple spreadsheets.

## Install and try it

1. On an Odoo 18.0 server with Invoicing and support for custom Python modules, copy `attestwire_invoice_json` into an add-ons path. Restart Odoo.
2. Enable developer mode. In Apps, update the apps list and clear the Apps filter. Search for **Invoice JSON Export** and install it.
3. Select the invoice company. Open a posted customer invoice or credit note. In the Actions menu, select **Download invoice JSON**.

Use an internal account with export permission and read access to the document, lines, taxes and any linked original invoice. Store the file securely. It includes customer and financial data.

## Use the file

The JSON object has a `move` header, `lines` and `taxes` arrays, and an `original` reference when a credit note links to its original invoice. It preserves Odoo record IDs and display names. The file alone is insufficient for a complete electronic invoice. You still need details such as seller and buyer addresses.

For a local Node.js workflow, see the [Attestwire guide to checking Odoo invoices and generating XML](https://attestwire.com/integrations/odoo?via=odoo_github).

The add-on sends the file from your Odoo server to your browser. It collects no telemetry and requires no API key or subscription. It does not validate or transmit invoices.

MIT licensed. See [LICENSE](LICENSE).
