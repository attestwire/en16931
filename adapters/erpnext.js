// Local ERPNext v15 Sales Invoice mapping. No network or filesystem access.
function ensure(ok, message) { if (!ok) throw Error(message); }
const units = new Map([['Hour','HUR'],['Nos','C62']]);
const currencies = new Set(['EUR','GBP','USD']);
const text = value => typeof value === 'string' && value.trim().length > 0;
function flags(source, names) {
  for (const name of names) {
    const value = source[name];
    ensure(value == null || value === 0 || value === 1 || typeof value === 'boolean',
      'Check the ERPNext flag ' + name + '. Use 0 or 1.');
  }
}
function strings(source, required, optional = []) {
  const result = {};
  for (const key of [...required, ...optional]) {
    const value = source?.[key];
    if (value == null && !required.includes(key)) continue;
    ensure(text(value), 'Check ' + key + ' in settings. Enter a text value.');
    result[key] = value;
  }
  return result;
}
function partyDetails(party) {
  return {
    address:strings(party.address,['city','postalCode','countryCode'],['line1','line2','line3','countrySubdivision']),
    electronicAddress:strings(party.electronicAddress,['schemeId','value'])
  };
}
function cents(value, sign = 1) {
  ensure(Number.isFinite(value) && value * sign >= 0 && Math.abs(value) < 1e9 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-5,
    'Check the signs and decimal places. This adapter accepts amounts with up to two decimal places.');
  return Math.abs(Math.round(value * 100));
}

// Convert the JSON decimal to a ratio before comparing cents. Rounding a
// binary floating-point product can hide mismatches in the posted ledger.
function ratio(value, precision, message) {
  const match = /^(\d+)(?:\.(\d+))?(?:e-(\d+))?$/.exec(String(value));
  ensure(match, message);
  const fraction = match[2] || '';
  const places = fraction.length + Number(match[3] || 0);
  ensure(places <= precision, message);
  return [BigInt(match[1]+fraction), 10n ** BigInt(places)];
}

function effectiveRate(item, taxes, allowed, number) {
  const message = 'Check the VAT rate and tax accounts on line ' + number +
    '. Each line needs one positive VAT rate in the approved account list.';
  ensure(item.item_tax_rate == null || typeof item.item_tax_rate === 'string',message);
  let map;
  try { map = JSON.parse(item.item_tax_rate || '{}'); } catch { throw Error(message); }
  ensure(map && typeof map === 'object' && !Array.isArray(map), message);
  const active = [];
  for (const row of taxes) {
    const account = row.account_head;
    const override = Object.hasOwn(map, account);
    const rate = override ? map[account] : row.rate;
    if (rate === 'N/A' || rate === 0) continue;
    ensure(allowed[account].includes(rate), message);
    active.push({account,rate});
  }
  ensure(active.length === 1 && (!item.item_tax_template || taxes.some(t => Object.hasOwn(map,t.account_head))),message);
  return active[0];
}

