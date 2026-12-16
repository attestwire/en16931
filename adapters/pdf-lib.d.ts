import type { DocumentValidation } from '../dist/index.js';
import type { ProofOptions, ValidationOptions, validate, preserveLayout } from '../hosted/index.js';
export interface PdfDocument {
  readonly isEncrypted: boolean;
  getPageCount(): number;
  save(options?: { addDefaultPage?: boolean }): Promise<Uint8Array>;
}
/** Check the current document in memory. No network calls. */
export declare function validatePdf(pdf: PdfDocument): Promise<DocumentValidation>;
/** Send a snapshot to managed validation once. */
export declare function validatePdfHosted(pdf: PdfDocument, options?: ValidationOptions): ReturnType<typeof validate>;
export declare function checkLayoutXml(xml: string | Uint8Array): void;
export declare function preservePdfLayout(pdf: PdfDocument, xml: string | Uint8Array, options: ProofOptions): ReturnType<typeof preserveLayout>;
