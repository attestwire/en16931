import type { InvoiceInput } from '../dist/index.js';
type Party = Pick<InvoiceInput['seller'],'name'|'address'|'electronicAddress'>;
export interface OdooSettings {
  companyId:number;
  partnerId:number;
  companyCurrency:'EUR'|'GBP'|'USD';
  taxRates:Record<string,number>;
  units:Record<string,'HUR'|'C62'>;
  buyerReference:string;
  seller:Party & {vatId:string; contact:NonNullable<InvoiceInput['seller']['contact']>};
  buyer:Party;
  payment:Pick<NonNullable<InvoiceInput['payment']>,'meansName'|'accountName'|'bic'|'remittanceInformation'> & {meansCode:'30'|'58';iban:string};
  confirmedPayment?:{moveId:number;amount:number;currency:'EUR'|'GBP'|'USD'};
}
export function mapInvoice(sales:{move:unknown;lines:unknown[];taxes:unknown[];original?:unknown},settings:OdooSettings):InvoiceInput;
