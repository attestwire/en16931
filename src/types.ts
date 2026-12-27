/**
 * Core type model. Design goal: every validation failure is a teaching error —
 * enough context that a developer (or an AI agent reading the same payload)
 * can fix the invoice without opening the EN 16931 spec.
 */

/** Business Term identifier from EN 16931, e.g. "BT-10" (buyer reference). */
export type BusinessTerm = `BT-${number}` | `BG-${number}`;

/** Rule identifier: EN 16931 core (BR-*), German CIUS (BR-DE-*), Peppol (PEPPOL-EN16931-R*). */
export type RuleId = string;

/**
 * How much weight a finding carries.
 *
 * The three levels are the reference validators' own, not ours: KoSIT's
 * schematron flags each assertion `fatal`, `warning` or `information`, and a
 * report that promotes an advisory to an error is as wrong as one that misses
 * it. `information` was added in 0.2.0 — a document with only `information`
 * findings is accepted, silently, by every validator that raises them.
 */
export type Severity = "fatal" | "warning" | "information";

/**
 * Review a discrepancy in the invoice currency. Decimal strings preserve
 * cents and, for unit prices, extra precision. Expected assumes the other
 * figures are correct. This is never authority to change a price or payment.
 */
export interface AmountCorrection {
  bt: `BT-${number}`;
  actual: string;
  expected: string;
  /** Signed actual minus expected. */
  difference: string;
  currency: string;
  reviewRequired: true;
  /** Other flagged inputs can invalidate this comparison. Recheck them first. */
  recheckAfter?: `BT-${number}`[];
  /** Taxable group amount if the line inputs are verified. */
  groupTaxableIfConfirmed?: string;
  /** Group tax if the underlying amounts are verified. */
  groupVatIfConfirmed?: string;
  /** Absolute totals if all flagged VAT changes are verified, never additive. */
  totalsIfConfirmed?: { excludingVat?: string; vat: string; includingVat: string; due: string };
  /** Zero-based position in lines or declaredTotals.subtotals, if applicable. */
  index?: number;
}

export interface TeachingError {
  /** Present when requesting localized guidance. Technical fields are unchanged. */
  language?: import("./localize.js").FindingLanguage;
  translated?: boolean;
  original?: {message?: string; fix: string; shortMessage?: string};
  /** Present only when the rule has both a stated amount and a calculation. */
  correction?: AmountCorrection;
  rule: RuleId;
  /** Business term(s) the rule constrains. */
  field: BusinessTerm | BusinessTerm[];
  severity: Severity;
  /** Plain-English statement of what the regulation requires and why this input fails it. */
  message: string;
  /** JSON date field to highlight, with zero-based array indexes. */
  inputPath?: import("./date-feedback.js").DateInputPath;
  /** Form message. Keep message and fix available for developer diagnostics. */
  shortMessage?: string;
  /** Concrete, actionable fix ("set buyerReference to the Leitweg-ID your client gave you"). */
  fix: string;
  /**
   * XPath to the offending element. From `validateInput` it is where the
   * element sits in the UBL this library would generate. From `validate` it is
   * the element's path in the caller's own file when it was found there, and
   * otherwise where it belongs in that file's syntax.
   */
  xpath?: string;
  /** Stable docs URL — one page per rule. */
  docsUrl: string;
  /** Minimal XML/JSON example of a passing value. */
  example?: string;
  /** Line and column in the caller's file. Only `validate` sets it. */
  location?: SourceLocation;
}

/**
 * Where a finding lands in the document that was validated.
 *
 * `exact` is true when this is the element the finding is about. When that
 * element is missing, or the file has several the rule could mean and nothing
 * says which, it is false and the location is the nearest ancestor that is
 * there: where the element goes, or the group to look in.
 */
export interface SourceLocation {
  /** 1-based line of the element's start tag. */
  line: number;
  /** 1-based column of the start tag's `<`, in UTF-16 code units. */
  column: number;
  /** The element's path in the file, with the file's own prefixes. */
  path: string;
  exact: boolean;
  /**
   * Set when the XML came out of a Factur-X / ZUGFeRD PDF: the attachment's
   * name. The line and column are then in that attachment, not in the PDF.
   */
  attachment?: string;
}

export interface ValidationResult {
  /** False when any finding is fatal. Warnings and information never change it. */
  valid: boolean;
  /** The profile the invoice was judged against: the input's own `profile`. */
  profile: Profile;
  errors: TeachingError[];
  warnings: TeachingError[];
  /**
   * Advisory findings (severity `"information"`). Never affect `valid`, and are
   * kept out of `warnings` deliberately: a caller that treats warnings as
   * something to fix before shipping should not be handed a finding the
   * regulator raises and then ignores.
   */
  information: TeachingError[];
}

/** Target output profiles, narrowest first. */
export type Profile =
  | "en16931" // core
  | "xrechnung-ubl"
  | "xrechnung-cii"
  | "facturx-en16931"
  | "peppol-bis-3";

/**
 * Simplified invoice input model (JSON in → compliant XML out).
 *
 * Every field beyond the six required ones is optional, and every group added
 * after 0.1.0 is optional too: an input that validated under an earlier
 * version still validates, and still generates the same document.
 */