// ERPNext can put two rates on one account or distribute them over separate accounts.
// Compare each ledger row independently and again by the VAT groups used in UBL.
function mapLines(s, settings, sign) {
  const allowed = settings.taxAccounts ?? { [settings.taxAccount]: [19] };
  const buckets = new Map();
  const groups = new Map();
  ensure(Array.isArray(s.items) && s.items.length && Array.isArray(s.taxes) && s.taxes.length,
    'Include invoice lines and the VAT rows in the ERPNext response.');
  for (const t of s.taxes) {
    flags(t,['included_in_print_rate','dont_recompute_tax']);
    const account = t.account_head;
    ensure(text(account) && Object.hasOwn(allowed,account) && !buckets.has(account) &&
      Array.isArray(allowed[account]) && allowed[account].every(n => Number.isInteger(n) && n > 0 && n <= 100) &&
      t.charge_type === 'On Net Total' && !t.included_in_print_rate && !t.dont_recompute_tax &&
      (t.rate === 0 || allowed[account].includes(t.rate)),
      'Check the VAT accounts in settings. Use one exclusive On Net Total row per account.');
    buckets.set(account,new Map());
  }
  let net = 0;
  const lines = s.items.map((item,i) => {
    const number = i + 1;
    const amount = cents(item.net_amount,sign);
    const checkLine = 'Check the quantity and net price on line '+number+
      '. Use up to six quantity decimals. Quantity times price must match the net amount exactly, without a discount.';
    ensure(Number.isFinite(item.qty) && item.qty * sign > 0 && Math.abs(item.qty) < 1e9, checkLine);
    const quantity = sign * item.qty;
    const [unitsSold,scale] = ratio(quantity,6,checkLine);
    ensure(text(item.item_name),'Enter a description on line ' + number + ' before exporting.');
    ensure(units.has(item.uom),'Check the unit on line '+ number +'. This adapter accepts Hour or Nos.');
    ensure(!item.discount_amount && !item.discount_percentage &&
      BigInt(cents(item.net_rate)) * unitsSold === BigInt(amount) * scale, checkLine);
    const {rate,account} = effectiveRate(item,s.taxes,allowed,number);
    const bucket = buckets.get(account);
    bucket.set(rate,(bucket.get(rate) || 0) + amount);
    groups.set(rate,(groups.get(rate) || 0) + amount);
    net += amount;
    return {id:String(number),description:item.item_name,quantity,unitPrice:item.net_rate,unitCode:units.get(item.uom),vatCategory:'S',vatRate:rate};
  });
  ensure(net === cents(s.net_total,sign), 'The line amounts differ from the invoice net total. Check ERPNext before exporting.');
  const vat = group => [...group].reduce((sum,[rate,amount]) => sum + Math.floor((amount * rate + 50) / 100),0);
  const tax = vat(groups);
  let recorded = 0;
  for (const t of s.taxes) {
    const amount = cents(t.tax_amount,sign);
    ensure(amount === vat(buckets.get(t.account_head)) &&
      (t.tax_amount_after_discount_amount == null || cents(t.tax_amount_after_discount_amount,sign) === amount),
      'The VAT row differs from the tax on its lines. Check line rates and VAT rounding in ERPNext.');
    recorded += amount;
  }
  const gross = cents(s.grand_total,sign);
  ensure(recorded === tax && tax === cents(s.total_taxes_and_charges,sign) && net + tax === gross,
    'The VAT or invoice total differs from the line totals. Check ERPNext before exporting.');
  return {lines,net,tax,gross};
}

function accounting(s, settings, sign, gross, tax) {
  const base = settings.companyCurrency ?? 'EUR';
  const foreign = s.currency !== base;
  const party = s.party_account_currency ?? (!foreign ? base : null);
  ensure(currencies.has(base) && currencies.has(s.currency) && (party === base || party === s.currency),
    'Check the invoice, company and receivable currencies. This adapter supports EUR, GBP and USD.');
  const rate = s.conversion_rate ?? (!foreign ? 1 : null);
  ensure(Number.isFinite(rate) && rate > 0 && rate < 10000 && (foreign ? settings.companyCurrency : rate === 1),
    'Confirm companyCurrency in settings and the conversion rate on the invoice.');
  const [numerator,denominator] = ratio(rate,9,'Use a posted exchange rate with up to nine decimal places.');
  const converted = (amount, source) => {
    const result = cents(source,sign);
    // ERPNext sites can round a half cent up or to the nearest even cent.
    const delta = 2n * (BigInt(result) * denominator - BigInt(amount) * numerator);
    ensure(delta >= -denominator && delta <= denominator,
      'The company currency amounts differ from the exchange rate. Check the posted VAT and grand total.');
    return result;
  };
  if (s.base_net_total != null) converted(gross - tax, s.base_net_total);
  const baseGross = foreign || s.base_grand_total != null ? converted(gross,s.base_grand_total) : gross;
  const baseTax = foreign || s.base_total_taxes_and_charges != null ? converted(tax,s.base_total_taxes_and_charges) : tax;
  const postedAdvance = cents(s.total_advance ?? 0);
  const allocations = s.advances ?? [];
  ensure(Array.isArray(allocations) && allocations.reduce((sum,row) => sum + cents(row.allocated_amount),0) === postedAdvance &&
    (!postedAdvance || sign === 1), 'Check the advance allocations against the total advance on the sales invoice.');
  let advance = postedAdvance;
  if (postedAdvance && party !== s.currency) {
    ensure(settings.convertBaseAdvances === true,
      'This advance is in the company currency. Confirm the invoice exchange rate before enabling convertBaseAdvances in settings.');
    const message = 'The advance or balance cannot be converted exactly at the posted rate. Review the allocation in ERPNext.';
    for (const row of allocations) {
      ensure(!row.exchange_gain_loss && (BigInt(cents(row.allocated_amount)) * denominator) % numerator === 0n,message);
    }
    const amount = BigInt(postedAdvance) * denominator / numerator;
    ensure(amount <= BigInt(gross) && (BigInt(gross) - amount) * numerator === BigInt(baseGross-postedAdvance) * denominator,message);
    advance = Number(amount);
  }
  ensure(advance <= gross,'Check the advance. It exceeds the invoice total.');
  const appliedReturn = sign === -1 && !s.update_outstanding_for_self;
  const expected = appliedReturn ? 0 : (party === s.currency ? gross : baseGross) - postedAdvance;
  ensure(cents(s.outstanding_amount,sign) === expected,
    'Check the outstanding balance and allocations. This adapter excludes later payments and separate credits.');
  return {
    ...(foreign ? {vatAccountingCurrency:base,taxAmountInAccountingCurrency:baseTax / 100} : {}),
    ...(advance ? {paidAmount:advance / 100} : {}),
    declaredTotals:{taxExclusiveAmount:(gross-tax)/100,taxAmount:tax/100,taxInclusiveAmount:gross/100,payableAmount:(gross-advance)/100}
  };
}

