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
  bytes: Uint8Array; preview: boolean; upgradeUrl: string | null;
}>;