export interface InvoiceInput {
  /** Which rule set applies, and which document the generators write: `"xrechnung-ubl"` or `"xrechnung-cii"` (German public sector), `"peppol-bis-3"`, `"facturx-en16931"` (the CII payload of a Factur-X PDF), or `"en16931"` (the core standard alone). */
  profile: Profile;
  /** BT-1. The invoice number, unique in your sequence. Example: `"2026-000142"`. */
  invoiceNumber: string;
  /** BT-2. The issue date as an ISO 8601 calendar date, `"YYYY-MM-DD"`, with no time part. Example: `"2026-08-09"`. */
  issueDate: string;
  /** BT-5. ISO 4217 currency code, upper case. Example: `"EUR"`. `CURRENCY_CODES` lists the accepted values. */
  currency: string;
  /**
   * BT-3, UNTDID 1001 document type code. Defaults to "380" (commercial
   * invoice). BR-DE-17 restricts XRechnung to 326/380/381/384/389/875/876/877.
   *
   * **This field decides the document type.** Set it to `"381"` and you get a
   * credit note: `generateXRechnungUBL` emits a `ubl:CreditNote` (its own root
   * element and namespace, `cbc:CreditNoteTypeCode`, `cac:CreditNoteLine` with
   * `cbc:CreditedQuantity`) and `generateCii` emits the same
   * `CrossIndustryInvoice` it always does with `ram:TypeCode` 381 — because CII
   * has no separate credit-note document. Everything else about the input is
   * unchanged, which is the point: a credit note is one field away from the
   * invoice it credits.
   *
   * There is no separate `documentType` discriminant on purpose. BT-3 already is
   * one, and a second field would let this model express
   * `{ documentType: "invoice", invoiceTypeCode: "381" }`, which is not a
   * document.
   *
   * State the amounts **positively** on a credit note. The type code conveys the
   * direction; negative amounts on top of it reverse it back, and
   * `ATW-CREDIT-NOTE-NEGATIVE-AMOUNTS` says so.
   */
  invoiceTypeCode?: string;
  /**
   * BT-9 payment due date, ISO 8601.
   *
   * ⚠ On a **UBL credit note** this lands in `cac:PaymentMeans/cbc:PaymentDueDate`
   * rather than in `cbc:DueDate`, which that document does not have. With no
   * `payment` group there is nowhere lawful to put it and it is dropped —
   * reported first as `ATW-CREDIT-NOTE-DUE-DATE-UNBOUND`. CII is unaffected.
   */
  dueDate?: string;
  /** BT-22 free-text note on the invoice. */
  note?: string;
  /**
   * BT-21 invoice note subject code, from UNCL 4451.
   *
   * UBL has no element for it: the code is written into the note itself as
   * `#CODE#text`, which is why it lives beside `note` rather than inside a
   * group. Only meaningful when `note` is also present.
   */
  noteSubjectCode?: string;
  /** BT-10. Required by BR-DE-15 for German public-sector buyers (Leitweg-ID). */
  buyerReference?: string;
  /** BT-13 purchase order reference. */
  orderReference?: string;
  /** BT-14 sales order reference — your own order number, not the buyer's. */
  salesOrderReference?: string;
  /**
   * BT-11 project reference.
   *
   * ⚠ A **UBL credit note** cannot carry this: `cac:ProjectReference` is not in
   * `UBL-CreditNote-2.1.xsd` at all. It is dropped from that document and
   * reported as `ATW-CREDIT-NOTE-PROJECT-REFERENCE-UNBOUND`. CII keeps it.
   */
  projectReference?: string;
  /** BT-12 contract reference. */
  contractReference?: string;
  /** BT-16 despatch advice reference. */
  despatchAdviceReference?: string;
  /** BT-15 receiving advice reference. */
  receivingAdviceReference?: string;
  /** BT-17 tender or lot reference. */
  tenderOrLotReference?: string;
  /**
   * BT-18 invoiced object identifier, with its BT-18-1 scheme identifier.
   *
   * The thing the invoice is *about* when that is not an order — a contract
   * number, a meter, a vehicle, a case file. The scheme comes from UNTDID 1153
   * and is what makes the bare identifier resolvable.
   */
  invoicedObjectIdentifier?: { value: string; schemeId?: string };
  /** BT-19 buyer accounting reference — the buyer's cost centre or GL account. */
  buyerAccountingReference?: string;
  /**
   * BT-7 value added tax point date. Mutually exclusive with
   * `invoicingPeriod.descriptionCode` (BT-8) under BR-CO-03.
   */
  taxPointDate?: string;
  /** BG-14 invoicing period — the period the supply relates to. */
  invoicingPeriod?: InvoicingPeriod;
  /**
   * BG-3 preceding invoice references — the invoice(s) this document corrects,
   * credits or settles against.
   *
   * Required in substance by BR-DE-26 for BT-3 = 384 (corrected invoice). Not
   * required for a credit note: BR-DE-26's test names 384 and only 384, on
   * either document type. Supplying it anyway is the ordinary case for a credit
   * note, and `ATW-CREDIT-NOTE-NO-PRECEDING-INVOICE` says so at `information`
   * level — the flag the regulator uses for advice it then accepts.
   */
  precedingInvoices?: PrecedingInvoiceReference[];
  /** BG-4. The seller: name, postal address, and a VAT identifier (BT-31) or tax registration (BT-32). */
  seller: Party;
  /** BG-7. The buyer: name and postal address, plus a VAT identifier where the VAT category requires one (reverse charge, intra-community supply). */
  buyer: Party;
  /** BG-10 payee, when payment goes somewhere other than the seller. */
  payee?: Payee;
  /** BG-11 seller tax representative, for a seller registered through a fiscal representative. */
  taxRepresentative?: TaxRepresentative;
  /**
   * What happened, for every line, document level allowance and document level
   * charge that does not say otherwise: `"domestic"`, `"intra-eu-goods"`,
   * `"intra-eu-services"`, `"export"` or `"small-business-exemption"` (see
   * {@link VatScenario}). The engine derives the VAT category, the rate and the
   * exemption reason (BT-120, BT-121) from it. An item's own `vatScenario`
   * overrides this default, and so does its own `vatCategory`.
   *
   * `validateInput`, `generateXRechnungUBL` and `generateCii` apply it first,
   * exactly as `applyVatScenarios` does, so the document is byte for byte the
   * one the explicit codes would produce. To leave those codes out of a typed
   * object, declare it as {@link InvoiceFacts}.
   */
  vatScenario?: VatScenario;
  /** BG-25. The invoice lines; at least one (BR-16). The VAT breakdown and every total are computed from them. */
  lines: InvoiceLine[];
  /** BG-20 document level allowances (discounts applying to the whole invoice). */
  allowances?: DocumentAllowanceCharge[];
  /** BG-21 document level charges (freight, packing, surcharges). */
  charges?: DocumentAllowanceCharge[];
  /** BT-20. Payment terms as free text. Example: `"30 days net"`. */
  paymentTerms?: string;
  /** BG-16 payment instructions. Required for XRechnung by BR-DE-1. */
  payment?: PaymentInstructions;
  /** BG-24 additional supporting documents. */
  supportingDocuments?: SupportingDocument[];
  /** BT-72 actual delivery date, ISO 8601. Required with BT-80 by BR-IC-11 for category K. */
  deliveryDate?: string;
  /**
   * BG-15 deliver-to address. Emitting this group at all obliges you to fill it
   * in: XRechnung's BR-DE-10 and BR-DE-11 make city (BT-77) and post code
   * (BT-78) mandatory whenever BG-15 is present, even though core EN 16931 only
   * requires the country code (BT-80).
   */
  deliverTo?: DeliverToAddress;
  /** BT-70 deliver-to party name. */
  deliverToName?: string;
  /** BT-71 deliver-to location identifier, with its ISO 6523 ICD scheme. */
  deliverToLocationId?: { value: string; schemeId?: string };
  /**
   * BT-6 VAT accounting currency, when VAT must be reported in a currency other
   * than the invoice currency (BT-5). Supplying it obliges you to supply
   * `taxAmountInAccountingCurrency` too (BR-53).
   */
  vatAccountingCurrency?: string;
  /**
   * BT-111 invoice total VAT amount in the VAT accounting currency.
   *
   * Not derivable: it depends on the exchange rate the tax authority requires
   * for the tax point, which is not on the invoice. You supply it.
   */
  taxAmountInAccountingCurrency?: number;
  /** BT-113 paid amount — a prepayment or deposit already received. */
  paidAmount?: number;
  /** BT-114 rounding amount added to the total to produce a payable round figure. */
  roundingAmount?: number;
  /**
   * BT-120 VAT exemption reason text, per VAT category. Sensible defaults are applied
   * for AE/K/G/O; category E has no standard text, so the caller must supply one
   * (BR-E-10). A `vatScenario` fills the text for the category it produces, in
   * the invoice's language; a text stated here always wins.
   */
  vatExemptionReasons?: Partial<Record<VatCategory, string>>;
  /**
   * BT-121 VAT exemption reason code (CEF VATEX list), per VAT category. A
   * `vatScenario` fills the code for the category it produces; a code stated
   * here always wins.
   */
  vatExemptionReasonCodes?: Partial<Record<VatCategory, string>>;
  /**
   * Optional caller-declared totals. When present they are checked against the
   * computed values under BR-CO-10/11/12/13/14/15/16. Generation always emits
   * the computed values — these exist so you can catch a mismatch in your own
   * accounting system before it reaches a tax authority.
   */
  declaredTotals?: DeclaredTotals;
}