import { accountingAdapter } from './accounting.js';
export const mapInvoice = accountingAdapter('erpnext', mapSale);
function mapSale({data:s}, c) {
  ensure(s && typeof s === 'object' && c && typeof c === 'object','Provide the sales invoice and settings.');
  flags(s,['is_return','is_pos','is_internal_customer','is_debit_note','is_consolidated','update_outstanding_for_self']);
  ensure(s?.doctype === 'Sales Invoice' && s.docstatus === 1 && !s.is_pos && !s.is_internal_customer &&
    !s.is_debit_note && !s.is_consolidated && text(s.name) && text(s.posting_date),
    'Choose a submitted sales invoice or linked return. This adapter excludes POS, internal and consolidated sales.');
  ensure(text(s.company) && text(s.customer) && text(s.customer_name) && text(s.company_tax_id) &&
    c?.company === s.company && c.customer === s.customer && text(c.buyerReference) &&
    c.seller?.electronicAddress && c.buyer?.electronicAddress,
    'Check the company, seller VAT ID, customer, buyer reference and electronic addresses.');
  const sign = s.is_return ? -1 : 1;
  if (sign === -1) {
    ensure(typeof s.return_against === 'string' && s.return_against.trim() && s.return_against !== s.name,
      'Link this return to its original sales invoice in ERPNext before exporting.');
  } else {
    ensure(!s.return_against && text(s.due_date) && s.due_date >= s.posting_date,'Check the due date and return status.');
  }
  ensure(!s.additional_discount_percentage && !s.discount_amount && !s.rounding_adjustment && !s.paid_amount &&
    !s.write_off_amount && !s.loyalty_amount && (!s.rounded_total || s.rounded_total === s.grand_total),
    'Choose an invoice without discounts, write-offs, rounding adjustments or point-of-sale payments.');
  ensure(['30','58'].includes(c.payment?.meansCode) && !c.payment.card && !c.payment.directDebit,
    'Confirm a bank transfer in settings. Use 30 for a standard transfer or 58 for a SEPA transfer in EUR.');
  ensure(s.currency === 'EUR' || c.payment?.meansCode === '30',
    'For a transfer outside EUR, confirm the receiving account and use payment.meansCode 30 in settings.');
  const {lines,tax,gross} = mapLines(s,c,sign);
  return {
    profile:'xrechnung-ubl',invoiceNumber:s.name,issueDate:s.posting_date,currency:s.currency,
    ...(sign === -1 ? {invoiceTypeCode:'381',precedingInvoices:[{invoiceNumber:s.return_against}]} : {dueDate:s.due_date}),
    buyerReference:c.buyerReference,
    seller:{...partyDetails(c.seller),contact:strings(c.seller.contact,['name','phone','email']),name:s.company,vatId:s.company_tax_id},
    buyer:{...partyDetails(c.buyer),name:s.customer_name},
    payment:strings(c.payment,['meansCode','iban'],['meansName','accountName','bic','remittanceInformation']), lines,
    ...accounting(s,c,sign,gross,tax)
  };
}
