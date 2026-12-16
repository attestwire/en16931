// Read-only review of common Stripe invoice fields. This is not XML validation.
const present = value => typeof value === 'string' && value.trim().length > 0;
export function checkStripeReadiness(invoice) {
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice) ||
      (invoice.object !== undefined && invoice.object !== 'invoice') ||
      !/^in_[A-Za-z0-9_]+$/.test(String(invoice.id)) || !Array.isArray(invoice.lines?.data)) {
    throw new TypeError('Choose a Stripe invoice with its lines. For a webhook, use the invoice in data.object.');
  }
  const issues = [];
  const flag=(field,fix)=>issues.push({field,fix});
  if (invoice.status === 'void' || invoice.status === 'uncollectible')
    flag('status','Review the invoice status in Stripe before using this record.');
  if (!present(invoice.customer_name)) flag('customer_name','Add the customer’s legal name in Stripe.');
  for (const [field,title] of [['line1','street address'],['city','city'],['postal_code','postal code'],['country','country']])
    if (!present(invoice.customer_address?.[field])) flag('customer_address.'+field,'Check the customer’s '+title+' in the billing address.');
  if (!present(invoice.metadata?.buyer_reference))
    flag('metadata.buyer_reference','Ask the buyer for their reference. Supply it as buyerReference or set buyer_reference in the invoice metadata.');
  if (!present(invoice.customer_email)) flag('customer_email','Confirm the buyer’s electronic address. Your integration may supply it separately.');
  if (!present(invoice.currency)) flag('currency','Check the invoice currency in Stripe.');
  if (!invoice.lines.data.length || invoice.lines.has_more || (invoice.lines.total_count!=null && invoice.lines.total_count!==invoice.lines.data.length))
    flag('lines','Retrieve all invoice lines before exporting.');
  for(const [i,line] of invoice.lines.data.entries()) {
    if(!present(line?.description)) flag('lines.'+i+'.description','Add a description on line '+(i+1)+'.');
    if(!Number.isSafeInteger(line?.amount))flag('lines.'+i+'.amount','Check the amount on line '+(i+1)+' in Stripe.');
  }
  const draft=invoice.status==='draft'||(!invoice.status&&!present(invoice.number));
  if(draft)flag('number','Review the draft first. Check the numbered invoice again after finalization.');
  else if(!present(invoice.number))flag('number','Check the missing invoice number in Stripe before exporting.');
  return {draft,issues};
}