/** A postal address (BG-5 seller, BG-8 buyer, BG-12 tax representative). */
export interface PostalAddress {
  /** BT-35 (seller) / BT-50 (buyer) / BT-64 (tax representative). Address line 1, usually the street and number. */
  line1?: string;
  /** BT-36 / BT-51 / BT-65. Address line 2. */
  line2?: string;
  /** BT-162 / BT-163 / BT-164 third address line. */
  line3?: string;
  /** BT-37 (seller) / BT-52 (buyer) / BT-66 (tax representative). City name. */
  city: string;
  /** BT-38 / BT-53 / BT-67. Postal code. */
  postalCode: string;
  /** BT-39 / BT-54 / BT-68 country subdivision (Bundesland, région, …). */
  countrySubdivision?: string;
  /** BT-40 / BT-55 / BT-69. ISO 3166-1 alpha-2 country code, upper case. Example: `"DE"`. `COUNTRY_CODES` lists the accepted values. */
  countryCode: string;
}

export interface DeliverToAddress {
  /** BT-75 deliver-to address line 1. */
  line1?: string;
  /** BT-76 deliver-to address line 2. */
  line2?: string;
  /** BT-77 deliver-to city. Mandatory under XRechnung once BG-15 is present. */
  city?: string;
  /** BT-78 deliver-to post code. Mandatory under XRechnung once BG-15 is present. */
  postalCode?: string;
  /** BT-79 deliver-to country subdivision. */
  countrySubdivision?: string;
  /** BT-80 deliver-to country code, ISO 3166-1 alpha-2. */
  countryCode: string;
}

/** BG-14 invoicing period, or BG-26 when it hangs off a line. */
export interface InvoicingPeriod {
  /** BT-73 / BT-134 period start date, ISO 8601. */
  startDate?: string;
  /** BT-74 / BT-135 period end date, ISO 8601. */
  endDate?: string;
  /**
   * BT-8 value added tax point date code (UNTDID 2005, restricted to 3, 35,
   * 432). Document level only, and mutually exclusive with BT-7 under
   * BR-CO-03. Ignored on a line period, which has no such term.
   */
  descriptionCode?: string;
}

/** BG-3 preceding invoice reference. */
export interface PrecedingInvoiceReference {
  /** BT-25 the number of the invoice being corrected or referenced. */
  invoiceNumber: string;
  /** BT-26 the issue date of that invoice, ISO 8601. */
  issueDate?: string;
}

/** BG-10 payee — where the money goes, when that is not the seller. */
export interface Payee {
  /** BT-59 payee name. Must differ from the seller name (BR-17). */
  name: string;
  /** BT-60 payee identifier, with its ISO 6523 ICD scheme. */
  identifier?: { value: string; schemeId?: string };
  /** BT-61 payee legal registration identifier, with its ISO 6523 ICD scheme. */
  legalRegistrationId?: { value: string; schemeId?: string };
}

