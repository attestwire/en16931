import { accountingAdapter } from './accounting.js';
export const mapInvoice = accountingAdapter('invoiceshelf', mapSale);
// InvoiceShelf 2.4.9 admin InvoiceResource. Monetary values are integer cents.
function check(ok, message) {
  if (!ok) throw new Error(message);
}
const text = x => typeof x === 'string' && x.trim().length > 0;
const id = x => Number.isSafeInteger(x) && x > 0;
const empty = x => x == null || x === 0;
const units = new Map([['hour','HUR'],['hours','HUR'],['hr','HUR'],['hrs','HUR'],['pcs','C62'],['each','C62'],['piece','C62'],['kg','KGM']]);
function cents(n) {
  check(Number.isSafeInteger(n) && n >= 0 && n < 1e11, 'Check the invoice amounts in InvoiceShelf. Use whole, nonnegative cents below 100 billion.');
  return n;
}
function fields(source, required, optional = []) {
  const out = {};
  for (const key of [...required, ...optional]) {
    const value = source?.[key];
    if (value == null && !required.includes(key)) continue;
    check(text(value), 'Enter '+key+' in the invoice settings.');
    out[key] = value;
  }
  return out;
}
function party(settings) {
  return {
    address:fields(settings?.address,['city','postalCode','countryCode'],['line1','line2','line3','countrySubdivision']),
    electronicAddress:fields(settings?.electronicAddress,['schemeId','value'])
  };
}
function day(value) {
  const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})(?: 00:00:00)?$/.exec(value);
  check(match && Number.isFinite(Date.parse(match[1])) && new Date(match[1]).toISOString().slice(0,10) === match[1],
    'Check the issue and due dates in InvoiceShelf. Use calendar dates in YYYY-MM-DD format.');
  return match[1];
}
function exactRatio(value, precision, message) {
  const m = typeof value === 'number' && value > 0 && value < 1e9 && /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  check(m && (m[2] || '').length <= precision, message);
  return [BigInt(m[1]+(m[2]||'')),10n**BigInt((m[2]||'').length)];
}
function toBase(amount, num, den) {
  return Number((BigInt(amount)*num*2n+den)/(den*2n));
}
function taxRow(rows, source, config, item) {
  const message = 'Check the VAT settings. Use one approved percentage tax per item or one for the whole invoice.';
  check(Array.isArray(rows) && rows.length === 1, message);
  const t = rows[0];
  check(t && t.company_id === config.companyId && t.currency_id === source.currency_id &&
    (item ? t.invoice_item_id === item.id : t.invoice_id === source.id) &&
    t.calculation_type === 'percentage' && (t.compound_tax === 0 || t.compound_tax === false) &&
    id(t.tax_type_id) && Object.hasOwn(config.taxRates ?? {}, t.tax_type_id) &&
    config.taxRates[t.tax_type_id] === t.percent && Number.isInteger(t.percent) && t.percent > 0 && t.percent <= 100,
    message);
  return t;
}
const vat = (net, rate) => Math.floor((net*rate+50)/100);

