import type { DocumentValidation } from '../dist/index.js';
import type { ProofOptions, ValidationOptions, validate, preserveLayout } from '../hosted/index.js';
import type { PdfDocument } from './pdf-lib.js';
type Output = string | Uint8Array;
interface Service<I,O> { generate(input: I, options: O): Promise<Output> }
type Cii = { format: string; lang: string };
/** Native InvoiceService options go directly to generate. No Attestwire API call. */
export declare function generateAndValidate<I, O extends Cii>(service: Service<I,O>, input: I, options?: O):
  Promise<{ document: Output; validation: DocumentValidation }>;
export declare function generateAndValidateHosted<I, O extends Cii>(service: Service<I,O>, input: I, options: O, hosted?: ValidationOptions):
  Promise<{ document: Output; validation: Awaited<ReturnType<typeof validate>> }>;
export declare function preserveInvoiceLayout<I>(service: Service<I,Cii>, input: I, pdf: PdfDocument | Uint8Array, options: ProofOptions):
  ReturnType<typeof preserveLayout>;