/** BG-11 seller tax representative party. */
export interface TaxRepresentative {
  /** BT-62 tax representative name. */
  name: string;
  /** BT-63 tax representative VAT identifier. Mandatory once BG-11 exists (BR-56). */
  vatId: string;
  /** BG-12 tax representative postal address. Mandatory once BG-11 exists (BR-19). */
  address: PostalAddress;
}

/**
 * BG-20 document level allowance / BG-21 document level charge.
 *
 * One type for both, because in UBL they are one element (`cac:AllowanceCharge`)
 * distinguished by `cbc:ChargeIndicator`, and every rule on one has a mirror on
 * the other. Which array you put it in is what makes it an allowance or a
 * charge — the reason code lists differ (UNCL 5189 vs UNCL 7161), so an
 * allowance reason code in the charges array fails BR-CL-20.
 */
export interface DocumentAllowanceCharge {
  /** BT-92 allowance amount / BT-99 charge amount. Always positive. */
  amount: number;
  /** BT-93 allowance base amount / BT-100 charge base amount. */
  baseAmount?: number;
  /** BT-94 allowance percentage / BT-101 charge percentage. */
  percentage?: number;
  /** BT-95 allowance VAT category / BT-102 charge VAT category. */
  vatCategory: VatCategory;
  /** BT-96 allowance VAT rate / BT-103 charge VAT rate, percent. */
  vatRate?: number;
  /**
   * What happened, instead of the code: the engine fills `vatCategory`, the
   * rate (except for `"domestic"`, whose rate you give in `vatRate`) and the
   * exemption reason from it. Overrides the invoice's `vatScenario`. See
   * {@link VatScenario}; stating a `vatCategory` that disagrees with it is the
   * fatal `ATW-VAT-SCENARIO-CONFLICT`.
   */
  vatScenario?: VatScenario;
  /** BT-97 allowance reason / BT-104 charge reason, free text. */
  reason?: string;
  /** BT-98 allowance reason code (UNCL 5189) / BT-105 charge reason code (UNCL 7161). */
  reasonCode?: string;
}

/**
 * BG-27 invoice line allowance / BG-28 invoice line charge.
 *
 * No VAT category of its own: a line allowance inherits the VAT treatment of
 * the line it sits on, which is why it changes BT-131 rather than appearing in
 * the VAT breakdown on its own account.
 */
export interface LineAllowanceCharge {
  /** BT-136 line allowance amount / BT-141 line charge amount. Always positive. */
  amount: number;
  /** BT-137 line allowance base amount / BT-142 line charge base amount. */
  baseAmount?: number;
  /** BT-138 line allowance percentage / BT-143 line charge percentage. */
  percentage?: number;
  /** BT-139 line allowance reason / BT-144 line charge reason, free text. */
  reason?: string;
  /** BT-140 line allowance reason code (UNCL 5189) / BT-145 line charge reason code (UNCL 7161). */
  reasonCode?: string;
}

/** BG-24 additional supporting document. */
export interface SupportingDocument {
  /** BT-122 supporting document reference. */
  reference: string;
  /** BT-123 supporting document description. */
  description?: string;
  /** BT-124 external document location (a URL). */
  externalUri?: string;
  /** BT-125 the document itself, embedded. */
  attachment?: EmbeddedAttachment;
}

export interface EmbeddedAttachment {
  /** BT-125-2 attached document filename. Must be unique across the invoice (BR-DE-22). */
  filename: string;
  /**
   * BT-125-1 attached document mime code. BR-CL-24 admits only
   * application/pdf, image/png, image/jpeg, text/csv,
   * application/vnd.openxmlformats-officedocument.spreadsheetml.sheet and
   * application/vnd.oasis.opendocument.spreadsheet.
   */
  mimeCode: string;
  /** The document bytes, base64-encoded. Emitted verbatim; not re-encoded. */
  content: string;
}

/**
 * One BG-23 VAT breakdown group exactly as the document states it.
 *
 * Separate from {@link TaxSubtotal}, which is what the library *computes*.
 * Keeping the two apart is the point: the whole value of reading these is
 * being able to compare them.
 */
export interface DeclaredTaxSubtotal {
  /** BT-118 VAT category code, as written. */
  category?: VatCategory;
  /** BT-119 VAT category rate, as written. */
  rate?: number;
  /** BT-116 VAT category taxable amount, as written. */
  taxableAmount?: number;
  /** BT-117 VAT category tax amount, as written. */
  taxAmount?: number;
}

/**
 * A monetary amount whose *serialised* form in the source document carries more
 * than two decimal places.
 *
 * WHY THE MODEL HAS TO CARRY THIS AT ALL. The BR-DEC family is written against
 * the lexical value — `string-length(substring-after(., '.')) <= 2` — and the
 * moment a reader turns `1500.000000` into a JavaScript number, the evidence is
 * gone: it is the same double as `1500`, and no amount of arithmetic recovers
 * the six digits the regulator counted. So the readers record the count at the
 * point of reading, in document order, and `rules-decimals.ts` reports it under
 * the BR-DEC id for the business term.
 *
 * Written by `parseUblInvoice` / `parseCiiInvoice` only. A caller building an
 * `InvoiceInput` by hand has no lexical form to over-serialise: the library
 * writes every amount it generates with `formatAmount`, at exactly two places.
 */
export interface OverPreciseAmount {
  /** The business term, which is what selects the BR-DEC rule id. */
  field: `BT-${number}`;
  /** Digits after the decimal point, trailing zeros included. */
  decimals: number;
  /** The amount exactly as the document writes it, for the message. */
  text: string;
  /** Where it was found. */
  xpath: string;
  /** 1-based invoice line, for a line-level term (BT-131). */
  line?: number;
  /** 1-based VAT breakdown group, for BT-116 and BT-117. */
  group?: number;
}

