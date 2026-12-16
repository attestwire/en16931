import type { InvoiceInput } from '../dist/index.js';

export interface ERPNextSettings {
  company: string;
  customer: string;
  companyCurrency?: 'EUR' | 'GBP' | 'USD';
  convertBaseAdvances?: boolean;
  buyerReference: string;
  taxAccount?: string;
  taxAccounts?: Record<string, number[]>;
  seller: Pick<InvoiceInput['seller'], 'contact' | 'address' | 'electronicAddress'>;
  buyer: Pick<InvoiceInput['buyer'], 'address' | 'electronicAddress'>;
  payment: Pick<NonNullable<InvoiceInput['payment']>, 'meansName' | 'accountName' | 'bic' | 'remittanceInformation'> & { meansCode: '30' | '58'; iban: string };
}
/** Map a submitted v15 Sales Invoice REST response locally. Throws if unsupported or unreconciled. */
export function mapInvoice(sales: { data: unknown }, settings: ERPNextSettings): InvoiceInput;
