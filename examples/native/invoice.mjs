// Synthetic invoice in E-Invoice-EU's own JSON model.
const amount = (key, value) => ({ [key]: value, [key + '@currencyID']: 'EUR' });
const vat = { 'cbc:ID': 'S', 'cbc:Percent': '19', 'cac:TaxScheme': { 'cbc:ID': 'VAT' } };
function party(name, street, seller = false) {
  return { 'cac:Party': {
    'cac:PostalAddress': {
      'cbc:StreetName': street, 'cbc:CityName': 'Berlin', 'cbc:PostalZone': '10115',
      'cac:Country': { 'cbc:IdentificationCode': 'DE' },
    },
    ...(seller ? { 'cac:PartyTaxScheme': [
      { 'cbc:CompanyID': 'DE123456789', 'cac:TaxScheme': { 'cbc:ID': 'VAT' } }
    ] } : {}),
    'cac:PartyLegalEntity': { 'cbc:RegistrationName': name },
  } };
}
export const example = {
  'ubl:Invoice': {
    'cbc:CustomizationID': 'urn:cen.eu:en16931:2017',
    'cbc:ID': 'TRAINING-12', 'cbc:IssueDate': '2026-12-01',
    'cbc:InvoiceTypeCode': '380', 'cbc:DocumentCurrencyCode': 'EUR',
    'cac:AccountingSupplierParty': party('Demo Studio GmbH', 'Musterweg 1', true),
    'cac:AccountingCustomerParty': party('Sample Client GmbH', 'Musterweg 2'),
    'cac:PaymentTerms': { 'cbc:Note': 'Due by 2026-12-31' },
    'cac:TaxTotal': [{
      ...amount('cbc:TaxAmount', '19.00'),
      'cac:TaxSubtotal': [{ ...amount('cbc:TaxableAmount', '100.00'), ...amount('cbc:TaxAmount', '19.00'), 'cac:TaxCategory': vat }],
    }],
    'cac:LegalMonetaryTotal': {
      ...amount('cbc:LineExtensionAmount', '100.00'), ...amount('cbc:TaxExclusiveAmount', '100.00'),
      ...amount('cbc:TaxInclusiveAmount', '119.00'), ...amount('cbc:PayableAmount', '119.00'),
    },
    'cac:InvoiceLine': [{
      'cbc:ID': '1', 'cbc:InvoicedQuantity': '1', 'cbc:InvoicedQuantity@unitCode': 'HUR',
      ...amount('cbc:LineExtensionAmount', '100.00'),
      'cac:Item': { 'cbc:Name': 'Design', 'cac:ClassifiedTaxCategory': vat },
      'cac:Price': amount('cbc:PriceAmount', '100.00'),
    }],
  },
};