export interface DeclaredTotals {
  /**
   * The syntax the document was read from. Set by the readers, never by the
   * JSON model. It matters because the official CEN schematrons are not the
   * same in both: BR-S-08 / BR-O-08 / BR-AF-08 / BR-AG-08 compare the stated
   * taxable amount EXACTLY in CII, and within ±1 in UBL. Until 2026-09-23 the
   * engine applied ±1 to both, and passed CII files KoSIT rejects.
   */
  syntax?: "ubl" | "cii";
  /**
   * How many VAT totals (UBL `cac:TaxTotal/cbc:TaxAmount`, CII
   * `ram:TaxTotalAmount`) carry `@currencyID` equal to the invoice currency
   * (BT-5). Set by the readers. BR-CO-15 requires exactly one: it selects
   * BT-110 by that attribute, so a document whose only VAT total is in another
   * currency has no BT-110 at all. The readers used to take the first total
   * whatever its currency said (differential test against KoSIT, 2026-09-23).
   */
  taxTotalsInInvoiceCurrency?: number;
  /**
   * BT-24 as the document states it, trimmed; empty when the element is
   * absent. Set by the readers so BR-01 can be judged: the JSON model always
   * has a profile, so the rule is only reachable from a document.
   */
  specificationIdentifier?: string;
  /**
   * BT-131 invoice line net amount, as stated on each line, in document order.
   * `undefined` where a line states none.
   *
   * ⚠ Until 0.4.0 the parsers recorded BT-131 as an `unmapped` "recomputed"
   * note and nothing compared it, so a document whose line total disagreed
   * with its own quantity × price — and with the BT-106 it was summed into —
   * validated `valid: true` with zero errors. KoSIT rejects that document
   * under BR-CO-10 and PEPPOL-EN16931-R120.
   */
  lineNetAmounts?: (number | undefined)[];
  /**
   * BG-23 VAT breakdown, as stated, in document order.
   *
   * ⚠ Same history as `lineNetAmounts`: BT-116 and BT-117 were noted and
   * discarded, so a corrupt VAT basis or VAT amount was reported as valid.
   * KoSIT rejects under BR-S-08 (and its per-category siblings) and BR-CO-14.
   */
  subtotals?: DeclaredTaxSubtotal[];
  /** BT-106 sum of invoice line net amounts. */
  lineExtensionAmount?: number;
  /** BT-107 sum of allowances on document level. */
  allowanceTotalAmount?: number;
  /** BT-108 sum of charges on document level. */
  chargeTotalAmount?: number;
  /** BT-109 invoice total amount without VAT. */
  taxExclusiveAmount?: number;
  /** BT-110 invoice total VAT amount. */
  taxAmount?: number;
  /** BT-112 invoice total amount with VAT. */
  taxInclusiveAmount?: number;
  /** BT-115 amount due for payment. */
  payableAmount?: number;
  /**
   * Document totals the source document was supposed to state and did not, one
   * entry per term. Written by `parseUbl` / `parseCiiInvoice`; never by a
   * caller building the model by hand.
   *
   * ⚠ Until 0.6.0 there was nowhere to record this, so the readers dropped the
   * value and the document validated `valid: true` with zero findings. A
   * `PayableAmount` that was absent, empty or written `12,34` simply did not
   * reach the model, and a rule cannot fire on a field that is not there —
   * while KoSIT rejected the same file, under BR-12/BR-13/BR-14/BR-15 for an
   * absent term and as an XML Schema datatype failure for text it could not
   * read as a decimal.
   *
   * An **omitted** field on the JSON model is not a defect and never becomes
   * one: omitting `payableAmount` means "compute it for me", which is what the
   * model is for. Only a reader that has seen a document can tell that apart
   * from "the document does not contain it".
   *
   * Because this type is public and the JSON endpoints pass on whatever was
   * posted, the rules read this array defensively: an entry that is not one of
   * the readers' own — not an object, no recognised `state`, no known `key` — is
   * ignored, as is a `defects` that is not an array, and a term listed twice is
   * reported once. Nothing here ever throws out of `validateInput`.
   */
  defects?: DeclaredTotalDefect[];
  /**
   * Monetary amounts the source document serialised with more than two decimal
   * places, in document order. See {@link OverPreciseAmount} for why a number
   * cannot answer this and the reader has to.
   *
   * Read as defensively as `defects`, and for the same reason: this type is
   * public and the JSON endpoints hand `validateInput` whatever was posted.
   */
  overPrecise?: OverPreciseAmount[];
}

/**
 * Which single document total a {@link DeclaredTotalDefect} is about.
 *
 * BT-111, BT-113 and BT-114 live on InvoiceInput. An unreadable amount
 * still needs a key so a reader can explain the defect. The narrower
 * DeclaredTotalFieldKey describes fields written directly to DeclaredTotals.
 */
export type DeclaredTotalKey =
  | "lineExtensionAmount"
  | "allowanceTotalAmount"
  | "chargeTotalAmount"
  | "taxExclusiveAmount"
  | "taxAmount"
  | "taxInclusiveAmount"
  | "payableAmount"
  | "taxAmountInAccountingCurrency"
  | "paidAmount"
  | "roundingAmount";

/**
 * Why a declared document total did not arrive as a number.
 *
 * The three states are three different mistakes, and the official validator
 * treats them as two different *steps*: `"absent"` reaches the schematron and
 * fails a BR-* presence rule, while `"empty"` and `"unreadable"` fail XML
 * Schema validation first (`cvc-datatype-valid.1.2.1`) and never get there.
 */
export type DeclaredTotalState = "absent" | "empty" | "unreadable";

