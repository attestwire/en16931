export interface PdfChecks {
  kosit: 'accepted';
  veraPDF: 'PDF/A-3b';
  attachment: 'factur-x.xml';
}
/** Trusted local XML or hybrid PDF. Requires external validators. */
export declare function verifyInvoice(file: string): Promise<PdfChecks | { kosit: 'accepted' }>;
/** Trusted unsigned PDF/A-3b and matching type 380 CII. Output must be a new path. */
export declare function attachInvoice(xml: string, original: string, output: string): Promise<PdfChecks>;

/** Installs the fixed public FNFE rule pack once. No invoice data is used at setup. */
export declare function installFrenchRules(rulesDir: string): Promise<{version:string; commit:string; files:number}>;
export interface FrenchVerification {
  version:string;
  commit:string;
  profile:string;
  valid:boolean;
  errors:number;
  total:number;
  checked: Array<'xsd'|'profile'|'france'>;
  /** The first 200 findings, including warnings, in validator order. */
  findings:Array<{phase:'xsd'|'profile'|'france'; rule:string; severity:string; location:string; message:string}>;
}
/** Offline French Flux 2 schema, profile and BR-FR checks. PDF coverage is the embedded invoice XML only. */
export declare function verifyFrenchInvoice(data: Uint8Array | string, options: {rulesDir:string; kositJar?:string}): Promise<FrenchVerification>;
