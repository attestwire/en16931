/**
 * UBL 2.1 `Invoice` or `CreditNote` XML → the `InvoiceInput` model.
 *
 * The document type is detected from the root element, not asked for: hand this
 * function either document and it fills in the same semantic model, with BT-3
 * (`invoiceTypeCode`) set from whichever type-code element the document carries.
 * A credit note read here and regenerated comes back a credit note, because the
 * generator makes the same decision from the same field.
 *
 * This is the inverse of `generate.ts`, and only of `generate.ts`: it reads the
 * same elements, in the same bindings, and puts them back in the same fields.
 * Anything it meets that has no field is reported in `unmapped` rather than
 * dropped — silent data loss on a tax document is the worst failure this code
 * could have.
 *
 * It is a reader, not a validator and not an authority. Run `validateInput` on
 * the result to get findings; a document that parses here and validates there
 * can still be rejected by KoSIT or by a receiving platform.
 */

import { DEFAULT_INVOICE_TYPE_CODE } from "./document-type.js";
import { NOTE_SUBJECT_CODES_SET } from "./codelists/note-subject.js";
import {
  attr,
  firstChild,
  parseXml,
  ParseError,
  type XmlElement,
  type XmlLimits,
} from "./xml-parse.js";
import {
  decimalRejectionReason,
  parseXsDecimal,
  set,
  TreeReader,
  trimXmlSpace,
  type UnmappedElement,
} from "./xml-reader.js";
import {
  DECLARED_TOTAL_TERMS,
  noteLexicalPrecision,
  readDeclaredTotal,
  readDeclaredTotalValue,
  readSettlementAmounts,
  TAX_AMOUNT_ACCOUNTING_TERM,
  TAX_AMOUNT_TERM,
} from "./declared-totals.js";
import type {
  DeclaredTaxSubtotal,
  DeclaredTotalDefect,
  DeclaredTotals,
  DeliverToAddress,
  DocumentAllowanceCharge,
  InvoiceInput,
  InvoiceLine,
  InvoicingPeriod,
  ItemAttribute,
  ItemClassification,
  LineAllowanceCharge,
  OverPreciseAmount,
  Party,
  Payee,
  PaymentCard,
  PaymentInstructions,
  PostalAddress,
  PrecedingInvoiceReference,
  Profile,
  SupportingDocument,
  TaxRepresentative,
  VatCategory,
} from "./types.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const INVOICE_NS = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const CREDIT_NOTE_NS = "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";
const CII_NS = "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100";

/** The customization identifiers (BT-24) this parser recognises, per profile. */
const PROFILE_BY_CUSTOMIZATION_ID: Record<string, Profile> = {
  "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0":
    "xrechnung-ubl",
  "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0":
    "peppol-bis-3",
  "urn:cen.eu:en16931:2017": "en16931",
};

/**
 * BT-3 assumed for a `CreditNote` root that carries no `cbc:CreditNoteTypeCode`.
 * 381 = credit note (UNTDID 1001), the code the root element already asserts.
 */
const CREDIT_NOTE_DEFAULT_TYPE_CODE = "381";

/** UNTDID 1153 code that marks an AdditionalDocumentReference as BT-18. */
const INVOICED_OBJECT_CODE = "130";

/** Thrown when the document is neither a UBL 2.1 `Invoice` nor a `CreditNote`. */
export class UnsupportedSyntaxError extends ParseError {
  readonly rootElement: string;
  readonly rootNamespace: string;

  constructor(rootElement: string, rootNamespace: string, detail: string) {
    super(
      "unsupported_syntax",
      `parseUbl reads UBL 2.1 Invoice and CreditNote documents only. ${detail} ` +
        `The root element found was <${rootElement}> in the namespace ` +
        `"${rootNamespace || "(none)"}"; a UBL invoice has the root element Invoice in ` +
        `"${INVOICE_NS}", and a UBL credit note the root element CreditNote in ` +
        `"${CREDIT_NOTE_NS}". Parsing this document as one of those would produce an ` +
        `invoice object with almost every field missing, and a long list of findings ` +
        `that all point at the wrong problem, so this call refuses instead.`,
    );
    this.rootElement = rootElement;
    this.rootNamespace = rootNamespace;
  }
}

/**
 * Thrown when BT-3 says the document is a credit note.
 *
 * ⚠ **Nothing throws this any more.** Since 0.5.0 a UBL `CreditNote` is read
 * into the same `InvoiceInput` as an `Invoice`, with `invoiceTypeCode` carrying
 * the code the document states, so the refusal this class announced no longer
 * happens. It stays exported — and stays a `ParseError` with the same
 * `unsupported_document_type` code — because removing an exported symbol breaks
 * every `import` and every `instanceof` a caller has already written. A caller
 * branching on it will simply never take that branch.
 */
export class UnsupportedCreditNoteError extends ParseError {
  readonly invoiceTypeCode: string;

  constructor(invoiceTypeCode: string) {
    super(
      "unsupported_document_type",
      `This document carries the document type code (BT-3) "${invoiceTypeCode}". ` +
        `Credit notes are supported since 0.5.0 — parseUbl reads a ubl:CreditNote into ` +
        `the same model an ubl:Invoice produces — so nothing in this package raises ` +
        `this error.`,
    );
    this.invoiceTypeCode = invoiceTypeCode;
  }
}

export type { UnmappedElement } from "./xml-reader.js";

export interface ParsedInvoice {
  /** The invoice, ready for `validateInput`. */
  invoice: InvoiceInput;
  /** Everything in the document that did not reach `invoice`. Never silent. */
  unmapped: UnmappedElement[];
  /** BT-24 exactly as the document states it, before it was mapped to a profile. */
  customizationId?: string;
  /** BT-23 exactly as the document states it. Not part of the input model. */
  profileId?: string;
}

export interface ParseUblOptions extends Partial<XmlLimits> {}

// ---------------------------------------------------------------------------
// Bookkeeping: what was read, what was walked into, what is left over.
// ---------------------------------------------------------------------------

class Reader extends TreeReader {
  /** First `cbc:` child, marked as read. Returns its text verbatim. */
  cbc(parent: XmlElement, local: string): string | undefined {
    return this.leaf(parent, CBC, local);
  }

  /** First `cbc:` child element itself, marked as read — for attribute access. */
  cbcEl(parent: XmlElement, local: string): XmlElement | undefined {
    return this.leafEl(parent, CBC, local);
  }

  /** First `cac:` child, marked as walked into. */
  cac(parent: XmlElement, local: string): XmlElement | undefined {
    return this.group(parent, CAC, local);
  }

