export interface QuotaNotice { message: string; upgradeUrl: string }
export interface Options {
  apiKey?: string;
  signal?: AbortSignal;
  pdf?: { language?: 'en' | 'de' | 'fr'; logo?: string; paymentQr?: boolean; paymentLink?: string };
}
export declare class AttestwireError extends Error {
  constructor(status: number, details: unknown, retryAfter: string | null);
  status: number;
  details: unknown;
  retryAfter: string | null;
}
export declare function generatePdf(invoice: object, options?: Options): Promise<Uint8Array>;
export declare function generatePdfWithDetails(invoice: object, options?: Options): Promise<{
  quotaNotice?: QuotaNotice;
  bytes: Uint8Array; preview: boolean; upgradeUrl: string | null;
}>;

import type { InvoiceInput, ValidationResult } from '../dist/index.js';
export type ValidationOptions = Pick<Options, 'apiKey' | 'signal'>;
export interface ManagedValidation extends ValidationResult {
  quotaNotice?: QuotaNotice;
  provenance: { engine: string; engine_version: string; ruleset: string; profile: string | null };
  findings_truncated?: { total: number; returned: number; cap: number };
}
export declare function validateInput(invoice: InvoiceInput, options?: ValidationOptions): Promise<ManagedValidation>;
export declare function validate(document: string | Uint8Array, options?: ValidationOptions): Promise<ManagedValidation & {
  syntax: 'ubl' | 'cii'; customizationId: string | null; profileId: string | null;
  container: unknown; unmapped: unknown[];
}>;
