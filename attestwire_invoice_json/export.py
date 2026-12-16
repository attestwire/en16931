import json

from odoo import _, http, models
from odoo.exceptions import AccessError, MissingError, UserError
from odoo.http import content_disposition, request

MOVE = """name state move_type payment_state invoice_date invoice_date_due
invoice_line_ids partner_id company_id currency_id company_currency_id
invoice_currency_rate amount_untaxed amount_tax amount_total amount_residual
amount_total_signed amount_untaxed_signed amount_tax_signed reversed_entry_id""".split()
LINE = """move_id name display_type product_uom_id quantity price_unit
discount tax_ids price_subtotal price_total""".split()
TAX = "company_id type_tax_use amount amount_type price_include include_base_amount".split()
ORIGINAL = "name state move_type partner_id company_id currency_id".split()


class AccountMove(models.Model):
    _inherit = "account.move"

    def _check_invoice_json(self):
        self.ensure_one()
        if not (self.env.user.has_group("base.group_user")
                and self.env.user.has_group("base.group_allow_export")):
            raise AccessError(_("Ask your administrator for permission to export invoices."))
        self.check_access("read")
        if self.company_id not in self.env.companies:
            raise AccessError(_("Select the invoice company before exporting."))
        if self.state != "posted" or self.move_type not in ("out_invoice", "out_refund"):
            raise UserError(_("Open a posted customer invoice or credit note to download JSON."))

    def action_download_invoice_json(self):
        self._check_invoice_json()
        return {
            "type": "ir.actions.act_url",
            "url": f"/attestwire/invoice/{self.id}/json",
            "target": "download",
        }

    def _invoice_json(self):
        self._check_invoice_json()
        invoice = self.with_company(self.company_id)
        lines = invoice.invoice_line_ids
        result = {
            "move": invoice.read(MOVE)[0],
            "lines": lines.read(LINE),
            "taxes": lines.tax_ids.read(TAX),
        }
        if invoice.move_type == "out_refund" and invoice.reversed_entry_id:
            original = invoice.reversed_entry_id
            original._check_invoice_json()
            if original.company_id != invoice.company_id:
                raise AccessError(_("Check the company on the original invoice."))
            result["original"] = original.read(ORIGINAL)[0]
        return result


class InvoiceDownload(http.Controller):
    @http.route("/attestwire/invoice/<int:move_id>/json", type="http", auth="user", methods=["GET"])
    def download(self, move_id):
        try:
            data = request.env["account.move"].browse(move_id)._invoice_json()
        except (AccessError, MissingError, UserError):
            return request.not_found()
        return request.make_response(json.dumps(data, default=str, ensure_ascii=False), headers=[
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Disposition", content_disposition(f"invoice-{move_id}.json")),
            ("Cache-Control", "private, no-store"),
            ("X-Content-Type-Options", "nosniff"),
        ])