  /** Every `cac:` child with this name, each marked as walked into. */
  cacAll(parent: XmlElement, local: string): XmlElement[] {
    return this.groupAll(parent, CAC, local);
  }

  /** Every `cbc:` child with this name, each marked as read. */
  cbcAll(parent: XmlElement, local: string): XmlElement[] {
    return this.leafAll(parent, CBC, local);
  }

  /** A number, or `undefined` — an unreadable one is reported, never guessed. */
  num(parent: XmlElement, local: string): number | undefined {
    return this.number(parent, CBC, local);
  }
}

// ---------------------------------------------------------------------------
// Group readers
// ---------------------------------------------------------------------------

/** `cac:PostalAddress` / `cac:Address` → `PostalAddress`. */
function readAddress(r: Reader, el: XmlElement): PostalAddress {
  const addressLine = r.cac(el, "AddressLine");
  const address: PostalAddress = {
    city: r.cbc(el, "CityName") ?? "",
    postalCode: r.cbc(el, "PostalZone") ?? "",
    countryCode: "",
  };
  set(address, "line1", r.cbc(el, "StreetName"));
  set(address, "line2", r.cbc(el, "AdditionalStreetName"));
  set(address, "countrySubdivision", r.cbc(el, "CountrySubentity"));
  if (addressLine) set(address, "line3", r.cbc(addressLine, "Line"));
  const country = r.cac(el, "Country");
  if (country) address.countryCode = r.cbc(country, "IdentificationCode") ?? "";
  return address;
}

function readIdentifier(
  el: XmlElement | undefined,
): { value: string; schemeId?: string } | undefined {
  if (!el) return undefined;
  const identifier: { value: string; schemeId?: string } = { value: el.text };
  const schemeId = attr(el, "schemeID");
  if (schemeId !== undefined) identifier.schemeId = schemeId;
  return identifier;
}

/** `cac:Party` → `Party`. Returns the BT-90 SEPA identifier separately. */
function readParty(
  r: Reader,
  el: XmlElement,
): { party: Party; sepaCreditorIdentifier?: string } {
  const partyName = r.cac(el, "PartyName");
  const legalEntity = r.cac(el, "PartyLegalEntity");

  const tradingName = partyName ? r.cbc(partyName, "Name") : undefined;
  const registrationName = legalEntity
    ? r.cbc(legalEntity, "RegistrationName")
    : undefined;

  // BT-27/BT-44 is the registered legal name; BT-28/BT-45 is the trading name.
  // When the two agree the document has only one name, so `tradingName` stays
  // unset and the generator re-emits exactly what was read.
  //
  // ⚠ THERE IS NO FALLBACK FROM BT-28 TO BT-27, and there used to be
  // (`registrationName ?? tradingName ?? ""`). EN 16931's UBL binding maps
  // BT-27 to `cac:PartyLegalEntity/cbc:RegistrationName` and nothing else;
  // `cac:PartyName/cbc:Name` is BT-28, a different business term with a
  // different meaning — the name you trade under, which is not the name on the
  // register. Reading one as the other made a seller name appear where the
  // document stated none, so BR-06 (and BR-07 for the buyer) could not fire.
  //
  // Found by the benchmark, 2026-08-16:
  // peppol-examples/GR/GR-base-example-TaxRepresentative.xml carries a
  // `cac:PartyName` and no `cac:PartyLegalEntity` at all. The Peppol
  // schematron raises BR-06 on it; we passed it silently, which is the worst
  // shape of defect this engine can have — an invoice we call valid and the
  // receiving portal rejects.
  //
  // Nothing is lost from the model: the trading name still lands in
  // `tradingName`, so a parse → generate round trip re-emits the same
  // `cac:PartyName` it read.
  const name = registrationName ?? "";

  const party: Party = { name, address: { city: "", postalCode: "", countryCode: "" } };
  if (tradingName !== undefined && tradingName !== name) {
    party.tradingName = tradingName;
  }

  const endpoint = r.cbcEl(el, "EndpointID");
  if (endpoint) {
    party.electronicAddress = {
      schemeId: attr(endpoint, "schemeID") ?? "",
      value: endpoint.text,
    };
  }

  let sepaCreditorIdentifier: string | undefined;
  for (const identification of r.cacAll(el, "PartyIdentification")) {
    const idEl = r.cbcEl(identification, "ID");
    if (!idEl) continue;
    // BT-90: EN 16931's UBL binding puts the SEPA creditor identifier on the
    // seller party, told apart from BT-29 only by schemeID="SEPA".
    if (attr(idEl, "schemeID") === "SEPA") {
      sepaCreditorIdentifier = idEl.text;
      continue;
    }
    if (party.identifier === undefined) {
      party.identifier = readIdentifier(idEl);
    } else {
      r.note(
        identification,
        "unknown",
        "The input model carries one party identifier (BT-29 / BT-46); this further " +
          "cac:PartyIdentification was not carried over.",
      );
    }
  }

  const postal = r.cac(el, "PostalAddress");
  // No PostalAddress is no address, not a blank one: BR-08 / BR-10 report the
  // missing group. The blank default made them unreachable from XML, and the
  // document got BR-09 (country code) where KoSIT reports BR-08 (2026-09-23).
  if (postal) party.address = readAddress(r, postal);
  else delete (party as { address?: unknown }).address;

  for (const taxScheme of r.cacAll(el, "PartyTaxScheme")) {
    const companyId = r.cbc(taxScheme, "CompanyID");
    const scheme = r.cac(taxScheme, "TaxScheme");
    const schemeId = scheme ? r.cbc(scheme, "ID") : undefined;
    // The UBL VAT binding compares normalize-space(upper-case(ID)).
    const normalized = schemeId?.replace(/[ \t\n\r]+/g, " ").replace(/^ | $/g, "").toUpperCase();
    if (normalized === "VAT") {
      set(party, "vatId", companyId);
    } else if (normalized === "FC") {
      set(party, "taxRegistrationId", companyId);
    } else {
      r.note(
        taxScheme,
        "unknown",
        `The input model holds a VAT registration (tax scheme "VAT") and a national ` +
          `tax registration (tax scheme "FC"). The scheme here is ` +
          `"${schemeId ?? "(absent)"}", which has no field.`,
      );
    }
  }

  if (legalEntity) {
    const companyId = r.cbcEl(legalEntity, "CompanyID");
    if (companyId) {
      party.legalRegistrationId = companyId.text;
      set(party, "legalRegistrationSchemeId", attr(companyId, "schemeID"));
    }
    set(party, "additionalLegalInformation", r.cbc(legalEntity, "CompanyLegalForm"));
  }

  const contact = r.cac(el, "Contact");
  if (contact) {
    const value: NonNullable<Party["contact"]> = {};
    set(value, "name", r.cbc(contact, "Name"));
    set(value, "phone", r.cbc(contact, "Telephone"));
    set(value, "email", r.cbc(contact, "ElectronicMail"));
    party.contact = value;
  }

  const result: { party: Party; sepaCreditorIdentifier?: string } = { party };
  if (sepaCreditorIdentifier !== undefined) {
    result.sepaCreditorIdentifier = sepaCreditorIdentifier;
  }
  return result;
}

