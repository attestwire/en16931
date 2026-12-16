import { accountingAdapter } from './accounting.js';
export const mapInvoice = accountingAdapter('dolibarr', mapSale);
// Dolibarr 24 Invoices::get with lines. No I/O. Keep credentials outside settings.
function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
function text(s) { return typeof s === 'string' && !!s.trim(); }
function key(id) {
  requireThat((typeof id === 'string' || Number.isSafeInteger(id)) && /^[1-9]\d{0,17}$/.test(String(id)),
    'Check the company, customer, invoice and line IDs. Use numeric IDs from Dolibarr.');
  return String(id);
}
function select(source, fields) {
  return Object.fromEntries(fields.map(name => {
    requireThat(text(source?.[name]), 'Enter '+name+' in your Dolibarr export settings.');
    return [name,source[name]];
  }));
}
function party(source) {
  return { ...select(source,['name']),
    address:select(source?.address,['line1','postalCode','city','countryCode']),
    electronicAddress:select(source?.electronicAddress,['schemeId','value']) };
}
// Dolibarr sends decimal strings, often padded to eight places. Never round a
// posted value to force agreement. Keep the calculation exact in integer units.
function scaled(value, places=2) {
  const match = (typeof value === 'number' || typeof value === 'string') &&
    /^(-?)(\d{1,9})(?:\.(\d{1,12}))?$/.exec(String(value));
  requireThat(match && !/[1-9]/.test((match[3] ?? '').slice(places)),
    'Check the numbers on the invoice. Use amounts in cents and decimal points without separators.');
  return BigInt(match[1]+match[2]+(match[3] ?? '').padEnd(places,'0').slice(0,places));
}
function date(value,zone) {
  requireThat((typeof value === 'number'||typeof value === 'string') && /^[1-9]\d{8,10}$/.test(String(value)),
    'Check the invoice and due dates. Use Unix seconds from the Dolibarr API.');
  let parts;
  try {
    requireThat(text(zone),'Missing time zone');
    parts = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
      .formatToParts(new Date(Number(value)*1000));
  } catch {
    throw new Error('Set timeZone to the time zone used by the Dolibarr API server, for example Europe/Berlin.');
  }
  const {year,month,day}=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return year+'-'+month+'-'+day;
}
const zero = v => v == null || scaled(v)===0n;
const priced = (cents, rate) => (cents*rate+50n)/100n;
const amount = cents => Number(cents)/100;
const currencies = new Set(['EUR','USD','GBP']);