/** One document total the source document failed to state readably. */
export interface DeclaredTotalDefect {
  /** Which total it is, as a key of {@link DeclaredTotals}. */
  key: DeclaredTotalKey;
  /** The business term, e.g. `"BT-115"`. */
  field: `BT-${number}`;
  state: DeclaredTotalState;
  /**
   * The text the element actually held, verbatim and truncated to 200
   * characters. Present only for `"unreadable"` — quoting it back is the whole
   * value of the finding, because `12,34` and `1.234,56` are the two ways this
   * happens and neither looks wrong to the person who wrote it.
   */
  text?: string;
  /** Where the value is in the document, or where it should have been. */
  xpath: string;
}

export interface PaymentInstructions {
  /** BT-81 UNTDID 4461 payment means code, e.g. "58" (SEPA credit transfer). */
  meansCode: string;
  /** BT-82 payment means text. */
  meansName?: string;
  /** BT-84 payment account identifier (IBAN for credit transfer). BG-17. */
  iban?: string;
  /** BT-85 payment account name. BG-17. */
  accountName?: string;
  /** BT-86 payment service provider identifier (BIC). BG-17. */
  bic?: string;
  /** BT-83 remittance information / payment reference. */
  remittanceInformation?: string;
  /** BG-18 payment card information. Obliged by BT-81 = 48, 54 or 55. */
  card?: PaymentCard;
  /** BG-19 direct debit information. Obliged by BT-81 = 59. */
  directDebit?: DirectDebit;
}

/** BG-18 payment card information. */
export interface PaymentCard {
  /**
   * BT-87 payment card primary account number.
   *
   * BR-51 caps this at ten characters. CII rejects longer values and UBL
   * warns. Use only the last four digits. Never include a full card number.
   */
  primaryAccountNumber: string;
  /** BT-88 payment card holder name. */
  holderName?: string;
}

/** BG-19 direct debit information. */
export interface DirectDebit {
  /** BT-89 mandate reference identifier. */
  mandateReference?: string;
  /**
   * BT-90 bank assigned creditor identifier (the SEPA Gläubiger-ID).
   *
   * Emitted as the seller's `cac:PartyIdentification/cbc:ID` with
   * `schemeID="SEPA"`, which is where EN 16931's UBL binding puts it and where
   * BR-DE-30 looks for it.
   */
  creditorIdentifier?: string;
  /** BT-91 debited account identifier (the payer's IBAN). Required by BR-DE-31. */
  debitedAccount?: string;
}

export interface Party {
  /** BT-27 (seller) / BT-44 (buyer). The party's name. */
  name: string;
  /** BT-31 (seller) / BT-48 (buyer). VAT identifier, with its country prefix. Example: `"DE123456789"`. */
  vatId?: string;
  /** BT-32 seller tax registration identifier (e.g. German Steuernummer). */
  taxRegistrationId?: string;
  /** BT-30 / BT-47 legal registration identifier (e.g. HRB number). */
  legalRegistrationId?: string;
  /** BT-30-1 / BT-47-1 ISO 6523 ICD scheme for the legal registration identifier. */
  legalRegistrationSchemeId?: string;
  /**
   * BT-29 seller identifier / BT-46 buyer identifier, with its BT-29-1 /
   * BT-46-1 ISO 6523 ICD scheme. A machine-resolvable handle for the party —
   * a GLN, a DUNS number, a national organisation number.
   */
  identifier?: { value: string; schemeId?: string };
  /** BT-33 seller additional legal information (Rechtsform, share capital, …). */
  additionalLegalInformation?: string;
  /** BT-28 / BT-45 trading name, when the party trades under a name other than its legal one. */
  tradingName?: string;
  /** BT-27 / BT-44 registered legal name, when it differs from the trading name. */
  legalName?: string;
  address: PostalAddress;
  /** BT-34/BT-49 electronic address (Peppol participant ID) with scheme. */
  electronicAddress?: { schemeId: string; value: string };
  /** BG-6 / BG-9 contact. BR-DE-2/5/6/7 make all three seller fields mandatory. */
  contact?: {
    /** BT-41 / BT-56 contact point name. */
    name?: string;
    /** BT-43 (seller) / BT-58 (buyer). Contact email address. */
    email?: string;
    /** BT-42 (seller) / BT-57 (buyer). Contact telephone number. */
    phone?: string;
  };
}

