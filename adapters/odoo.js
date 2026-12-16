import { accountingAdapter } from './accounting.js';
export const mapInvoice = accountingAdapter('odoo', mapSale);
// Odoo 18 ORM read() records. Mapping is local and never changes the source.
function check(ok, message) {
  if (!ok) throw new Error(message);
}
const id = value => Number.isSafeInteger(value) && value > 0;
const text = value => typeof value === 'string' && value.trim().length > 0;
const ref = pair => Array.isArray(pair) && id(pair[0]) ? pair[0] : undefined;
const currency = pair => ref(pair) && ['EUR','USD','GBP'].includes(pair[1]) ? pair[1] : undefined;
function cents(value, sign = 1) {
  check(Number.isFinite(value) && value * sign >= 0 && Math.abs(value) < 1e9 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-5,
    'Check the amount and its sign in Odoo. Use prices and amounts with up to two decimal places.');
  return Math.abs(Math.round(value * 100));
}
function fields(source, required, optional = []) {
  const result = {};
  for (const key of [...required,...optional]) {
    if (source?.[key] == null && !required.includes(key)) continue;
    check(text(source?.[key]), 'Enter ' + key + ' in your Odoo export settings.');
    result[key] = source[key];
  }
  return result;
}
function party(source) {
  return {
    ...fields(source,['name']),
    address: fields(source.address,['city','postalCode','countryCode'],['line1','line2','line3','countrySubdivision']),
    electronicAddress: fields(source.electronicAddress,['schemeId','value'])
  };
}

function mapLines({move, lines, taxes}, settings) {
  const ids = move.invoice_line_ids;
  check(Array.isArray(lines) && lines.length && Array.isArray(ids) && lines.length === ids.length &&
    ids.every(id) && new Set(ids).size === ids.length && Array.isArray(taxes) && taxes.length,
    'Read all invoice lines and their taxes from the same Odoo invoice.');
  const byId = new Map(lines.map(line => [line?.id,line]));
  const rates = new Map();
  for (const tax of taxes) {
    const rate = tax?.amount;
    check(id(tax?.id) && !rates.has(tax.id) && ref(tax.company_id) === settings.companyId &&
      tax.type_tax_use === 'sale' && tax.amount_type === 'percent' && tax.price_include === false &&
      tax.include_base_amount === false && Number.isInteger(rate) && rate > 0 && rate <= 100 &&
      settings.taxRates?.[tax.id] === rate,
      'Confirm each Odoo sales tax ID and VAT rate in taxRates. Use percentage VAT on net prices.');
    rates.set(tax.id,rate);
  }
  let net = 0;
  let taxSum = 0;
  const groups = new Map();
  const output = ids.map((key,index) => {
    const row = byId.get(key);
    const label = 'Line ' + (index+1) + '. ';
    check(ref(row?.move_id) === move.id && row.display_type === 'product' && text(row.name) &&
      row.discount === 0 && Array.isArray(row.tax_ids) && row.tax_ids.length === 1 && rates.has(row.tax_ids[0]),
      label + 'Use an invoice item with one VAT rate and no discount. Check its invoice and tax IDs.');
    const unitCode = settings.units?.[ref(row.product_uom_id)];
    check(id(ref(row.product_uom_id)) && ['C62','HUR'].includes(unitCode),
      label + 'Map the Odoo unit ID to C62 for units or HUR for hours in settings.');
    const qty = row.quantity;
    const amount = cents(row.price_subtotal);
    const unit = cents(row.price_unit);
    check(Number.isFinite(qty) && qty > 0 && qty < 1e9 && Number(qty.toFixed(6)) === qty &&
      BigInt(Math.round(qty * 1e6)) * BigInt(unit) === BigInt(amount) * 1000000n,
      label + 'Check the quantity and unit price. Use up to six quantity decimals and an exact net amount in cents.');
    const vatRate = rates.get(row.tax_ids[0]);
    const vat = Math.floor((amount * vatRate + 50) / 100);
    check(amount + vat === cents(row.price_total),label + 'Check VAT and rounding against the line total.');
    net += amount;
    taxSum += vat;
    groups.set(vatRate,(groups.get(vatRate) || 0) + amount);
    return {id:String(key),description:row.name,unitCode,quantity:qty,unitPrice:row.price_unit,vatCategory:'S',vatRate};
  });
  const groupedTax = [...groups].reduce((sum,[rate,amount])=>sum + Math.floor((amount * rate + 50) / 100),0);
  check(net === cents(move.amount_untaxed) && taxSum === groupedTax && taxSum === cents(move.amount_tax) &&
    net + taxSum === cents(move.amount_total),
    'The lines, VAT or total differ from the posted invoice. Check VAT rounding by rate before export.');
  return output;
}

