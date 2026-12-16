import type { InvoiceInput } from '../dist/index.js';
export interface DolibarrSettings {
  companyCurrency: 'EUR' | 'USD' | 'GBP';
  timeZone: string;
  entity: string | number;
  socid: string | number;
  buyerReference: string;
  units: Record<string,'HUR' | 'C62'>;
  originalInvoice?: {id: string | number; ref: string};
  seller: {
    name: string;
    vatId: string;
    address: {line1: string; city: string; postalCode: string; countryCode: string};
    electronicAddress: {schemeId:string; value:string};
    contact: {name:string; email:string; phone:string};
  };
  buyer: Pick<DolibarrSettings['seller'],'name' | 'address' | 'electronicAddress'>;
  payment: {meansCode: '30' | '58'; iban:string};
}
/** Check a single Dolibarr 24 invoice response with lines. No network access. */
export function mapInvoice(sales: unknown, settings: DolibarrSettings): InvoiceInput;