export interface InvoiceLine {
  /** BT-126. The line's identifier, unique within the invoice. Example: `"1"`. */
  id: string;
  /** BT-153. The item name. A longer text goes in `longDescription` (BT-154). */
  description: string;
  /** BT-154 item description, when it should differ from the item name (BT-153). */
  longDescription?: string;
  /** BT-129. The invoiced quantity, in `unitCode` units. Example: `10`. */
  quantity: number;
  /** BT-130. UN/ECE Recommendation 20 unit code. Examples: `"C62"` (one), `"HUR"` (hour), `"DAY"`. `UNIT_CODES` lists the accepted values. */
  unitCode: string;
  /** BT-146. Net price per unit (per `baseQuantity` units, when set), before VAT. Example: `150`. */
  unitPrice: number;
  /** BT-148 item gross price, before the BT-147 price discount. */
  grossUnitPrice?: number;
  /** BT-147 item price discount — the difference between BT-148 and BT-146. */
  priceDiscount?: number;
  /** BT-149 item price base quantity. Defaults to 1. */
  baseQuantity?: number;
  /** BT-151. VAT category code: `"S"` standard or reduced rate, `"Z"` zero rated, `"E"` exempt, `"AE"` reverse charge, `"K"` intra-community supply, `"G"` export, `"O"` not subject to VAT, `"L"` IGIC, `"M"` IPSI. */
  vatCategory: VatCategory;
  /** BT-152. The VAT rate as a percentage, not a fraction: `19` for 19%. Omit it for category O; for Z, E, AE, K and G it is 0, or omitted. */
  vatRate?: number;
  /**
   * What happened on this line, instead of its code: the engine fills
   * `vatCategory`, the rate (except for `"domestic"`, whose rate you give in
   * `vatRate`) and the exemption reason from it. Overrides the invoice's
   * `vatScenario`. See {@link VatScenario}; stating a `vatCategory` that
   * disagrees with it is the fatal `ATW-VAT-SCENARIO-CONFLICT`.
   */
  vatScenario?: VatScenario;
  /** BT-127 line note. */
  note?: string;
  /** BT-128 line object identifier, with its BT-128-1 UNTDID 1153 scheme. */
  objectIdentifier?: { value: string; schemeId?: string };
  /** BT-133 line buyer accounting reference. */
  buyerAccountingReference?: string;
  /** BG-26 invoice line period. */
  period?: InvoicingPeriod;
  /** BT-132 referenced purchase order line reference. */
  orderLineReference?: string;
  /** BG-27 line allowances — discounts on this line only. */
  allowances?: LineAllowanceCharge[];
  /** BG-28 line charges — surcharges on this line only. */
  charges?: LineAllowanceCharge[];
  /** BT-155 item seller's identifier. */
  sellerItemId?: string;
  /** BT-156 item buyer's identifier. */
  buyerItemId?: string;
  /** BT-157 item standard identifier (GTIN and friends), with its BT-157-1 ISO 6523 ICD scheme. */
  standardItemId?: { value: string; schemeId?: string };
  /**
   * BT-158 item classification identifiers, each with its BT-158-1 UNTDID 7143
   * scheme and optional BT-158-2 version.
   */
  itemClassifications?: ItemClassification[];
  /** BT-159 item country of origin, ISO 3166-1 alpha-2. */
  originCountryCode?: string;
  /** BG-32 item attributes — name/value pairs describing the item. */
  itemAttributes?: ItemAttribute[];
}

/** BT-158 item classification identifier. */
export interface ItemClassification {
  /** BT-158 the classification code itself. */
  code: string;
  /** BT-158-1 the scheme it is drawn from (UNTDID 7143), e.g. "TST" or "SRV". */
  schemeId: string;
  /** BT-158-2 the version of that scheme. */
  schemeVersion?: string;
}

/** BG-32 item attribute. Both halves are mandatory once the group exists (BR-54). */
export interface ItemAttribute {
  /** BT-160 item attribute name. */
  name: string;
  /** BT-161 item attribute value. */
  value: string;
}

/**
 * UNCL5305 subset used by EN 16931 (BT-151).
 *
 * Italian split payment (B) has its own BR-B-01 and BR-B-02 checks.
 * `L` and `M` are the regional Spanish categories, and they behave exactly like
 * `S`: a real, positive rate, a repeatable breakdown group, no exemption
 * reason. What differs is the tax they name — IGIC in the Canary Islands and
 * IPSI in Ceuta and Melilla are not VAT, they are separate indirect taxes that
 * apply *because* those territories sit outside the EU VAT area. An invoice
 * that uses `S` for a Canarian supply claims to have charged VAT that does not
 * exist there.
 */
export type VatCategory =
  | "B" // Italian split payment
  | "S" // standard rate
  | "Z" // zero-rated
  | "E" // exempt
  | "AE" // reverse charge
  | "K" // intra-community supply
  | "G" // export outside EU
  | "O" // not subject to VAT
  | "L" // IGIC, Canary Islands (BR-AF-* family)
  | "M"; // IPSI, Ceuta and Melilla (BR-AG-* family)

/**
 * What happened, in business terms. The engine derives the VAT category
 * (BT-151), the rate (BT-152) and the exemption reason (BT-120 text, BT-121
 * VATEX code) from it: see `applyVatScenarios`.
 *
 * - `"domestic"`: a taxed supply inside the seller's own country. Category
 *   `S`, at the rate you state in `vatRate`; a rate is never guessed.
 * - `"intra-eu-goods"`: goods sent to a VAT-registered business in another EU
 *   member state. Category `K`, rate 0, `VATEX-EU-IC`. Needs both parties'
 *   VAT identifiers, the deliver-to country and a delivery date or invoicing
 *   period.
 * - `"intra-eu-services"`: a service to a business in another member state,
 *   which accounts for the VAT itself (reverse charge). Category `AE`, rate 0,
 *   `VATEX-EU-AE`. Needs both parties' VAT identifiers.
 * - `"export"`: goods leaving the EU. Category `G`, rate 0, `VATEX-EU-G`.
 *   Needs the seller's VAT identifier.
 * - `"small-business-exemption"`: the seller's small-business exemption,
 *   Germany's § 19 UStG or France's franchise en base (article 293 B du CGI).
 *   Category `E`, rate 0, with the wording each country prescribes, and
 *   `VATEX-FR-FRANCHISE` in France. A seller elsewhere is refused with
 *   `ATW-VAT-SCENARIO-UNSUPPORTED`.
 *
 * The exemption text is written in German when the seller's country (BT-40) is
 * DE or AT, in French when it is FR, and in English otherwise.
 */
export type VatScenario =
  | "domestic"
  | "intra-eu-goods"
  | "intra-eu-services"
  | "export"
  | "small-business-exemption";

/**
 * An invoice line stated as business facts: an {@link InvoiceLine} whose
 * `vatCategory` may be left out when a `vatScenario`, the line's own or the
 * invoice's, supplies it.
 */
export interface InvoiceLineFacts extends Omit<InvoiceLine, "vatCategory"> {
  /**
   * BT-151. Optional here: left out, it comes from the line's `vatScenario` or
   * the invoice's. Stated, it wins over an inherited scenario, and it must
   * agree with the line's own.
   */
  vatCategory?: VatCategory;
}