function convertedVat(move, sign, foreign) {
  // Odoo stores invoice currency per company currency. Never multiply by this rate.
  const rate = move.invoice_currency_rate;
  check(Number.isFinite(rate) && rate > 0 && rate < 1e6 && (foreign || rate === 1),
    'Check invoice_currency_rate on the posted Odoo invoice.');
  const values = ['amount_untaxed','amount_tax','amount_total'].map(key=>{
    const value = cents(move[key+'_signed'],sign);
    check(Math.abs(value - cents(move[key])/rate) < 0.50001,
      'Check the company totals and Odoo exchange rate. Each converted amount must agree to the nearest cent.');
    return value;
  });
  check(values[0] + values[1] === values[2], 'Reconcile company VAT and net amounts with the posted total.');
  return values[1]/100;
}

function mapSale(sales, settings) {
  const m = sales?.move;
  check(id(m?.id) && m.state === 'posted' && ['out_invoice','out_refund'].includes(m.move_type) &&
    text(m.name) && m.name !== '/' && text(m.invoice_date),
    'Choose a numbered, posted Odoo customer invoice or linked credit note.');
  check(id(settings?.companyId) && settings.companyId === ref(m.company_id) &&
    id(settings.partnerId) && settings.partnerId === ref(m.partner_id) && text(settings.buyerReference),
    'Check the company ID, customer ID and buyer reference in settings.');
  const code = currency(m.currency_id);
  const base = currency(m.company_currency_id);
  check(code && base && base === settings.companyCurrency,
    'Confirm the company currency in settings. Use EUR, USD or GBP for both currencies.');
  const transfer = settings.payment;
  check((transfer?.meansCode === '30' || (code === 'EUR' && transfer?.meansCode === '58')) &&
    !transfer.card && !transfer.directDebit,
    'Confirm the receiving account in settings. Use transfer code 30 for a bank transfer or 58 for SEPA in euros.');
  const lines = mapLines(sales,settings);
  const credit = m.move_type === 'out_refund';
  const gross = cents(m.amount_total);
  const balance = cents(m.amount_residual);
  const paid = settings.confirmedPayment;
  const original = sales.original;
  if (credit) {
    check(!paid && ['not_paid','paid'].includes(m.payment_state) && balance === (m.payment_state === 'paid' ? 0 : gross) &&
      id(original?.id) && original.id !== m.id && original.id === ref(m.reversed_entry_id) &&
      original.state === 'posted' && original.move_type === 'out_invoice' && text(original.name) &&
      original.name !== m.name && ref(original.partner_id) === settings.partnerId &&
      ref(original.company_id) === settings.companyId && ref(original.currency_id) === ref(m.currency_id) &&
      currency(original.currency_id) === code,
      'Check the original posted invoice for this credit note. Confirm the customer, currency and company. Partly settled credit notes need separate handling.');
  } else {
    check(m.reversed_entry_id === false && text(m.invoice_date_due) && m.invoice_date_due >= m.invoice_date &&
      ['not_paid','partial','paid'].includes(m.payment_state),
      'Use a posted sale with a due date. For a reversed invoice, export the linked credit note.');
    check((!paid && m.payment_state === 'not_paid' && balance === gross) ||
      (paid?.moveId === m.id && paid.currency === code && balance < gross && cents(paid.amount) === gross - balance &&
      m.payment_state === (balance ? 'partial' : 'paid')),
      'Verify the allocated advance in Odoo. Set confirmedPayment with this invoice ID, amount and currency only for an advance. Exclude later payments and credits.');
  }
  const converted = convertedVat(m,credit ? -1 : 1,code !== base);
  return {
    profile:'xrechnung-ubl',invoiceNumber:m.name,issueDate:m.invoice_date,currency:code,
    ...(credit ? {invoiceTypeCode:'381',precedingInvoices:[{invoiceNumber:original.name}]} : {dueDate:m.invoice_date_due}),
    buyerReference:settings.buyerReference,
    seller:{...party(settings.seller),...fields(settings.seller,['vatId']),contact:fields(settings.seller.contact,['name','email','phone'])},
    buyer:party(settings.buyer),
    payment:fields(transfer,['meansCode','iban'],['meansName','accountName','bic','remittanceInformation']),
    lines,
    ...(paid ? {paidAmount:paid.amount} : {}),
    ...(code === base ? {} : {vatAccountingCurrency:base,taxAmountInAccountingCurrency:converted}),
    declaredTotals:{taxExclusiveAmount:m.amount_untaxed,taxAmount:m.amount_tax,taxInclusiveAmount:m.amount_total,
      payableAmount:credit ? m.amount_total : m.amount_residual}
  };
}
