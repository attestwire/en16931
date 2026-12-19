export interface QuotaNotice { message: string; upgradeUrl: string }
export interface Options {
  apiKey?: string;
  /** Exclude a metered test request from activation reporting. */
  guidedSample?: boolean;
  prepaid?: boolean;
  evaluation?: boolean;
  gift?: boolean;
  integration?: 'stripe' | 'shopware' | 'woocommerce' | 'shopify' | 'embedded' | 'erpnext' | 'odoo' | 'invoiceshelf' | 'dolibarr' | 'pdf-lib' | 'e-invoice-eu' | 'existing-pdf';
  signal?: AbortSignal;
  pdf?: { language?: 'en' | 'de' | 'fr'; logo?: string; paymentQr?: boolean; paymentLink?: string };
}
export interface NextStep {
  method: 'GET' | 'POST';
  path: string;
  auth: 'bearer' | 'none';
  human_confirm_required?: boolean;
  pricing_url?: string;
  subscription_plans?: string[];
  periods?: string[];
  checkout?: Omit<NextStep, 'checkout'>;
}
/** Read-only. Uses no documents. */
export declare function getUsage(options?: Pick<Options, 'apiKey' | 'signal'>): Promise<{
  tier: string;
  period: string;
  used: number;
  limit: number;
  remaining: number;
  resets_at: string;
  past_due: boolean;
  billing_warning?: string;
  tier_expires?: string;
  benchmark?: {message:string;guide:string};
  gift_credits?: number;
  validation?: { bonus_remaining: number; bonus_end: string; validation_remaining: number };
  portal_endpoint?: string;
}>;
export declare class AttestwireError extends Error {
  constructor(status: number, details: unknown, retryAfter: string | null);
  status: number;
  details: unknown;
  /** Guidance for the user. Never automatically execute a suggested request. */
  nextStep?: NextStep;
  retryAfter: string | null;
}
export declare function generatePdf(invoice: object, options?: Options): Promise<Uint8Array>;
export declare function generatePdfWithDetails(invoice: object, options?: Options): Promise<{
  quotaNotice?: QuotaNotice;
  bytes: Uint8Array; preview: boolean; upgradeUrl: string | null;
}>;

import type { InvoiceInput, ValidationResult, DocumentValidation } from '../dist/index.js';
export type ValidationOptions = Omit<Options, 'pdf'>;
export interface ManagedValidation extends ValidationResult {
  quotaNotice?: QuotaNotice;
  provenance: { engine: string; engine_version: string; ruleset: string; profile: string | null };
  findings_truncated?: { total: number; returned: number; cap: number };
}
export type XmlGenerationOptions = Omit<ValidationOptions, 'integration' | 'evaluation'> & {
  integration?: Options['integration'];
  checkMapping?: 'erpnext';
};
export interface GeneratedXml extends Pick<ManagedValidation, 'profile' | 'warnings' | 'information' | 'provenance' | 'findings_truncated'> {
  xml: string;
  syntax: 'ubl' | 'cii';
  note?: string;
  profile_choice?: { requested: 'auto'; profile: InvoiceInput['profile']; rule: string; reason: string };
  quotaNotice?: { message: string; upgradeUrl?: string };
}
export declare function generateXmlWithDetails(
  invoice: Omit<InvoiceInput, 'profile'> & { profile: InvoiceInput['profile'] | 'auto' },
  options?: XmlGenerationOptions,
): Promise<GeneratedXml>;
export declare function validateInput(invoice: InvoiceInput, options?: ValidationOptions): Promise<ManagedValidation>;
export type XmlValidationOptions = ValidationOptions & { mode?: 'strict' | 'kosit' };
export declare function validate(document: string | Uint8Array, options?: XmlValidationOptions): Promise<ManagedValidation & {
  readiness?: ReturnType<typeof import('../dist/index.js').deliveryReadiness>;
  verdicts?: DocumentValidation['verdicts'];
  syntax: 'ubl' | 'cii'; customizationId: string | null; profileId: string | null;
  container: unknown; unmapped: unknown[];
}>;

export type ProofOptions = ValidationOptions & { processor: 'hostup-no-dpa'; allowImage?: boolean };
type PdfSource = Uint8Array | { save(): Promise<Uint8Array> };
type Xml = string | Uint8Array;
export declare function compareValidation(input: InvoiceInput | Xml, options?: XmlValidationOptions): Promise<{
  local: {valid: boolean; rules: string[]}; hosted: ManagedValidation & { verdicts?: DocumentValidation["verdicts"] }; sameVerdict: boolean;
}>;
export declare function preserveLayout(pdf: PdfSource, xml: Xml, options: ProofOptions): Promise<{ bytes: Uint8Array; layout: 'original' | 'image' }>;
export declare function verifyHosted(data: Xml, options: ProofOptions & {shareReceipt?:boolean}): Promise<{
  receipt?:{code:string;url:string;expires:number}|null;
  pageCheck?: {status:'found'|'review'|'unreadable';action:string};
  kosit: {accepted: boolean; rules: unknown[]}; veraPDF?: {compliant: boolean; profile: string};
}>;
type BatchJob = { operation: 'layout'; pdf: PdfSource; xml: Xml } | { operation: 'verify'; document: Xml } | { operation: 'generate'; invoice: object };
type BatchOutput = Awaited<ReturnType<typeof preserveLayout | typeof verifyHosted | typeof generatePdfWithDetails>>;
export declare function processBatch(jobs: Iterable<BatchJob> | AsyncIterable<BatchJob>, options?: Options & Partial<ProofOptions>): AsyncGenerator<
  {index: number; ok: true; result: BatchOutput} | {index: number; ok: false; error: AttestwireError}>;
export declare function lookupFrenchCompany(id: string, options?: ValidationOptions): Promise<{
  company: {siren: string; status: string; active?: boolean | null; name?: string; address?: string; checked_at?: string} | null; charged: boolean;
}>;
export declare function checkFrenchInvoice(invoice: import('../dist/index.js').FrenchInput, billingContext: string): Promise<{
  passed: boolean; findings: import('../dist/index.js').FrenchFinding[];
}>;

export declare function productionOptions(options?: Pick<Options,'apiKey'|'signal'>): Promise<{
  choices: Array<{plan:string;kind:'intro'|'annual'|'bridge';price:string;renew:number;until?:number}>;
  gift?:{balance:number;subscribed:boolean}|null;
  growth?:{on:string[];verified:boolean;invited:boolean;invite?:string;awards:{kind:string;amount:number}[];saving:{units:number;cents:number;difference:number}|null}|null;
  mini?:boolean; evaluation?:boolean; trial?:{until:number;remaining:Record<'pdf'|'layout'|'verify',number>} | null;
  checklist?:Record<string,boolean> | null;
}>;

export declare function recoverVat(job:{id:string;vat_number?:string},options?:{apiKey?:string;signal?:AbortSignal;integration?:'vies'|'woocommerce'|'shopify'|'n8n'}):Promise<
 {id:string;status:'queued';retry_after:number;charged:false} |
 {id:string;status:'valid'|'invalid'|'unavailable';vat_number:string;checked_at:string;charged:boolean;evidence:Record<string,unknown>}>;
/** Sends XML to managed validation. Each complete check uses one document. */
export declare function createManagedSession(options?:XmlValidationOptions & {automation?:boolean}):{
  check(xml:string|Uint8Array):Promise<Awaited<ReturnType<typeof validate>> & {
    recheck:'first_valid'|'first_open'|'unlinked'|'still_valid'|'cleared'|'regressed'|'still_open'|null
  }>;
  clear():void;
};