/**
 * A document level allowance (BG-20) or charge (BG-21) stated as business
 * facts: its `vatCategory` may be left out when a `vatScenario`, its own or the
 * invoice's, supplies it.
 */
export interface DocumentAllowanceChargeFacts
  extends Omit<DocumentAllowanceCharge, "vatCategory"> {
  /**
   * BT-95 / BT-102. Optional here: left out, it comes from the entry's
   * `vatScenario` or the invoice's. Stated, it wins over an inherited
   * scenario, and it must agree with the entry's own.
   */
  vatCategory?: VatCategory;
}

/**
 * Payment instructions (BG-16) whose means code may be left out when the
 * account says what it is: see {@link PaymentInstructionsFacts.meansCode}.
 */
export interface PaymentInstructionsFacts extends Omit<PaymentInstructions, "meansCode"> {
  /**
   * BT-81 UNTDID 4461 payment means code. Optional here. Left out, it is
   * inferred: `"59"` (SEPA direct debit) when `directDebit.mandateReference`
   * is given and the invoice is in euro, `"49"` (direct debit) for a mandate
   * in another currency; otherwise, with an `iban`, `"58"` (SEPA credit
   * transfer) when the currency is EUR and the IBAN's country is in the SEPA
   * scheme, and `"30"` (credit transfer) when not. A stated code, even an
   * empty one, is never replaced.
   */
  meansCode?: string;
}

/**
 * An {@link InvoiceInput} in which the codes the engine can derive from
 * business facts may be left out: a line's or an allowance's VAT category
 * when a `vatScenario` supplies it, and the payment means code when the
 * payment account implies it.
 *
 * `validateInput`, `generateXRechnungUBL` and `generateCii` accept it and
 * fill the codes in first, exactly as `applyDefaults` does, which returns the
 * explicit `InvoiceInput` together with a note of everything it filled.
 * Functions that take only `InvoiceInput`, such as `computeTotals`, want that
 * explicit form.
 */
export interface InvoiceFacts
  extends Omit<InvoiceInput, "lines" | "allowances" | "charges" | "payment"> {
  /** BG-25. The invoice lines; at least one (BR-16). Each needs a `vatCategory`, a `vatScenario`, or the invoice's `vatScenario`. */
  lines: InvoiceLineFacts[];
  /** BG-20 document level allowances, each with a `vatCategory` or a `vatScenario` (its own or the invoice's). */
  allowances?: DocumentAllowanceChargeFacts[];
  /** BG-21 document level charges, each with a `vatCategory` or a `vatScenario` (its own or the invoice's). */
  charges?: DocumentAllowanceChargeFacts[];
  /** BG-16 payment instructions. The means code may be left out when the account implies it. */
  payment?: PaymentInstructionsFacts;
}

/** What `createCreditNote` needs besides the invoice being credited. */
export interface CreditNoteOptions {
  /** BT-1 of the credit note: its own number, from your sequence. Example: `"2026-G00021"`. */
  invoiceNumber: string;
  /** BT-2 of the credit note, `"YYYY-MM-DD"`. Example: `"2026-09-01"`. */
  issueDate: string;
  /**
   * The line identifiers (BT-126) of the original's lines to credit, in any
   * order. Left out, every line is credited. Each credited line keeps its
   * identifier, quantity, price and line allowances and charges, so the buyer
   * can match it to the line it reverses.
   */
  lines?: string[];
  /** Why the invoice is credited, written as the credit note's note (BT-22). Example: `"Leistung nicht erbracht."`. */
  reason?: string;
}

/**
 * What `applyVatScenarios` and `applyDefaults` return: the explicit invoice,
 * and what was filled in to make it.
 */
export interface AppliedDefaults {
  /**
   * The explicit form: every code the facts stand for filled in, and no
   * `vatScenario` left. The input object itself when there was nothing to
   * fill. Facts that were missing stay missing: `validateInput` reports them.
   */
  invoice: InvoiceInput;
  /**
   * One `information` finding per thing that was filled in, saying what and
   * why. `validateInput` returns the same notes in `information`.
   */
  notes: TeachingError[];
}

/** One VAT breakdown group (BG-23) as computed from the lines. */
export interface TaxSubtotal {
  /** BT-118. The VAT category code of this group. */
  category: VatCategory;
  /** BT-119. Absent for category O, which must not carry a rate (BR-O-05). */
  rate?: number;
  /** BT-116. The taxable amount of this group. */
  taxableAmount: number;
  /** BT-117. VAT amount of this group. */
  taxAmount: number;
  /** BT-120 exemption reason text, for the categories that require one. */
  exemptionReason?: string;
  /** BT-121 exemption reason code (CEF VATEX list). */
  exemptionReasonCode?: string;
}

/** Computed document totals (BG-22), all rounded to 2 decimals. */
export interface InvoiceTotals {
  /** Per-line net amounts (BT-131) in line order, each rounded to 2 decimals. */
  lineNetAmounts: number[];
  /** BT-106. Sum of the line net amounts. */
  lineExtensionAmount: number;
  /** BT-107 sum of document level allowance amounts. Zero when there are none. */
  allowanceTotalAmount: number;
  /** BT-108 sum of document level charge amounts. Zero when there are none. */
  chargeTotalAmount: number;
  /** BT-109. Invoice total without VAT. */
  taxExclusiveAmount: number;
  /** BT-110. Total VAT amount of the invoice. */
  taxAmount: number;
  /** BT-112. Invoice total with VAT. */
  taxInclusiveAmount: number;
  /** BT-113 paid amount, echoed from the input (0 when absent). */
  paidAmount: number;
  /** BT-114 rounding amount, echoed from the input (0 when absent). */
  roundingAmount: number;
  /** BT-115. Amount due for payment. */
  payableAmount: number;
  /** BG-23. The VAT breakdown: one group per VAT category and rate. */
  subtotals: TaxSubtotal[];
}
