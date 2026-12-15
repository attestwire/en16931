export interface PdfChecks {
  kosit: 'accepted';
  veraPDF: 'PDF/A-3b';
  attachment: 'factur-x.xml';
}
/** Trusted local XML or hybrid PDF. Requires external validators. */
export declare function verifyInvoice(file: string): Promise<PdfChecks | { kosit: 'accepted' }>;
/** Trusted unsigned PDF/A-3b and matching type 380 CII. Output must be a new path. */
export declare function attachInvoice(xml: string, original: string, output: string): Promise<PdfChecks>;
