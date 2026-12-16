import type { InvoiceInput } from '../dist/index.js';
import type { ERPNextSettings } from './erpnext.js';

export interface InvoiceShelfSettings {
  companyId: number;
  companyCurrency: 'EUR' | 'USD' | 'GBP';
  taxRates: Record<string, number>;
  buyerReference: string;
  payment: ERPNextSettings['payment'];
  customerId: number;
  seller: ERPNextSettings['seller'];
  buyer: ERPNextSettings['buyer'];
  advanceInvoiceId?: number;
  advanceMinor?: number;
}
/** Check the source record and map locally. Throws if amounts disagree or the record is unsupported. */
export function mapInvoice(sales: unknown, settings: InvoiceShelfSettings): InvoiceInput;