function readPeriod(r: Reader, el: XmlElement, profile: Profile): InvoicingPeriod {
  const period: InvoicingPeriod = {};
  // xs:date collapses XML whitespace. Peppol F001 also counts the raw
  // characters, so retain its lexical form for the length check.
  const date = (name: string) => {
    const raw = r.cbc(el, name);
    return raw === undefined || profile === "peppol-bis-3" ? raw : trimXmlSpace(raw);
  };
  set(period, "startDate", date("StartDate"));
  set(period, "endDate", date("EndDate"));
  set(period, "descriptionCode", r.cbc(el, "DescriptionCode"));
  return period;
}


/**
 * A VAT category code (BT-95, BT-102, BT-118, BT-151) as the UBL schematron
 * reads it: every one of its tests is on `normalize-space(cbc:ID)`, so
 * "<cbc:ID> S </cbc:ID>" is category S there. One helper for every place the
 * reader takes a category, because trimming only the breakdown's codes (and
 * not the lines') made a consistently padded document that KoSIT accepts fail
 * BR-S-08 here (review, 2026-09-23). The CII schematron compares
 * ram:CategoryCode literally, so parse-cii.ts does not trim.
 */
function categoryCode(r: Reader, taxCategory: XmlElement): VatCategory {
  return (r.cbc(taxCategory, "ID") ?? "").replace(/\s+/g, " ").trim() as VatCategory;
}

function readDocumentAllowanceCharge(
  r: Reader,
  el: XmlElement,
): DocumentAllowanceCharge {
  const taxCategory = r.cac(el, "TaxCategory");
  const entry: DocumentAllowanceCharge = {
    amount: r.num(el, "Amount") ?? 0,
    vatCategory: taxCategory ? categoryCode(r, taxCategory) : ("" as VatCategory),
  };
  set(entry, "baseAmount", r.num(el, "BaseAmount"));
  set(entry, "percentage", r.num(el, "MultiplierFactorNumeric"));
  set(entry, "reason", r.cbc(el, "AllowanceChargeReason"));
  set(entry, "reasonCode", r.cbc(el, "AllowanceChargeReasonCode"));
  if (taxCategory) {
    set(entry, "vatRate", r.num(taxCategory, "Percent"));
    const scheme = r.cac(taxCategory, "TaxScheme");
    if (scheme) r.cbc(scheme, "ID");
  }
  return entry;
}

function readLineAllowanceCharge(r: Reader, el: XmlElement): LineAllowanceCharge {
  const entry: LineAllowanceCharge = { amount: r.num(el, "Amount") ?? 0 };
  set(entry, "baseAmount", r.num(el, "BaseAmount"));
  set(entry, "percentage", r.num(el, "MultiplierFactorNumeric"));
  set(entry, "reason", r.cbc(el, "AllowanceChargeReason"));
  set(entry, "reasonCode", r.cbc(el, "AllowanceChargeReasonCode"));
  return entry;
}

/** `cbc:ChargeIndicator` — the schematron matches `true()`, and so do we. */
function isCharge(r: Reader, el: XmlElement): boolean {
  return (r.cbc(el, "ChargeIndicator") ?? "").trim().toLowerCase() === "true";
}

/** A line, plus the BT-131 the document states for it (finding 9). */
interface ReadLineResult {
  line: InvoiceLine;
  declaredNetAmount?: number;
  /** BT-131 exactly as the line writes it, for BR-DEC-23. See `OverPreciseAmount`. */
  declaredNetLexical?: { lexical: string; xpath: string };
}