function mapSale(sales, settings) {
  const s=sales, c=settings;
  requireThat(s && c && Array.isArray(s.lines) && s.lines.length &&
    ['1',1].includes(s.status) && ['0',0].includes(s.paye) && zero(s.specimen) &&
    [0,2,'0','2'].includes(s.type),
    'Choose an open, validated Dolibarr invoice or linked credit note with its lines. Deposit invoices need separate handling.');
  requireThat(key(s.entity)===key(c.entity) && key(s.socid)===key(c.socid) && text(s.ref) && text(c.buyerReference),
    'Match the company and customer to this invoice and check the buyer reference.');
  requireThat(s.mode_reglement_code==='VIR' && ['30','58'].includes(c.payment?.meansCode),
    'Confirm bank transfer in Dolibarr. Use code 30 for a bank transfer or 58 for a euro SEPA transfer.');
  requireThat(['totalpaid','totalcreditnotes','totaldeposits','remaintopay'].every(k=>Object.hasOwn(s,k)) &&
    zero(s.totalpaid) && zero(s.totalcreditnotes) && zero(s.revenuestamp) && zero(s.retained_warranty),
    'Check the settlement details on the full invoice. Later payments, credits, stamp duty and retentions need separate handling.');
  const credit=Number(s.type)===2;
  if (credit) {
    requireThat(key(s.fk_facture_source)===key(c.originalInvoice?.id) && text(c.originalInvoice.ref) &&
      c.originalInvoice.ref!==s.ref && key(s.id)!==key(s.fk_facture_source),
      'Confirm the original invoice ID and reference before exporting this credit note.');
  } else {
    requireThat(zero(s.fk_facture_source),'Check the invoice type and linked source before exporting.');
  }
  const base=c.companyCurrency, currency=s.multicurrency_code, foreign=currency!==base;
  const exchange=scaled(s.multicurrency_tx,8);
  requireThat(currencies.has(base) && currencies.has(currency) && exchange>0n &&
    (foreign || exchange===100000000n) && (currency==='EUR' || c.payment.meansCode==='30'),
    'Confirm EUR, USD or GBP, the posted rate and the bank account. Use transfer code 30 outside EUR.');
  const issueDate=date(s.date,c.timeZone);
  const dueDate=credit?null:date(s.date_lim_reglement,c.timeZone);
  requireThat(credit || dueDate>=issueDate,'Check the due date. It comes before the invoice date.');
  const money=v=>scaled(v)*(credit?-1n:1n);
  const entry=(row,field)=>{
    const local=money(row[field]), document=money(row['multicurrency_'+field]);
    requireThat(local>=0n && document>=0n && (local*exchange+50000000n)/100000000n===document,
      'Check the signs and currency amounts for '+field+'. They must agree at the posted exchange rate.');
    return {local,document};
  };
  const totals=row=>{
    requireThat(zero(row.total_localtax1) && zero(row.total_localtax2),
      'Choose an invoice without additional local taxes.');
    const net=entry(row,'total_ht'), vat=entry(row,'total_tva'), gross=entry(row,'total_ttc');
    for(const unit of ['local','document']) requireThat(net[unit]+vat[unit]===gross[unit],
      'Check the net amount and VAT against the gross total in both currencies.');
    return {net,vat,gross};
  };
  const posted=totals(s);
  const groups=new Map(),seen=new Set();
  const lines=s.lines.map(line=>{
    const id=key(line?.id), unit=c.units?.[id];
    requireThat(!seen.has(id) && key(line.fk_facture)===key(s.id) && ['HUR','C62'].includes(unit) &&
      text(line.desc) && !/[<>]/.test(line.desc),
      'Check line '+id+'. Confirm a unique line ID, plain text and a unit of HUR for hours or C62 for items.');
    seen.add(id);
    requireThat([line.remise_percent,line.fk_remise_except,line.special_code,line.info_bits].every(zero) &&
      scaled(line.situation_percent)===10000n,
      'Use standard lines without discounts, partial billing or special tax treatment.');
    const qty=scaled(line.qty,6), rate=scaled(line.tva_tx,0);
    requireThat(qty>0n && rate>0n && rate<=100n,
      'Check line '+id+'. Use a positive quantity and a positive whole VAT percentage.');
    const price=entry(line,'subprice'), t=totals(line);
    const group=groups.get(rate)??{local:0n,document:0n};
    for (const unit of ['local','document']) {
      requireThat(qty*price[unit]===t.net[unit]*1000000n && priced(t.net[unit],rate)===t.vat[unit],
        'Check the quantity, price and VAT on line '+id+'. Each line must reconcile to the cent.');
      group[unit]+=t.net[unit];
    }
    groups.set(rate,group);
    return {id,description:line.desc,quantity:Number(qty)/1e6,unitPrice:amount(price.document),
      unitCode:unit,vatCategory:'S',vatRate:Number(rate)};
  });
  for(const unit of ['local','document']){
    let net=0n,vat=0n;
    for(const [rate,group] of groups){net+=group[unit];vat+=priced(group[unit],rate);}
    requireThat(net===posted.net[unit] && vat===posted.vat[unit],
      'Check the invoice totals. The lines grouped by VAT rate must match the posted amounts.');
  }
  // remaintopay and totaldeposits are company-currency values even on FX sales.
  const paid=scaled(s.totaldeposits??0);
  requireThat(paid>=0n && paid<=posted.gross.local && (!paid || (!credit && !foreign)) &&
    money(s.remaintopay)===posted.gross.local-paid,
    'Check the balance in company currency. Only allocated deposits on same-currency sales are supported.');
  return {profile:'xrechnung-ubl',invoiceNumber:s.ref,currency,issueDate,
    ...(credit?{invoiceTypeCode:'381',precedingInvoices:[{invoiceNumber:c.originalInvoice.ref}]}:{dueDate}),
    seller:{...party(c.seller),...select(c.seller,['vatId']),contact:select(c.seller.contact,['name','phone','email'])},
    buyer:party(c.buyer),buyerReference:c.buyerReference,payment:select(c.payment,['iban','meansCode']),
    ...(foreign?{vatAccountingCurrency:base,taxAmountInAccountingCurrency:amount(posted.vat.local)}:{}),
    ...(paid?{paidAmount:amount(paid)}:{}),lines,
    declaredTotals:{taxExclusiveAmount:amount(posted.net.document),taxAmount:amount(posted.vat.document),
      taxInclusiveAmount:amount(posted.gross.document),payableAmount:amount(posted.gross.document-paid)}};
}