function mapSale(sales, settings) {
  const s = sales?.data;
  check(s && id(s.id) && text(s.invoice_number) && ['SENT','VIEWED','COMPLETED'].includes(s.status),
    'Choose a sent, viewed or completed InvoiceShelf sales invoice. Drafts and credit notes are outside this adapter.');
  check(id(settings?.companyId) && settings.companyId === s.company?.id && id(settings.customerId) &&
    settings.customerId === s.customer_id && s.customer?.id === s.customer_id &&
    text(s.company.name) && text(s.company.vat_id) && text(s.customer.name) && text(settings.buyerReference),
    'Confirm the company and customer IDs, names, seller VAT ID and buyer reference before exporting.');
  const issueDate = day(s.invoice_date), dueDate = day(s.due_date);
  check(dueDate >= issueDate, 'Check the due date. It must be on or after the invoice date.');
  const currency = s.currency?.code;
  const base = settings.companyCurrency;
  const supported = ['EUR','USD','GBP'];
  check(supported.includes(currency) && supported.includes(base) && id(s.currency_id) &&
    s.currency.id === s.currency_id && s.currency.precision === 2 && (base !== currency || s.exchange_rate === 1),
    'Check the invoice and company currencies. Use EUR, USD or GBP with two decimal places.');
  const [num,den] = exactRatio(s.exchange_rate,6,'Check the recorded exchange rate. Use a positive rate with up to six decimal places.');
  check((s.tax_included === 0 || s.tax_included === false) && empty(s.discount) && empty(s.discount_val) &&
    ['YES','NO'].includes(s.tax_per_item) && Array.isArray(s.items) && s.items.length,
    'Use net prices without discounts. Include the items and VAT rows from the InvoiceShelf admin invoice.');
  const perItem = s.tax_per_item === 'YES';
  const absent = rows => rows == null || (Array.isArray(rows) && !rows.length);
  check(!perItem || absent(s.taxes),'The invoice contains both item and invoice taxes. Check which VAT rows apply.');
  const header = perItem ? null : taxRow(s.taxes,s,settings);
  let net = 0, postedVat = header ? cents(header.amount) : 0;
  const groups = new Map(), seen = new Set();
  const lines = s.items.map((row,index)=>{
    const message = 'Check line '+(index+1)+'. Use an undiscounted item with a supported unit and a matching net total.';
    const unitCode = text(row?.unit_name) && units.get(row.unit_name.trim().toLowerCase());
    check(unitCode && text(row.name) && id(row.id) && !seen.has(row.id) && row.company_id === settings.companyId &&
      row.invoice_id === s.id && empty(row.discount) && empty(row.discount_val),message);
    seen.add(row.id);
    const [q,scale] = exactRatio(row.quantity,6,message);
    const amount = cents(row.total);
    check(BigInt(cents(row.price))*q === BigInt(amount)*scale,message);
    const t = header ?? taxRow(row.taxes,s,settings,row);
    if (perItem) {
      check(cents(t.amount) === vat(amount,t.percent) && t.amount === row.tax,
        'The VAT amount on line '+(index+1)+' differs from its rate. Check the tax row in InvoiceShelf.');
      postedVat += t.amount;
    } else check(absent(row.taxes) && empty(row.tax),'This invoice includes item taxes. Check whether item or invoice VAT applies before export.');
    groups.set(t.percent,(groups.get(t.percent) ?? 0)+amount);
    net += amount;
    return {id:String(index+1),description:row.name,quantity:row.quantity,unitCode,unitPrice:row.price/100,vatCategory:'S',vatRate:t.percent};
  });
  const tax = [...groups].reduce((sum,[rate,amount])=>sum+vat(amount,rate),0);
  check(net === cents(s.sub_total) && tax === postedVat && tax === cents(s.tax) && net+tax === cents(s.total),
    'The lines, VAT by rate and invoice totals disagree. Check VAT rounding and the posted totals before export.');
  const paid = s.total-cents(s.due_amount);
  check(paid >= 0 && paid === cents(settings.advanceMinor ?? 0) && (!paid || settings.advanceInvoiceId === s.id) &&
    s.paid_status === (!paid ? 'UNPAID' : s.due_amount ? 'PARTIALLY_PAID' : 'PAID'),
    'The balance changed. Confirm advanceMinor in invoice cents and advanceInvoiceId before export. A later payment cannot be treated as an advance.');
  for (const key of ['sub_total','tax','total','due_amount']) {
    check(cents(s['base_'+key]) === toBase(s[key],num,den),
      'The company currency totals differ from the posted exchange rate. Check the invoice and its payments.');
  }
  check(['30','58'].includes(settings.payment?.meansCode) && (currency === 'EUR' || settings.payment.meansCode === '30') &&
    !settings.payment.card && !settings.payment.directDebit,
    'Check the receiving account and use transfer code 30. For a euro SEPA transfer you can also use 58.');
  return {
    profile:'xrechnung-ubl',invoiceNumber:s.invoice_number,issueDate,dueDate,currency,buyerReference:settings.buyerReference,
    seller:{...party(settings.seller),name:s.company.name,vatId:s.company.vat_id,contact:fields(settings.seller?.contact,['name','email','phone'])},
    buyer:{...party(settings.buyer),name:s.customer.name},
    payment:fields(settings.payment,['meansCode','iban'],['accountName','bic','meansName','remittanceInformation']),
    lines,
    ...(paid ? {paidAmount:paid/100} : {}),
    ...(base !== currency ? {vatAccountingCurrency:base,taxAmountInAccountingCurrency:s.base_tax/100} : {}),
    declaredTotals:{taxExclusiveAmount:net/100,taxAmount:tax/100,taxInclusiveAmount:s.total/100,payableAmount:s.due_amount/100}
  };
}