function readLine(
  r: Reader,
  el: XmlElement,
  quantityElement: string,
  profile: Profile,
): ReadLineResult {
  // BT-129 is cbc:InvoicedQuantity on an invoice line and cbc:CreditedQuantity
  // on a credit-note line. Reading the wrong one would leave the quantity at 0
  // and the unit code (BT-130) empty, and the caller would then be told the line
  // has no unit of measure — a finding about the reader, not about the document.
  const quantity = r.cbcEl(el, quantityElement);
  const item = r.cac(el, "Item");
  const price = r.cac(el, "Price");

  // BT-129 is an xs:decimal, so it is measured against that lexical space and
  // not handed to Number(): `1e2` is 100 to JavaScript and not a quantity to
  // XML Schema, and reading it would price a line off a value the official
  // validator rejects outright (cvc-datatype-valid.1.2.1). The quantity still
  // falls back to 0 and the reason is still noted — this only widens what
  // counts as unreadable.
  const quantityValue = quantity
    ? parseXsDecimal(quantity.text.trim())
    : undefined;
  if (quantity && quantityValue === undefined) {
    r.note(
      quantity,
      "unknown",
      `${decimalRejectionReason(quantity.text.trim())} The quantity was left unset, so BR-22 reports it.`,
    );
  }

  const line: InvoiceLine = {
    id: r.cbc(el, "ID") ?? "",
    description: "",
    // Absent or unreadable is left unset, not read as 0: a 0 made BR-22
    // unreachable from XML, and the document passed where the official
    // validators reject it (differential test, 2026-09-23). BR-22 reports it.
    quantity: quantityValue as number,
    unitCode: quantity ? (attr(quantity, "unitCode") ?? "") : "",
    unitPrice: undefined as unknown as number, // set from the price element, or BR-26 reports it
    vatCategory: "" as VatCategory,
  };

  // BT-131 is derived from quantity, price and the line allowances and charges,
  // so it has no field on InvoiceLine — but the figure the document *states*
  // is kept, in declaredTotals.lineNetAmounts, and compared against the derived
  // one. Recording it as an unmapped "recomputed" note and discarding it (which
  // is what happened until 0.4.0) meant a line whose stated total disagreed
  // with its own arithmetic validated with zero errors, while KoSIT rejected
  // the same document under BR-CO-10 and PEPPOL-EN16931-R120.
  const declaredNet = r.numberAt(el, CBC, "LineExtensionAmount");
  const declaredNetAmount = declaredNet?.value;

  set(line, "note", r.cbc(el, "Note"));
  set(line, "buyerAccountingReference", r.cbc(el, "AccountingCost"));

  const period = r.cac(el, "InvoicePeriod");
  if (period) line.period = readPeriod(r, period, profile);

  const orderLine = r.cac(el, "OrderLineReference");
  if (orderLine) set(line, "orderLineReference", r.cbc(orderLine, "LineID"));

  const documentReference = r.cac(el, "DocumentReference");
  if (documentReference) {
    r.cbc(documentReference, "DocumentTypeCode");
    const identifier = readIdentifier(r.cbcEl(documentReference, "ID"));
    if (identifier) line.objectIdentifier = identifier;
  }

  const allowances: LineAllowanceCharge[] = [];
  const charges: LineAllowanceCharge[] = [];
  for (const entry of r.cacAll(el, "AllowanceCharge")) {
    const charge = isCharge(r, entry);
    (charge ? charges : allowances).push(readLineAllowanceCharge(r, entry));
  }
  if (allowances.length > 0) line.allowances = allowances;
  if (charges.length > 0) line.charges = charges;

  if (item) {
    line.description = r.cbc(item, "Name") ?? "";
    set(line, "longDescription", r.cbc(item, "Description"));

    const buyerItem = r.cac(item, "BuyersItemIdentification");
    if (buyerItem) set(line, "buyerItemId", r.cbc(buyerItem, "ID"));
    const sellerItem = r.cac(item, "SellersItemIdentification");
    if (sellerItem) set(line, "sellerItemId", r.cbc(sellerItem, "ID"));
    const standardItem = r.cac(item, "StandardItemIdentification");
    if (standardItem) {
      const identifier = readIdentifier(r.cbcEl(standardItem, "ID"));
      if (identifier) line.standardItemId = identifier;
    }
    const origin = r.cac(item, "OriginCountry");
    if (origin) set(line, "originCountryCode", r.cbc(origin, "IdentificationCode"));

    const classifications: ItemClassification[] = [];
    for (const group of r.cacAll(item, "CommodityClassification")) {
      const code = r.cbcEl(group, "ItemClassificationCode");
      if (!code) continue;
      const classification: ItemClassification = {
        code: code.text,
        schemeId: attr(code, "listID") ?? "",
      };
      const version = attr(code, "listVersionID");
      if (version !== undefined) classification.schemeVersion = version;
      classifications.push(classification);
    }
    if (classifications.length > 0) line.itemClassifications = classifications;

    const taxCategory = r.cac(item, "ClassifiedTaxCategory");
    if (taxCategory) {
      line.vatCategory = categoryCode(r, taxCategory);
      set(line, "vatRate", r.num(taxCategory, "Percent"));
      const scheme = r.cac(taxCategory, "TaxScheme");
      if (scheme) r.cbc(scheme, "ID");
    }

    const attributes: ItemAttribute[] = [];
    for (const group of r.cacAll(item, "AdditionalItemProperty")) {
      attributes.push({
        name: r.cbc(group, "Name") ?? "",
        value: r.cbc(group, "Value") ?? "",
      });
    }
    if (attributes.length > 0) line.itemAttributes = attributes;
  }

  if (price) {
    line.unitPrice = r.num(price, "PriceAmount") as number; // absent: BR-26 reports it, see quantity
    set(line, "baseQuantity", r.num(price, "BaseQuantity"));
    // BT-147/BT-148: a gross price with a discount hangs off cac:Price as an
    // allowance, never as a second price element.
    const priceAllowance = r.cac(price, "AllowanceCharge");
    if (priceAllowance) {
      isCharge(r, priceAllowance);
      set(line, "grossUnitPrice", r.num(priceAllowance, "BaseAmount"));
      set(line, "priceDiscount", r.num(priceAllowance, "Amount"));
    }
  }

  const result: ReadLineResult = { line };
  if (declaredNetAmount !== undefined) result.declaredNetAmount = declaredNetAmount;
  if (declaredNet) {
    result.declaredNetLexical = {
      lexical: declaredNet.lexical,
      xpath: declaredNet.xpath,
    };
  }
  return result;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Read a UBL 2.1 `Invoice` **or** `CreditNote` document into the `InvoiceInput`
 * model.
 *
 * ```ts
 * const { invoice, unmapped } = parseUbl(xmlString);
 * const findings = validateInput(invoice);
 * ```
 *
 * The document type is detected from the root element and reported back in
 * `invoice.invoiceTypeCode` (BT-3) — read from `cbc:InvoiceTypeCode` or from
 * `cbc:CreditNoteTypeCode`, whichever the document carries. Feed the result
 * straight back to `generateXRechnungUBL` and the same document type comes out,
 * because the generator branches on the same field.
 *
 * @throws {XmlSecurityError} DOCTYPE present, a custom entity, or the document
 *   is over the size, depth or element limits.
 * @throws {XmlSyntaxError} the document is not well-formed, or uses a
 *   construct outside the accepted subset (mixed content, for instance).
 * @throws {UnsupportedSyntaxError} the root element is neither a UBL `Invoice`
 *   nor a UBL `CreditNote` — a CII document, or something else entirely.
 *
 * All three extend `ParseError` and carry a stable `code`.
 */
export function parseUbl(
  xml: string,
  options: ParseUblOptions = {},
): ParsedInvoice {
  return parseUblTree(parseXml(xml, options));
}

/**
 * The same reader over a tree that is already parsed. Internal: `validate`
 * parses once and keeps the tree to locate findings in, rather than handing
 * the text to the reader and parsing it a second time.
 */
export function parseUblTree(root: XmlElement): ParsedInvoice {

  if (root.namespace === CII_NS || root.local === "CrossIndustryInvoice") {
    throw new UnsupportedSyntaxError(
      root.qname,
      root.namespace,
      "This is a CII (UN/CEFACT Cross Industry Invoice) document — the syntax used by " +
        "ZUGFeRD, Factur-X and XRechnung CII. It shares no element names with UBL. " +
        "Read it with parseCiiInvoice instead.",
    );
  }
  const creditNote =
    root.namespace === CREDIT_NOTE_NS && root.local === "CreditNote";
  if (!creditNote && (root.namespace !== INVOICE_NS || root.local !== "Invoice")) {
    throw new UnsupportedSyntaxError(
      root.qname,
      root.namespace,
      "The document is not a UBL invoice or credit note.",
    );
  }

  // A UBL root with children, none of which are UBL.
  //
  // Every child of a UBL 2.1 Invoice or CreditNote is in the cbc: or cac:
  // namespace — there is no third option in the schema. A root that says
  // "Invoice" over content in some other vocabulary is not a UBL invoice that
  // is missing terms; it is a different document wearing a UBL root element,
  // and the commonest real case is a CII payload whose root was renamed
  // (benchmark corpus: adversarial/adv-cii-in-ubl-clothing.xml, well-formed
  // XML that defeats any router keying off the root name alone).
  //
  // Reading it anyway produced thirteen findings — BR-02, BR-03, BR-05, BR-06,
  // BR-07, BR-09, BR-11 … — every one of them saying a mandatory term was
  // missing, and every one of them pointing at the wrong problem. That is
  // exactly the failure `UnsupportedSyntaxError`'s own message describes, so it
  // is the answer here too.
  //
  // A root with NO children at all is deliberately not caught: an empty
  // <Invoice/> is a UBL invoice that states nothing, and BR-02..BR-15 saying so
  // one term at a time is the useful answer for it.
  if (
    root.children.length > 0 &&
    !root.children.some((child) => child.namespace === CBC || child.namespace === CAC)
  ) {
    const seen = [...new Set(root.children.map((child) => child.namespace))]
      .filter(Boolean)
      .slice(0, 3);
    throw new UnsupportedSyntaxError(
      root.qname,
      root.namespace,
      `The root element names a UBL document, but nothing inside it is UBL: none of its ` +
        `${root.children.length} child element(s) are in the UBL CommonBasicComponents or ` +
        `CommonAggregateComponents namespace${
          seen.length > 0 ? `, which is where every child of a UBL invoice lives. Found instead: ${seen.map((ns) => `"${ns}"`).join(", ")}.` : "."
        } A document whose root has been renamed over another syntax's content reads as an ` +
        `invoice with every mandatory term missing, and the resulting findings all point at ` +
        `the wrong problem.`,
    );
  }

  const r = new Reader();
  r.enter(root);

  // BT-3 sits in a different element on each document, and the default only
  // applies to an invoice: a CreditNote with no cbc:CreditNoteTypeCode is a
  // document that failed its own schema (the element is mandatory there), and
  // defaulting it to "380" would turn it back into an invoice on the way out.
  // "381" is the honest default for a document whose root says credit note.
  const typeCode = (
    creditNote
      ? (r.cbc(root, "CreditNoteTypeCode") ?? CREDIT_NOTE_DEFAULT_TYPE_CODE)
      : (r.cbc(root, "InvoiceTypeCode") ?? DEFAULT_INVOICE_TYPE_CODE)
  ).trim();

  const customizationId = r.cbc(root, "CustomizationID");
  const profileId = r.cbc(root, "ProfileID");
  const profile = profileFor(customizationId, r, root);

  const invoice: InvoiceInput = {
    profile,
    invoiceNumber: r.cbc(root, "ID") ?? "",
    issueDate: r.cbc(root, "IssueDate")?.trim() ?? "",
    currency: (r.cbc(root, "DocumentCurrencyCode") ?? "").toUpperCase(),
    invoiceTypeCode: typeCode,
    seller: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
    buyer: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
    lines: [],
  };

  // BT-9. `cbc:DueDate` on an invoice; a credit note has no such element and
  // carries it as `cac:PaymentMeans/cbc:PaymentDueDate` instead, which is read
  // with the rest of the payment instructions below.
  if (!creditNote) set(invoice, "dueDate", r.cbc(root, "DueDate"));
  set(invoice, "taxPointDate", r.cbc(root, "TaxPointDate"));
  set(invoice, "buyerAccountingReference", r.cbc(root, "AccountingCost"));
  set(invoice, "buyerReference", r.cbc(root, "BuyerReference"));

  const taxCurrency = r.cbc(root, "TaxCurrencyCode");
  if (taxCurrency !== undefined) invoice.vatAccountingCurrency = taxCurrency.toUpperCase();

  // BT-21 has no element of its own: EN 16931's UBL binding writes the note
  // subject code into the note as "#CODE#text".
  const notes = r.cbcAll(root, "Note");
  if (notes.length > 0) {
    const raw = notes[0]!.text;
    const match = /^#([^#]{1,4})#([\s\S]*)$/.exec(raw);
    if (match && NOTE_SUBJECT_CODES_SET.has(match[1]!)) {
      invoice.noteSubjectCode = match[1]!;
      invoice.note = match[2]!;
    } else {
      invoice.note = raw;
    }
    for (const extra of notes.slice(1)) {
      r.note(
        extra,
        "unknown",
        "The input model carries one document note (BT-22). This further cbc:Note was " +
          "not carried over.",
      );
    }
  }

  const period = r.cac(root, "InvoicePeriod");
  if (period) invoice.invoicingPeriod = readPeriod(r, period, profile);

  const orderReference = r.cac(root, "OrderReference");
  if (orderReference) {
    set(invoice, "orderReference", r.cbc(orderReference, "ID"));
    set(invoice, "salesOrderReference", r.cbc(orderReference, "SalesOrderID"));
  }

  const preceding: PrecedingInvoiceReference[] = [];
  for (const billing of r.cacAll(root, "BillingReference")) {
    const reference = r.cac(billing, "InvoiceDocumentReference");
    if (!reference) continue;
    const entry: PrecedingInvoiceReference = {
      invoiceNumber: r.cbc(reference, "ID") ?? "",
    };
    set(entry, "issueDate", r.cbc(reference, "IssueDate"));
    preceding.push(entry);
  }
  if (preceding.length > 0) invoice.precedingInvoices = preceding;

  const despatch = r.cac(root, "DespatchDocumentReference");
  if (despatch) set(invoice, "despatchAdviceReference", r.cbc(despatch, "ID"));
  const receipt = r.cac(root, "ReceiptDocumentReference");
  if (receipt) set(invoice, "receivingAdviceReference", r.cbc(receipt, "ID"));
  const originator = r.cac(root, "OriginatorDocumentReference");
  if (originator) set(invoice, "tenderOrLotReference", r.cbc(originator, "ID"));
  const contract = r.cac(root, "ContractDocumentReference");
  if (contract) set(invoice, "contractReference", r.cbc(contract, "ID"));
  const project = r.cac(root, "ProjectReference");
  if (project) set(invoice, "projectReference", r.cbc(project, "ID"));

  // BT-18 and BG-24 share cac:AdditionalDocumentReference and are told apart
  // only by DocumentTypeCode 130.
  const supporting: SupportingDocument[] = [];
  for (const reference of r.cacAll(root, "AdditionalDocumentReference")) {
    const typeCodeEl = r.cbc(reference, "DocumentTypeCode");
    const idEl = r.cbcEl(reference, "ID");
    if (typeCodeEl?.trim() === INVOICED_OBJECT_CODE) {
      const identifier = readIdentifier(idEl);
      if (identifier) invoice.invoicedObjectIdentifier = identifier;
      continue;
    }
    const document: SupportingDocument = { reference: idEl?.text ?? "" };
    set(document, "description", r.cbc(reference, "DocumentDescription"));
    const attachment = r.cac(reference, "Attachment");
    if (attachment) {
      const external = r.cac(attachment, "ExternalReference");
      if (external) set(document, "externalUri", r.cbc(external, "URI"));
      const embedded = r.cbcEl(attachment, "EmbeddedDocumentBinaryObject");
      if (embedded) {
        document.attachment = {
          filename: attr(embedded, "filename") ?? "",
          mimeCode: attr(embedded, "mimeCode") ?? "",
          content: embedded.text,
        };
      }
    }
    supporting.push(document);
  }
  if (supporting.length > 0) invoice.supportingDocuments = supporting;

  let sepaCreditorIdentifier: string | undefined;
  const supplier = r.cac(root, "AccountingSupplierParty");
  if (supplier) {
    const partyEl = r.cac(supplier, "Party");
    if (partyEl) {
      const read = readParty(r, partyEl);
      invoice.seller = read.party;
      sepaCreditorIdentifier = read.sepaCreditorIdentifier;
    }
  }
  const customer = r.cac(root, "AccountingCustomerParty");
  if (customer) {
    const partyEl = r.cac(customer, "Party");
    if (partyEl) invoice.buyer = readParty(r, partyEl).party;
  }

  const payeeEl = r.cac(root, "PayeeParty");
  if (payeeEl) {
    const nameEl = r.cac(payeeEl, "PartyName");
    const payee: Payee = { name: nameEl ? (r.cbc(nameEl, "Name") ?? "") : "" };
    const identification = r.cac(payeeEl, "PartyIdentification");
    if (identification) {
      const identifier = readIdentifier(r.cbcEl(identification, "ID"));
      if (identifier) {
        payee.identifier = identifier;
      }
    }
    const legalEntity = r.cac(payeeEl, "PartyLegalEntity");
    if (legalEntity) {
      const identifier = readIdentifier(r.cbcEl(legalEntity, "CompanyID"));
      if (identifier) payee.legalRegistrationId = identifier;
    }
    invoice.payee = payee;
  }

  const representativeEl = r.cac(root, "TaxRepresentativeParty");
  if (representativeEl) {
    const nameEl = r.cac(representativeEl, "PartyName");
    const addressEl = r.cac(representativeEl, "PostalAddress");
    const taxSchemeEl = r.cac(representativeEl, "PartyTaxScheme");
    const representative: TaxRepresentative = {
      name: nameEl ? (r.cbc(nameEl, "Name") ?? "") : "",
      vatId: taxSchemeEl ? (r.cbc(taxSchemeEl, "CompanyID") ?? "") : "",
      address: addressEl
        ? readAddress(r, addressEl)
        : { city: "", postalCode: "", countryCode: "" },
    };
    if (taxSchemeEl) {
      const scheme = r.cac(taxSchemeEl, "TaxScheme");
      if (scheme) r.cbc(scheme, "ID");
    }
    invoice.taxRepresentative = representative;
  }

  const delivery = r.cac(root, "Delivery");
  if (delivery) {
    set(invoice, "deliveryDate", r.cbc(delivery, "ActualDeliveryDate"));
    const location = r.cac(delivery, "DeliveryLocation");
    if (location) {
      const identifier = readIdentifier(r.cbcEl(location, "ID"));
      if (identifier) invoice.deliverToLocationId = identifier;
      const addressEl = r.cac(location, "Address");
      if (addressEl) {
        const address = readAddress(r, addressEl);
        const deliverTo: DeliverToAddress = { countryCode: address.countryCode };
        set(deliverTo, "line1", address.line1);
        set(deliverTo, "line2", address.line2);
        if (address.city !== "") deliverTo.city = address.city;
        if (address.postalCode !== "") deliverTo.postalCode = address.postalCode;
        set(deliverTo, "countrySubdivision", address.countrySubdivision);
        invoice.deliverTo = deliverTo;
      }
    }
    const deliveryParty = r.cac(delivery, "DeliveryParty");
    if (deliveryParty) {
      const nameEl = r.cac(deliveryParty, "PartyName");
      if (nameEl) set(invoice, "deliverToName", r.cbc(nameEl, "Name"));
    }
  }

  const paymentMeans = r.cac(root, "PaymentMeans");
  if (paymentMeans) {
    const meansCodeEl = r.cbcEl(paymentMeans, "PaymentMeansCode");
    const payment: PaymentInstructions = { meansCode: meansCodeEl?.text ?? "" };
    if (meansCodeEl) set(payment, "meansName", attr(meansCodeEl, "name"));
    // BT-9 on a credit note (see the note on cbc:DueDate above). Read on both
    // documents: an invoice should not carry it (UBL-CR-412), but a document
    // that does carry it is telling us its due date, and dropping the value
    // because the element is in the wrong place would lose it silently. It
    // round-trips back to cbc:DueDate, where an invoice belongs.
    const paymentDueDate = r.cbc(paymentMeans, "PaymentDueDate");
    if (paymentDueDate !== undefined && invoice.dueDate === undefined) {
      invoice.dueDate = paymentDueDate;
    }
    set(payment, "remittanceInformation", r.cbc(paymentMeans, "PaymentID"));

    const card = r.cac(paymentMeans, "CardAccount");
    if (card) {
      const value: PaymentCard = {
        primaryAccountNumber: r.cbc(card, "PrimaryAccountNumberID") ?? "",
      };
      set(value, "holderName", r.cbc(card, "HolderName"));
      const network = firstChild(card, CBC, "NetworkID");
      if (network) {
        r.note(
          network,
          "recomputed",
          "cbc:NetworkID is mandatory in UBL's CardAccountType but carries no EN 16931 " +
            'business term. The generator always emits "NA".',
        );
      }
      payment.card = value;
    }

    const account = r.cac(paymentMeans, "PayeeFinancialAccount");
    if (account) {
      set(payment, "iban", r.cbc(account, "ID"));
      set(payment, "accountName", r.cbc(account, "Name"));
      const branch = r.cac(account, "FinancialInstitutionBranch");
      if (branch) set(payment, "bic", r.cbc(branch, "ID"));
    }

    const mandate = r.cac(paymentMeans, "PaymentMandate");
    if (mandate && invoice.payee?.identifier?.schemeId === "SEPA") {
      sepaCreditorIdentifier ??= invoice.payee.identifier.value;
    }
    if (mandate || sepaCreditorIdentifier !== undefined) {
      const directDebit: NonNullable<PaymentInstructions["directDebit"]> = {};
      if (mandate) {
        set(directDebit, "mandateReference", r.cbc(mandate, "ID"));
        const payer = r.cac(mandate, "PayerFinancialAccount");
        if (payer) set(directDebit, "debitedAccount", r.cbc(payer, "ID"));
      }
      set(directDebit, "creditorIdentifier", sepaCreditorIdentifier);
      payment.directDebit = directDebit;
      sepaCreditorIdentifier = undefined;
    }

    invoice.payment = payment;
  }

  if (sepaCreditorIdentifier !== undefined) {
    // BT-90 lives on the seller party but belongs to BG-19, which hangs off the
    // payment instructions. With no cac:PaymentMeans there is nowhere to put it.
    r.unmapped.push({
      path: `${root.path}/cac:AccountingSupplierParty/cac:Party/cac:PartyIdentification`,
      name: "cbc:ID",
      namespace: CBC,
      kind: "unknown",
      reason:
        'The seller carries a PartyIdentification with schemeID="SEPA" (BT-90, the SEPA ' +
        "creditor identifier), but the document has no cac:PaymentMeans, and the input " +
        "model only holds BT-90 inside the payment instructions.",
      text: sepaCreditorIdentifier.slice(0, 200),
    });
  }

  const terms = r.cac(root, "PaymentTerms");
  if (terms) set(invoice, "paymentTerms", r.cbc(terms, "Note"));

  const allowances: DocumentAllowanceCharge[] = [];
  const charges: DocumentAllowanceCharge[] = [];
  for (const entry of r.cacAll(root, "AllowanceCharge")) {
    const charge = isCharge(r, entry);
    (charge ? charges : allowances).push(readDocumentAllowanceCharge(r, entry));
  }
  if (allowances.length > 0) invoice.allowances = allowances;
  if (charges.length > 0) invoice.charges = charges;

  // The VAT breakdown is recomputed from the lines, so only the two things the
  // model cannot derive are read here: the declared total (BT-110), and the
  // exemption reasons (BT-120 / BT-121), which are free text.
  const declared: DeclaredTotals = { syntax: "ubl", specificationIdentifier: customizationId?.trim() ?? "" };
  const defects: DeclaredTotalDefect[] = [];
  // BR-DEC-19/-20/-23 and the BR-DEC document-total rules are written against
  // the serialised decimal, so the count has to be taken while the text is
  // still in hand. See `OverPreciseAmount`.
  const overPrecise: OverPreciseAmount[] = [];
  const declaredSubtotals: DeclaredTaxSubtotal[] = [];
  const exemptionReasons: Partial<Record<VatCategory, string>> = {};
  const exemptionReasonCodes: Partial<Record<VatCategory, string>> = {};
  const taxCurrencyCode = invoice.vatAccountingCurrency;
  let taxTotalIndex = 0;
  // BR-CO-15 compares the original strings. Normalising either side here
  // would let an amount in "eur" stand in for a declared "EUR" total.
  const invoiceCurrency = r.cbc(root, "DocumentCurrencyCode");
  let inInvoiceCurrency = 0;
  for (const taxTotal of r.cacAll(root, "TaxTotal")) {
    const amountEl = r.cbcEl(taxTotal, "TaxAmount");
    const subtotals = r.cacAll(taxTotal, "TaxSubtotal");
    const currencyId = amountEl ? attr(amountEl, "currencyID") : undefined;
    if (invoiceCurrency && currencyId === invoiceCurrency) inInvoiceCurrency += 1;
    const isFirstTaxTotal = taxTotalIndex === 0;
    taxTotalIndex += 1;

    // BT-111: the same VAT total restated in the VAT accounting currency, as a
    // second cac:TaxTotal carrying nothing but the amount.
    //
    // The absence of a breakdown is the primary signal here, and it is a
    // stronger one than CII has — but it is not enough on its own when BT-6
    // equals BT-5 (see the same defect in parse-cii.ts). BT-110 is mandatory,
    // so the first cac:TaxTotal is BT-110 whatever its currency says; only a
    // later one can be the restatement.
    if (
      subtotals.length === 0 &&
      taxCurrencyCode !== undefined &&
      currencyId?.toUpperCase() === taxCurrencyCode &&
      (!isFirstTaxTotal || taxCurrencyCode !== invoice.currency?.toUpperCase())
    ) {
      if (amountEl) {
        const value = readDeclaredTotalValue(
          r,
          amountEl,
          TAX_AMOUNT_ACCOUNTING_TERM,
          amountEl.path,
          defects,
          overPrecise,
        );
        if (value !== undefined) invoice.taxAmountInAccountingCurrency = value;
      }
      continue;
    }

    // BT-110, through the declared-total machinery rather than a bare Number().
    //
    // ⚠ Until 0.7.2 this was `const value = Number(...); if (Number.isFinite(value))
    // declared.taxAmount = value;` — with no else branch, and with the element
    // already consumed by `cbcEl` above, so the unmapped sweep could not mention
    // it either. `<cbc:TaxAmount>12,34</cbc:TaxAmount>` therefore left
    // `declared.taxAmount` undefined, BR-CO-14 had nothing to compare and never
    // ran, and the document validated `valid: true` with zero findings while
    // KoSIT rejected it as cvc-datatype-valid.1.2.1. It is the same defect
    // closed for BT-106/109/112/115 in 0.6.0, in the one total that was missed.
    //
    // Absence is deliberately still not a defect: EN 16931 has no presence rule
    // for BT-110 to cite, and `TAX_TOTAL_TERMS` says why.
    if (amountEl && declared.taxAmount === undefined) {
      const value = readDeclaredTotalValue(
        r,
        amountEl,
        TAX_AMOUNT_TERM,
        amountEl.path,
        defects,
        overPrecise,
      );
      if (value !== undefined) declared.taxAmount = value;
    }

    for (const subtotal of subtotals) {
      // BT-116 and BT-117 are kept as *declared* figures and compared against
      // the computed breakdown. Until 0.4.0 they were noted as "recomputed"
      // and discarded, so a corrupt VAT basis or VAT amount reached
      // `valid: true` with zero errors while KoSIT rejected the same document
      // under BR-S-08 (or its per-category sibling) and BR-CO-14.
      const stated: DeclaredTaxSubtotal = {};
      const group = declaredSubtotals.length + 1;
      const statedTaxable = r.numberAt(subtotal, CBC, "TaxableAmount");
      const statedTax = r.numberAt(subtotal, CBC, "TaxAmount");
      set(stated, "taxableAmount", statedTaxable?.value);
      set(stated, "taxAmount", statedTax?.value);
      if (statedTaxable) {
        noteLexicalPrecision(overPrecise, "BT-116", statedTaxable.lexical, statedTaxable.xpath, { group });
      }
      if (statedTax) {
        noteLexicalPrecision(overPrecise, "BT-117", statedTax.lexical, statedTax.xpath, { group });
      }
      const category = r.cac(subtotal, "TaxCategory");
      if (!category) {
        // Kept even when empty, so BR-45 to BR-48 can judge it (see the same
        // note in parse-cii.ts).
        declaredSubtotals.push(stated);
        continue;
      }
      const code = categoryCode(r, category);
      if (code !== ("" as VatCategory)) stated.category = code;
      set(stated, "rate", r.num(category, "Percent"));
      declaredSubtotals.push(stated);
      const scheme = r.cac(category, "TaxScheme");
      if (scheme) r.cbc(scheme, "ID");
      const reason = r.cbc(category, "TaxExemptionReason");
      if (reason !== undefined) exemptionReasons[code] = reason;
      const reasonCode = r.cbc(category, "TaxExemptionReasonCode");
      if (reasonCode !== undefined) exemptionReasonCodes[code] = reasonCode;
    }
  }
  if (invoiceCurrency) declared.taxTotalsInInvoiceCurrency = inInvoiceCurrency;
  if (declaredSubtotals.length > 0) declared.subtotals = declaredSubtotals;
  if (Object.keys(exemptionReasons).length > 0) {
    invoice.vatExemptionReasons = exemptionReasons;
  }
  if (Object.keys(exemptionReasonCodes).length > 0) {
    invoice.vatExemptionReasonCodes = exemptionReasonCodes;
  }

  // BG-22 document totals. Read through `readDeclaredTotal` rather than
  // `r.num`, because `set` skips `undefined` and that turned "the document does
  // not state BT-115" into "the caller did not supply BT-115" — a distinction
  // the model could not hold until 0.6.0, and the reason an absent, empty or
  // `12,34` total validated clean. The block itself may be missing too: UBL
  // makes `cac:LegalMonetaryTotal` mandatory in the XSD, so KoSIT rejects that
  // document before the schematron runs, and the four presence rules are still
  // the honest thing to report for it.
  const monetaryTotal = r.cac(root, "LegalMonetaryTotal");
  for (const term of DECLARED_TOTAL_TERMS) {
    readDeclaredTotal(
      r,
      monetaryTotal,
      term,
      term.ubl,
      `${root.path}/cac:LegalMonetaryTotal/cbc:${term.ubl}`,
      declared,
      defects,
      CBC,
      overPrecise,
    );
  }
  if (monetaryTotal) {
    readSettlementAmounts(r, monetaryTotal, "ubl", CBC, invoice, defects, overPrecise);
  }
  if (defects.length > 0) declared.defects = defects;
  if (Object.keys(declared).length > 0) invoice.declaredTotals = declared;

  const readLines = r
    .cacAll(root, creditNote ? "CreditNoteLine" : "InvoiceLine")
    .map((line) =>
      readLine(r, line, creditNote ? "CreditedQuantity" : "InvoicedQuantity", profile),
    );
  invoice.lines = readLines.map((read) => read.line);
  if (readLines.some((read) => read.declaredNetAmount !== undefined)) {
    declared.lineNetAmounts = readLines.map((read) => read.declaredNetAmount);
    invoice.declaredTotals = declared;
  }
  for (const [index, read] of readLines.entries()) {
    if (!read.declaredNetLexical) continue;
    noteLexicalPrecision(
      overPrecise,
      "BT-131",
      read.declaredNetLexical.lexical,
      read.declaredNetLexical.xpath,
      { line: index + 1 },
    );
  }
  if (overPrecise.length > 0) {
    declared.overPrecise = overPrecise;
    invoice.declaredTotals = declared;
  }

  r.sweep(root);

  const result: ParsedInvoice = { invoice, unmapped: r.unmapped };
  if (customizationId !== undefined) result.customizationId = customizationId;
  if (profileId !== undefined) result.profileId = profileId;
  return result;
}

/**
 * The name this function had until 0.5.0, kept as an alias forever.
 *
 * It reads credit notes now, so "Invoice" in the name is no longer the whole
 * truth — but a published entry point is a promise, and renaming one to improve
 * a noun would break every caller for no functional gain. `parseUbl` is the
 * name to reach for in new code; this one will not be removed.
 */
export const parseUblInvoice = parseUbl;

/**
 * BT-24 → profile.
 *
 * An unrecognised customization identifier is not fatal — CIUS identifiers gain
 * version suffixes, and a document from an older XRechnung release is still a
 * document worth reading. But the choice of profile decides which rules run, so
 * a guess is recorded in `unmapped` rather than made quietly.
 */
function profileFor(
  customizationId: string | undefined,
  r: Reader,
  root: XmlElement,
): Profile {
  if (customizationId === undefined) {
    r.unmapped.push({
      path: `${root.path}/cbc:CustomizationID`,
      name: "cbc:CustomizationID",
      namespace: CBC,
      kind: "unknown",
      reason:
        'The document states no specification identifier (BT-24), so the profile was ' +
        'set to "en16931" — the core rules only. If this document is meant to be an ' +
        "XRechnung or a Peppol BIS 3 invoice, set invoice.profile yourself before " +
        "validating, or the CIUS rules will not run.",
    });
    return "en16931";
  }

  const exact = PROFILE_BY_CUSTOMIZATION_ID[customizationId.trim()];
  if (exact) return exact;

  const lower = customizationId.toLowerCase();
  const guess: Profile = lower.includes("xrechnung")
    ? "xrechnung-ubl"
    : lower.includes("peppol")
      ? "peppol-bis-3"
      : "en16931";
  r.unmapped.push({
    path: `${root.path}/cbc:CustomizationID`,
    name: "cbc:CustomizationID",
    namespace: CBC,
    kind: "unknown",
    reason:
      `"${customizationId.slice(0, 120)}" is not a specification identifier (BT-24) this ` +
      `build knows. The profile was set to "${guess}" from the text of the identifier. ` +
      `Check that, because the profile decides which CIUS rules run.`,
    text: customizationId.slice(0, 200),
  });
  return guess;
}
