/**
 * UN/CEFACT `CrossIndustryInvoice` (CII, D16B) XML → the `InvoiceInput` model.
 *
 * This is the inverse of `generate-cii.ts`, and only of `generate-cii.ts`: it
 * reads the same elements, in the same bindings, and puts them back in the same
 * fields. Anything it meets that has no field is reported in `unmapped` rather
 * than dropped.
 *
 * It shares the hardened XML reader in `xml-parse.ts` with the UBL parser —
 * there is exactly one XML parser in this package, with one set of security
 * limits — and the bookkeeping in `xml-reader.ts`. What is different is the
 * vocabulary, and all of it is resolved by **namespace URI**, never by prefix.
 * A document that calls the namespaces `a:` and `b:` reads the same as one
 * using `rsm:` and `ram:`.
 *
 * It is a reader, not a validator and not an authority. Run `validateInput` on
 * the result to get findings; a document that parses here and validates there
 * can still be rejected by KoSIT or by a receiving platform.
 */

import { DEFAULT_INVOICE_TYPE_CODE } from "./document-type.js";
import { taxPointCodeFromCii } from "./cii-tax-point-code.js";
import {
  CII_NAMESPACES,
  SUPPORTING_DOCUMENT_TYPE_CODE,
  TENDER_OR_LOT_DOCUMENT_TYPE_CODE,
} from "./generate-cii.js";
import { type ParsedInvoice } from "./parse.js";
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
} from "./xml-reader.js";
import {
  DECLARED_TOTAL_TERMS,
  readDeclaredTotal,
  readDeclaredTotalValue,
  readSettlementAmounts,
  TAX_AMOUNT_ACCOUNTING_TERM,
  TAX_AMOUNT_TERM,
  noteLexicalPrecision,
} from "./declared-totals.js";
import type {
  DeclaredTaxSubtotal,
  DeclaredTotalDefect,
  DeclaredTotals,
  DeliverToAddress,
  DocumentAllowanceCharge,
  InvoiceInput,
  InvoiceLine,
  OverPreciseAmount,
  InvoicingPeriod,
  ItemAttribute,
  ItemClassification,
  LineAllowanceCharge,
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

const RSM = CII_NAMESPACES.rsm;
const RAM = CII_NAMESPACES.ram;
const UDT = CII_NAMESPACES.udt;
const QDT = CII_NAMESPACES.qdt;

const UBL_INVOICE_NS = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const UBL_CREDIT_NOTE_NS =
  "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";

/** UNTDID 1001 code that marks a `ram:AdditionalReferencedDocument` as BT-18. */
const INVOICED_OBJECT_CODE = "130";

/** The customization identifiers (BT-24) this parser recognises, per profile. */
const PROFILE_BY_CUSTOMIZATION_ID: Record<string, Profile> = {
  "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0":
    "xrechnung-cii",
  "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0": "peppol-bis-3",
  "urn:cen.eu:en16931:2017": "en16931",
};

/** Thrown when the document is not a UN/CEFACT `CrossIndustryInvoice`. */
export class UnsupportedCiiSyntaxError extends ParseError {
  readonly rootElement: string;
  readonly rootNamespace: string;

  constructor(rootElement: string, rootNamespace: string, detail: string) {
    super(
      "unsupported_syntax",
      `parseCiiInvoice reads UN/CEFACT CrossIndustryInvoice (CII) documents only. ` +
        `${detail} The root element found was <${rootElement}> in the namespace ` +
        `"${rootNamespace || "(none)"}"; a CII invoice has the root element ` +
        `CrossIndustryInvoice in "${RSM}". Parsing this document as CII would produce ` +
        `an invoice object with almost every field missing, and a long list of findings ` +
        `that all point at the wrong problem, so this call refuses instead.`,
    );
    this.rootElement = rootElement;
    this.rootNamespace = rootNamespace;
  }
}

export interface ParseCiiOptions extends Partial<XmlLimits> {}

class Reader extends TreeReader {
  /** Text of a `ram:` leaf, marked as read. */
  ram(parent: XmlElement, local: string): string | undefined {
    return this.leaf(parent, RAM, local);
  }

  /** A `ram:` leaf element itself, marked as read — for attribute access. */
  ramEl(parent: XmlElement, local: string): XmlElement | undefined {
    return this.leafEl(parent, RAM, local);
  }

  /** A `ram:` container, marked as walked into. */
  grp(parent: XmlElement, local: string): XmlElement | undefined {
    return this.group(parent, RAM, local);
  }

  /** Every `ram:` container with this name, each marked as walked into. */
  grpAll(parent: XmlElement, local: string): XmlElement[] {
    return this.groupAll(parent, RAM, local);
  }

  /** Every `ram:` leaf with this name, each marked as read. */
  ramAll(parent: XmlElement, local: string): XmlElement[] {
    return this.leafAll(parent, RAM, local);
  }

  num(parent: XmlElement, local: string): number | undefined {
    return this.number(parent, RAM, local);
  }
}

/**
 * `YYYYMMDD` → `YYYY-MM-DD`.
 *
 * Anything else is returned untouched. A date this reader cannot recognise is
 * carried into the model exactly as written, so `validateInput` can raise
 * `ATW-DATE-NOT-A-CALENDAR-DATE` on it — better than a silently invented date.
 */
export function fromCiiDate(value: string): string {
  const raw = value.trim();
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : raw;
}

/**
 * A CII date: `<ram:X><udt:DateTimeString format="102">…</udt:DateTimeString></ram:X>`.
 *
 * `child` names the wrapper's own child, because the three date wrappers in an
 * EN 16931 CII invoice do not agree on it: most use `udt:DateTimeString`,
 * `ram:TaxPointDate` uses `udt:DateString`, and `ram:FormattedIssueDateTime`
 * uses `qdt:DateTimeString` — a different namespace, not just a different name.
 */
function readDate(
  r: Reader,
  parent: XmlElement,
  local: string,
  child: { namespace: string; local: string } = {
    namespace: UDT,
    local: "DateTimeString",
  },
): string | undefined {
  const wrapper = r.grp(parent, local);
  if (!wrapper) return undefined;
  const value = r.leafEl(wrapper, child.namespace, child.local);
  if (!value) return undefined;
  return fromCiiDate(value.text);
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

/** `ram:PostalTradeAddress` → `PostalAddress`. */
function readAddress(r: Reader, el: XmlElement): PostalAddress {
  const address: PostalAddress = {
    city: r.ram(el, "CityName") ?? "",
    postalCode: r.ram(el, "PostcodeCode") ?? "",
    countryCode: trimXmlSpace(r.ram(el, "CountryID") ?? ""),
  };
  set(address, "line1", r.ram(el, "LineOne"));
  set(address, "line2", r.ram(el, "LineTwo"));
  set(address, "line3", r.ram(el, "LineThree"));
  set(address, "countrySubdivision", r.ram(el, "CountrySubDivisionName"));
  return address;
}

/** `ram:*TradeParty` → `Party`. */
function readParty(r: Reader, el: XmlElement): Party {
  const party: Party = {
    name: r.ram(el, "Name") ?? "",
    address: { city: "", postalCode: "", countryCode: "" },
  };

  // BT-29/BT-46 is ram:ID without a scheme and ram:GlobalID with one.
  const globalId = readIdentifier(r.ramEl(el, "GlobalID"));
  const plainId = readIdentifier(r.ramEl(el, "ID"));
  if (globalId) party.identifier = globalId;
  else if (plainId) party.identifier = plainId;

  set(party, "additionalLegalInformation", r.ram(el, "Description"));

  const legalOrganization = r.grp(el, "SpecifiedLegalOrganization");
  if (legalOrganization) {
    const companyId = r.ramEl(legalOrganization, "ID");
    if (companyId) {
      party.legalRegistrationId = companyId.text;
      set(party, "legalRegistrationSchemeId", attr(companyId, "schemeID"));
    }
    const tradingName = r.ram(legalOrganization, "TradingBusinessName");
    if (tradingName !== undefined && tradingName !== party.name) {
      party.tradingName = tradingName;
    }
  }

  const contact = r.grp(el, "DefinedTradeContact");
  if (contact) {
    const value: NonNullable<Party["contact"]> = {};
    // BT-41 has two elements in the CII binding — ram:PersonName for a named
    // individual and ram:DepartmentName for a department or role — and either
    // satisfies it. Reading only PersonName left BT-41 missing on a document
    // that names a department, and BR-DE-5 then demanded a contact point the
    // document states (benchmark, 2026-08-16:
    // kosit-testsuite/cius/01.03 and 01.04_comprehensive_test_uncefact.xml).
    // UBL has one element, cac:Contact/cbc:Name, which is why the model has one
    // field. The generator writes PersonName, which is equally conformant.
    set(
      value,
      "name",
      r.ram(contact, "PersonName") ?? r.ram(contact, "DepartmentName"),
    );
    const phone = r.grp(contact, "TelephoneUniversalCommunication");
    if (phone) set(value, "phone", r.ram(phone, "CompleteNumber"));
    const email = r.grp(contact, "EmailURIUniversalCommunication");
    if (email) set(value, "email", r.ram(email, "URIID"));
    party.contact = value;
  }

  const postal = r.grp(el, "PostalTradeAddress");
  // No address is no address, not a blank one: see the same line in parse.ts.
  if (postal) party.address = readAddress(r, postal);
  else delete (party as { address?: unknown }).address;

  const endpoint = r.grp(el, "URIUniversalCommunication");
  if (endpoint) {
    const uri = r.ramEl(endpoint, "URIID");
    if (uri) {
      party.electronicAddress = {
        schemeId: attr(uri, "schemeID") ?? "",
        value: uri.text,
      };
    }
  }

  // BT-31 and BT-32 share one element and are told apart by schemeID: "VA" is
  // the VAT identifier, "FC" the national tax registration.
  for (const registration of r.grpAll(el, "SpecifiedTaxRegistration")) {
    const idEl = r.ramEl(registration, "ID");
    if (!idEl) continue;
    const scheme = attr(idEl, "schemeID");
    if (scheme === "VA") set(party, "vatId", idEl.text);
    else if (scheme === "FC") set(party, "taxRegistrationId", idEl.text);
    else {
      r.note(
        registration,
        "unknown",
        `The input model holds a VAT registration (schemeID "VA") and a national tax ` +
          `registration (schemeID "FC"). The scheme here is "${scheme ?? "(absent)"}", ` +
          `which has no field.`,
      );
    }
  }

  return party;
}

function readPeriod(r: Reader, el: XmlElement): InvoicingPeriod {
  const period: InvoicingPeriod = {};
  set(period, "startDate", readDate(r, el, "StartDateTime"));
  set(period, "endDate", readDate(r, el, "EndDateTime"));
  return period;
}

/** `ram:ChargeIndicator/udt:Indicator` — the schematron matches `true()`. */
function isCharge(r: Reader, el: XmlElement): boolean {
  const indicator = r.grp(el, "ChargeIndicator");
  if (!indicator) return false;
  const value = r.leafEl(indicator, UDT, "Indicator");
  return (value?.text ?? "").trim().toLowerCase() === "true";
}

function readAllowanceChargeCore(
  r: Reader,
  el: XmlElement,
): LineAllowanceCharge {
  const entry: LineAllowanceCharge = { amount: r.num(el, "ActualAmount") ?? 0 };
  set(entry, "baseAmount", r.num(el, "BasisAmount"));
  set(entry, "percentage", r.num(el, "CalculationPercent"));
  set(entry, "reason", r.ram(el, "Reason"));
  set(entry, "reasonCode", r.ram(el, "ReasonCode"));
  return entry;
}

function readDocumentAllowanceCharge(
  r: Reader,
  el: XmlElement,
): DocumentAllowanceCharge {
  const core = readAllowanceChargeCore(r, el);
  const tax = r.grp(el, "CategoryTradeTax");
  const entry: DocumentAllowanceCharge = {
    ...core,
    vatCategory: (tax ? (r.ram(tax, "CategoryCode") ?? "") : "") as VatCategory,
  };
  if (tax) {
    r.ram(tax, "TypeCode");
    set(entry, "vatRate", r.num(tax, "RateApplicablePercent"));
  }
  return entry;
}

/** `ram:AdditionalReferencedDocument` → BG-24, BT-17 or BT-18, by type code. */
function readReferencedDocument(
  r: Reader,
  el: XmlElement,
): { kind: "supporting" | "object" | "tender"; document: SupportingDocument; identifier?: { value: string; schemeId?: string } } {
  const typeCode = (r.ram(el, "TypeCode") ?? "").trim();
  const issuerId = r.ram(el, "IssuerAssignedID") ?? "";

  if (typeCode === INVOICED_OBJECT_CODE) {
    const schemeId = r.ram(el, "ReferenceTypeCode");
    const identifier: { value: string; schemeId?: string } = { value: issuerId };
    if (schemeId !== undefined) identifier.schemeId = schemeId;
    return { kind: "object", document: { reference: issuerId }, identifier };
  }

  if (typeCode === TENDER_OR_LOT_DOCUMENT_TYPE_CODE) {
    return { kind: "tender", document: { reference: issuerId } };
  }

  const document: SupportingDocument = { reference: issuerId };
  set(document, "description", r.ram(el, "Name"));
  set(document, "externalUri", r.ram(el, "URIID"));
  const embedded = r.ramEl(el, "AttachmentBinaryObject");
  if (embedded) {
    document.attachment = {
      filename: attr(embedded, "filename") ?? "",
      mimeCode: attr(embedded, "mimeCode") ?? "",
      content: embedded.text,
    };
  }
  if (typeCode !== "" && typeCode !== SUPPORTING_DOCUMENT_TYPE_CODE) {
    r.unmapped.push({
      path: `${el.path}/ram:TypeCode`,
      name: "ram:TypeCode",
      namespace: RAM,
      kind: "unknown",
      reason:
        `This referenced document carries the type code "${typeCode}". The input model ` +
        `knows ${SUPPORTING_DOCUMENT_TYPE_CODE} (supporting document, BG-24), ` +
        `${INVOICED_OBJECT_CODE} (invoiced object identifier, BT-18) and ` +
        `${TENDER_OR_LOT_DOCUMENT_TYPE_CODE} (tender or lot reference, BT-17). It was ` +
        `read as a supporting document, and the code itself was not carried over.`,
      text: typeCode,
    });
  }
  return { kind: "supporting", document };
}

/** A line, plus the BT-131 the document states for it (finding 9). */
interface ReadLineResult {
  line: InvoiceLine;
  declaredNetAmount?: number;
  /** BT-131 exactly as the line writes it, for BR-DEC-23. See `OverPreciseAmount`. */
  declaredNetLexical?: { lexical: string; xpath: string };
}

function readLine(r: Reader, el: XmlElement): ReadLineResult {
  const lineDocument = r.grp(el, "AssociatedDocumentLineDocument");
  const product = r.grp(el, "SpecifiedTradeProduct");
  const agreement = r.grp(el, "SpecifiedLineTradeAgreement");
  const deliveryGroup = r.grp(el, "SpecifiedLineTradeDelivery");
  const settlement = r.grp(el, "SpecifiedLineTradeSettlement");
  let declaredNetAmount: number | undefined;
  let declaredNetLexical: { lexical: string; xpath: string } | undefined;

  const quantity = deliveryGroup
    ? r.ramEl(deliveryGroup, "BilledQuantity")
    : undefined;
  // BT-129 is an xs:decimal, so it is measured against that lexical space and
  // not handed to Number(): `1e2` is 100 to JavaScript and not a quantity to
  // XML Schema, and pricing a line off it would report clean arithmetic on a
  // document the official validator rejects outright. The fallback to 0 and the
  // note are unchanged; only what counts as unreadable widened.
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
    id: lineDocument ? (r.ram(lineDocument, "LineID") ?? "") : "",
    description: "",
    // Absent or unreadable is left unset, not read as 0: a 0 made BR-22
    // unreachable from XML, and the document passed where the official
    // validators reject it (differential test, 2026-09-23). BR-22 reports it.
    quantity: quantityValue as number,
    unitCode: quantity ? (attr(quantity, "unitCode") ?? "") : "",
    unitPrice: undefined as unknown as number, // set from the price element, or BR-26 reports it
    vatCategory: "" as VatCategory,
  };

  if (lineDocument) {
    const note = r.grp(lineDocument, "IncludedNote");
    if (note) set(line, "note", r.ram(note, "Content"));
  }

  if (product) {
    line.description = r.ram(product, "Name") ?? "";
    set(line, "longDescription", r.ram(product, "Description"));
    set(line, "sellerItemId", r.ram(product, "SellerAssignedID"));
    set(line, "buyerItemId", r.ram(product, "BuyerAssignedID"));
    const globalId = readIdentifier(r.ramEl(product, "GlobalID"));
    if (globalId) line.standardItemId = globalId;
    const origin = r.grp(product, "OriginTradeCountry");
    if (origin) set(line, "originCountryCode", r.ram(origin, "ID"));

    const attributes: ItemAttribute[] = [];
    for (const characteristic of r.grpAll(
      product,
      "ApplicableProductCharacteristic",
    )) {
      attributes.push({
        name: r.ram(characteristic, "Description") ?? "",
        value: r.ram(characteristic, "Value") ?? "",
      });
    }
    if (attributes.length > 0) line.itemAttributes = attributes;

    const classifications: ItemClassification[] = [];
    for (const classification of r.grpAll(
      product,
      "DesignatedProductClassification",
    )) {
      const code = r.ramEl(classification, "ClassCode");
      if (!code) continue;
      const entry: ItemClassification = {
        code: code.text,
        schemeId: attr(code, "listID") ?? "",
      };
      const version = attr(code, "listVersionID");
      if (version !== undefined) entry.schemeVersion = version;
      classifications.push(entry);
    }
    if (classifications.length > 0) line.itemClassifications = classifications;
  }

  if (agreement) {
    const orderLine = r.grp(agreement, "BuyerOrderReferencedDocument");
    if (orderLine) set(line, "orderLineReference", r.ram(orderLine, "LineID"));

    const netPrice = r.grp(agreement, "NetPriceProductTradePrice");
    if (netPrice) {
      line.unitPrice = r.num(netPrice, "ChargeAmount") as number; // absent: BR-26 reports it, see quantity
      set(line, "baseQuantity", r.num(netPrice, "BasisQuantity"));
    }

    // BT-148/BT-147: a separate price element in CII, with the discount as an
    // allowance hanging off it.
    const grossPrice = r.grp(agreement, "GrossPriceProductTradePrice");
    if (grossPrice) {
      set(line, "grossUnitPrice", r.num(grossPrice, "ChargeAmount"));
      r.num(grossPrice, "BasisQuantity");
      const applied = r.grp(grossPrice, "AppliedTradeAllowanceCharge");
      if (applied) {
        isCharge(r, applied);
        set(line, "priceDiscount", r.num(applied, "ActualAmount"));
      }
    }
  }

  if (settlement) {
    const tax = r.grp(settlement, "ApplicableTradeTax");
    if (tax) {
      r.ram(tax, "TypeCode");
      line.vatCategory = (r.ram(tax, "CategoryCode") ?? "") as VatCategory;
      set(line, "vatRate", r.num(tax, "RateApplicablePercent"));
    }

    const period = r.grp(settlement, "BillingSpecifiedPeriod");
    if (period) line.period = readPeriod(r, period);

    const allowances: LineAllowanceCharge[] = [];
    const charges: LineAllowanceCharge[] = [];
    for (const entry of r.grpAll(settlement, "SpecifiedTradeAllowanceCharge")) {
      const charge = isCharge(r, entry);
      (charge ? charges : allowances).push(readAllowanceChargeCore(r, entry));
    }
    if (allowances.length > 0) line.allowances = allowances;
    if (charges.length > 0) line.charges = charges;

    // BT-131 is derived from quantity, price and the line allowances and
    // charges, so it has no field of its own.
    const summation = r.grp(
      settlement,
      "SpecifiedTradeSettlementLineMonetarySummation",
    );
    // The figure the document states for BT-131 is kept, in
    // declaredTotals.lineNetAmounts, and compared against the derived one.
    // Until 0.4.0 it was recorded as an unmapped "recomputed" note and thrown
    // away, so a line whose stated total disagreed with its own arithmetic
    // validated with zero errors while KoSIT rejected the document under
    // BR-CO-10 and PEPPOL-EN16931-R120.
    if (summation) {
      const read = r.numberAt(summation, RAM, "LineTotalAmount");
      declaredNetAmount = read?.value;
      if (read) declaredNetLexical = { lexical: read.lexical, xpath: read.xpath };
    }

    for (const reference of r.grpAll(settlement, "AdditionalReferencedDocument")) {
      const read = readReferencedDocument(r, reference);
      if (read.kind === "object" && read.identifier) {
        line.objectIdentifier = read.identifier;
      } else {
        r.note(
          reference,
          "unknown",
          "The input model holds one line-level referenced document, the invoiced " +
            "object identifier (BT-128, type code 130). This one was not carried over.",
        );
      }
    }

    const account = r.grp(
      settlement,
      "ReceivableSpecifiedTradeAccountingAccount",
    );
    if (account) set(line, "buyerAccountingReference", r.ram(account, "ID"));
  }

  const result: ReadLineResult = { line };
  if (declaredNetAmount !== undefined) result.declaredNetAmount = declaredNetAmount;
  if (declaredNetLexical) result.declaredNetLexical = declaredNetLexical;
  return result;
}

/**
 * Read a UN/CEFACT `CrossIndustryInvoice` document into the `InvoiceInput`
 * model.
 *
 * ```ts
 * const { invoice, unmapped } = parseCiiInvoice(xmlString);
 * const findings = validateInput(invoice);
 * ```
 *
 * @throws {XmlSecurityError} DOCTYPE present, a custom entity, or the document
 *   is over the size, depth or element limits.
 * @throws {XmlSyntaxError} the document is not well-formed, or uses a
 *   construct outside the accepted subset.
 * @throws {UnsupportedCiiSyntaxError} the root element is not a CII
 *   `CrossIndustryInvoice` — a UBL document, or something else entirely.
 *
 * All three extend `ParseError` and carry a stable `code`.
 *
 * Credit notes need no separate entry point and no flag: CII carries both
 * document types on one root element, so a credit note arrives here as an
 * ordinary document with `ram:TypeCode` 381, and comes back as an
 * `InvoiceInput` whose `invoiceTypeCode` says so.
 */
export function parseCiiInvoice(
  xml: string,
  options: ParseCiiOptions = {},
): ParsedInvoice {
  return parseCiiTree(parseXml(xml, options));
}

/**
 * The same reader over a tree that is already parsed. Internal: `validate`
 * parses once and keeps the tree to locate findings in, rather than handing
 * the text to the reader and parsing it a second time.
 */
export function parseCiiTree(root: XmlElement): ParsedInvoice {

  if (root.namespace === UBL_INVOICE_NS || root.namespace === UBL_CREDIT_NOTE_NS) {
    throw new UnsupportedCiiSyntaxError(
      root.qname,
      root.namespace,
      "This is a UBL document — the syntax used by XRechnung UBL and Peppol BIS 3. " +
        "Read it with parseUblInvoice instead.",
    );
  }
  if (root.namespace !== RSM || root.local !== "CrossIndustryInvoice") {
    throw new UnsupportedCiiSyntaxError(
      root.qname,
      root.namespace,
      "The document is not a Cross Industry Invoice.",
    );
  }

  const r = new Reader();
  r.enter(root);

  const context = r.group(root, RSM, "ExchangedDocumentContext");
  let customizationId: string | undefined;
  let profileId: string | undefined;
  if (context) {
    const business = r.grp(
      context,
      "BusinessProcessSpecifiedDocumentContextParameter",
    );
    if (business) profileId = r.ram(business, "ID");
    const guideline = r.grp(
      context,
      "GuidelineSpecifiedDocumentContextParameter",
    );
    if (guideline) customizationId = r.ram(guideline, "ID");
  }
  const profile = profileFor(customizationId, r, root);

  const header = r.group(root, RSM, "ExchangedDocument");
  const typeCode = (
    (header ? r.ram(header, "TypeCode") : undefined) ?? DEFAULT_INVOICE_TYPE_CODE
  ).trim();

  const invoice: InvoiceInput = {
    profile,
    invoiceNumber: header ? (r.ram(header, "ID") ?? "") : "",
    issueDate: (header ? readDate(r, header, "IssueDateTime") : undefined) ?? "",
    currency: "",
    invoiceTypeCode: typeCode,
    seller: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
    buyer: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
    lines: [],
  };

  if (header) {
    // BT-21 has a real element in CII, so there is no "#CODE#" prefix to undo.
    const notes = r.grpAll(header, "IncludedNote");
    if (notes.length > 0) {
      set(invoice, "note", r.ram(notes[0]!, "Content"));
      set(invoice, "noteSubjectCode", r.ram(notes[0]!, "SubjectCode"));
      for (const extra of notes.slice(1)) {
        r.note(
          extra,
          "unknown",
          "The input model carries one document note (BT-22). This further " +
            "ram:IncludedNote was not carried over.",
        );
      }
    }
  }

  const transaction = r.group(root, RSM, "SupplyChainTradeTransaction");
  if (!transaction) {
    r.sweep(root);
    const bare: ParsedInvoice = { invoice, unmapped: r.unmapped };
    if (customizationId !== undefined) bare.customizationId = customizationId;
    if (profileId !== undefined) bare.profileId = profileId;
    return bare;
  }

  // --- ram:ApplicableHeaderTradeAgreement ----------------------------------
  const agreement = r.grp(transaction, "ApplicableHeaderTradeAgreement");
  if (agreement) {
    set(invoice, "buyerReference", r.ram(agreement, "BuyerReference"));

    const seller = r.grp(agreement, "SellerTradeParty");
    if (seller) invoice.seller = readParty(r, seller);
    const buyer = r.grp(agreement, "BuyerTradeParty");
    if (buyer) invoice.buyer = readParty(r, buyer);

    const representativeEl = r.grp(
      agreement,
      "SellerTaxRepresentativeTradeParty",
    );
    if (representativeEl) {
      const addressEl = r.grp(representativeEl, "PostalTradeAddress");
      const registration = r.grp(representativeEl, "SpecifiedTaxRegistration");
      const representative: TaxRepresentative = {
        name: r.ram(representativeEl, "Name") ?? "",
        vatId: registration ? (r.ram(registration, "ID") ?? "") : "",
        address: addressEl
          ? readAddress(r, addressEl)
          : { city: "", postalCode: "", countryCode: "" },
      };
      invoice.taxRepresentative = representative;
    }

    const sellerOrder = r.grp(agreement, "SellerOrderReferencedDocument");
    if (sellerOrder) {
      set(invoice, "salesOrderReference", r.ram(sellerOrder, "IssuerAssignedID"));
    }
    const buyerOrder = r.grp(agreement, "BuyerOrderReferencedDocument");
    if (buyerOrder) {
      set(invoice, "orderReference", r.ram(buyerOrder, "IssuerAssignedID"));
    }
    const contract = r.grp(agreement, "ContractReferencedDocument");
    if (contract) {
      set(invoice, "contractReference", r.ram(contract, "IssuerAssignedID"));
    }

    const supporting: SupportingDocument[] = [];
    for (const reference of r.grpAll(agreement, "AdditionalReferencedDocument")) {
      const read = readReferencedDocument(r, reference);
      if (read.kind === "object" && read.identifier) {
        invoice.invoicedObjectIdentifier = read.identifier;
      } else if (read.kind === "tender") {
        invoice.tenderOrLotReference = read.document.reference;
      } else {
        supporting.push(read.document);
      }
    }
    if (supporting.length > 0) invoice.supportingDocuments = supporting;

    const project = r.grp(agreement, "SpecifiedProcuringProject");
    if (project) {
      set(invoice, "projectReference", r.ram(project, "ID"));
      // ram:Name is mandatory in the schema and the generator fills it from the
      // reference, so it carries no information of its own.
      const name = firstChild(project, RAM, "Name");
      if (name) {
        if (name.text === invoice.projectReference) r.use(name);
        else {
          r.note(
            name,
            "unknown",
            "The input model holds one project reference (BT-11), read from ram:ID. " +
              "This project name was not carried over.",
          );
        }
      }
    }
  }

  // --- ram:ApplicableHeaderTradeDelivery -----------------------------------
  const delivery = r.grp(transaction, "ApplicableHeaderTradeDelivery");
  if (delivery) {
    const shipTo = r.grp(delivery, "ShipToTradeParty");
    if (shipTo) {
      const identifier =
        readIdentifier(r.ramEl(shipTo, "GlobalID")) ??
        readIdentifier(r.ramEl(shipTo, "ID"));
      if (identifier) invoice.deliverToLocationId = identifier;
      set(invoice, "deliverToName", r.ram(shipTo, "Name"));
      const addressEl = r.grp(shipTo, "PostalTradeAddress");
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
    const event = r.grp(delivery, "ActualDeliverySupplyChainEvent");
    if (event) set(invoice, "deliveryDate", readDate(r, event, "OccurrenceDateTime"));
    const despatch = r.grp(delivery, "DespatchAdviceReferencedDocument");
    if (despatch) {
      set(invoice, "despatchAdviceReference", r.ram(despatch, "IssuerAssignedID"));
    }
    const receipt = r.grp(delivery, "ReceivingAdviceReferencedDocument");
    if (receipt) {
      set(invoice, "receivingAdviceReference", r.ram(receipt, "IssuerAssignedID"));
    }
  }

  // --- ram:ApplicableHeaderTradeSettlement ---------------------------------
  const settlement = r.grp(transaction, "ApplicableHeaderTradeSettlement");
  const declared: DeclaredTotals = { syntax: "cii", specificationIdentifier: customizationId?.trim() ?? "" };
  const defects: DeclaredTotalDefect[] = [];
  // BR-DEC-19/-20/-23 and the BR-DEC document-total rules are written against
  // the serialised decimal, so the count has to be taken while the text is
  // still in hand. See `OverPreciseAmount`.
  const overPrecise: OverPreciseAmount[] = [];
  let summation: XmlElement | undefined;
  if (settlement) {
    invoice.currency = (r.ram(settlement, "InvoiceCurrencyCode") ?? "").toUpperCase();
    const taxCurrency = r.ram(settlement, "TaxCurrencyCode");
    if (taxCurrency !== undefined) {
      invoice.vatAccountingCurrency = taxCurrency.toUpperCase();
    }
    const creditorIdentifier = r.ram(settlement, "CreditorReferenceID");
    const remittance = r.ram(settlement, "PaymentReference");

    const payeeEl = r.grp(settlement, "PayeeTradeParty");
    if (payeeEl) {
      const payee: Payee = { name: r.ram(payeeEl, "Name") ?? "" };
      const identifier =
        readIdentifier(r.ramEl(payeeEl, "GlobalID")) ??
        readIdentifier(r.ramEl(payeeEl, "ID"));
      if (identifier) payee.identifier = identifier;
      const legalOrganization = r.grp(payeeEl, "SpecifiedLegalOrganization");
      if (legalOrganization) {
        const registration = readIdentifier(r.ramEl(legalOrganization, "ID"));
        if (registration) payee.legalRegistrationId = registration;
      }
      invoice.payee = payee;
    }

    const meansEl = r.grp(settlement, "SpecifiedTradeSettlementPaymentMeans");
    const terms = r.grp(settlement, "SpecifiedTradePaymentTerms");
    let mandateReference: string | undefined;
    let debitedAccount: string | undefined;

    if (terms) {
      set(invoice, "paymentTerms", r.ram(terms, "Description"));
      set(invoice, "dueDate", readDate(r, terms, "DueDateDateTime"));
      mandateReference = r.ram(terms, "DirectDebitMandateID");
    }

    if (meansEl) {
      const payment: PaymentInstructions = {
        meansCode: r.ram(meansEl, "TypeCode") ?? "",
      };
      set(payment, "meansName", r.ram(meansEl, "Information"));
      set(payment, "remittanceInformation", remittance);

      const card = r.grp(meansEl, "ApplicableTradeSettlementFinancialCard");
      if (card) {
        const value: PaymentCard = { primaryAccountNumber: r.ram(card, "ID") ?? "" };
        set(value, "holderName", r.ram(card, "CardholderName"));
        payment.card = value;
      }

      // BT-84 and BT-91 each have TWO elements in the CII binding: ram:IBANID
      // when the account is an IBAN, ram:ProprietaryID when it is not. Reading
      // only IBANID left a document that uses the other one with no payment
      // account identifier at all, and BR-61, BR-50 and BR-DE-23-a then all
      // reported a field the document plainly states — three false positives on
      // kosit-testsuite/cius/01.02_comprehensive_test_uncefact.xml alone
      // (benchmark, 2026-08-16). UBL has no such split: BT-84 is
      // cac:PayeeFinancialAccount/cbc:ID whatever kind of account it is, which
      // is why the field on the model is one field and why both elements land
      // in it.
      const debtor = r.grp(meansEl, "PayerPartyDebtorFinancialAccount");
      if (debtor) {
        debitedAccount =
          r.ram(debtor, "IBANID") ?? r.ram(debtor, "ProprietaryID");
      }

      const creditor = r.grp(meansEl, "PayeePartyCreditorFinancialAccount");
      if (creditor) {
        set(
          payment,
          "iban",
          r.ram(creditor, "IBANID") ?? r.ram(creditor, "ProprietaryID"),
        );
        set(payment, "accountName", r.ram(creditor, "AccountName"));
      }

      const institution = r.grp(
        meansEl,
        "PayeeSpecifiedCreditorFinancialInstitution",
      );
      if (institution) set(payment, "bic", r.ram(institution, "BICID"));

      if (
        mandateReference !== undefined ||
        creditorIdentifier !== undefined ||
        debitedAccount !== undefined
      ) {
        const directDebit: NonNullable<PaymentInstructions["directDebit"]> = {};
        set(directDebit, "mandateReference", mandateReference);
        set(directDebit, "creditorIdentifier", creditorIdentifier);
        set(directDebit, "debitedAccount", debitedAccount);
        payment.directDebit = directDebit;
      }

      invoice.payment = payment;
    } else if (
      creditorIdentifier !== undefined ||
      mandateReference !== undefined ||
      debitedAccount !== undefined
    ) {
      r.unmapped.push({
        path: `${settlement.path}/ram:CreditorReferenceID`,
        name: "ram:CreditorReferenceID",
        namespace: RAM,
        kind: "unknown",
        reason:
          "The document carries direct-debit details (BT-89, BT-90 or BT-91) but no " +
          "ram:SpecifiedTradeSettlementPaymentMeans, and the input model only holds " +
          "BG-19 inside the payment instructions.",
        ...(creditorIdentifier !== undefined
          ? { text: creditorIdentifier.slice(0, 200) }
          : {}),
      });
    }

    // The VAT breakdown is recomputed from the lines, so only what the model
    // cannot derive is read here: the exemption reasons (BT-120 / BT-121),
    // which are free text, and BT-7 / BT-8.
    const exemptionReasons: Partial<Record<VatCategory, string>> = {};
    const exemptionReasonCodes: Partial<Record<VatCategory, string>> = {};
    const declaredSubtotals: DeclaredTaxSubtotal[] = [];
    let taxPointDate: string | undefined;
    let taxPointCode: string | undefined;
    for (const tax of r.grpAll(settlement, "ApplicableTradeTax")) {
      // NOT trimmed, unlike UBL: the CII schematron compares ram:CategoryCode
      // literally (`ram:CategoryCode = 'O'`), so " O " is not category O there
      // and must not be here (review, 2026-09-23).
      const category = (r.ram(tax, "CategoryCode") ?? "") as VatCategory;
      r.ram(tax, "TypeCode");
      // BT-116, BT-117, BT-118 and BT-119 are kept as *declared* figures and
      // compared against the computed breakdown. Until 0.4.0 BT-116 and BT-117
      // were noted as "recomputed" and discarded, so a corrupt VAT basis or VAT
      // amount reached `valid: true` with zero errors while KoSIT rejected the
      // same document under BR-S-08 (or its per-category sibling) and BR-CO-14.
      const stated: DeclaredTaxSubtotal = {};
      const group = declaredSubtotals.length + 1;
      if (category !== ("" as VatCategory)) stated.category = category;
      set(stated, "rate", r.num(tax, "RateApplicablePercent"));
      const statedTax = r.numberAt(tax, RAM, "CalculatedAmount");
      const statedTaxable = r.numberAt(tax, RAM, "BasisAmount");
      set(stated, "taxAmount", statedTax?.value);
      set(stated, "taxableAmount", statedTaxable?.value);
      if (statedTax) {
        noteLexicalPrecision(overPrecise, "BT-117", statedTax.lexical, statedTax.xpath, { group });
      }
      if (statedTaxable) {
        noteLexicalPrecision(overPrecise, "BT-116", statedTaxable.lexical, statedTaxable.xpath, { group });
      }
      // Kept even when nothing in it could be read. Every child of
      // ram:ApplicableTradeTax is optional in the CII schema, so a group with
      // only a TypeCode is schema-valid, and KoSIT rejects it under BR-45 to
      // BR-48. Dropping it meant no rule ever saw it (review, 2026-09-23).
      declaredSubtotals.push(stated);
      const reason = r.ram(tax, "ExemptionReason");
      if (reason !== undefined) exemptionReasons[category] = reason;
      const reasonCode = r.ram(tax, "ExemptionReasonCode");
      if (reasonCode !== undefined) exemptionReasonCodes[category] = reasonCode;
      taxPointDate ??= readDate(r, tax, "TaxPointDate", {
        namespace: UDT,
        local: "DateString",
      });
      // BT-8's code list is syntax-specific — CII writes UNTDID 2475 (5, 29,
      // 72) where UBL writes UNTDID 2005 (3, 35, 432). Translated here so the
      // model carries one value and BR-CL-06 asks one question.
      taxPointCode ??= taxPointCodeFromCii(r.ram(tax, "DueDateTypeCode"));
    }
    if (declaredSubtotals.length > 0) declared.subtotals = declaredSubtotals;
    if (Object.keys(exemptionReasons).length > 0) {
      invoice.vatExemptionReasons = exemptionReasons;
    }
    if (Object.keys(exemptionReasonCodes).length > 0) {
      invoice.vatExemptionReasonCodes = exemptionReasonCodes;
    }
    set(invoice, "taxPointDate", taxPointDate);

    const period = r.grp(settlement, "BillingSpecifiedPeriod");
    if (period || taxPointCode !== undefined) {
      const invoicingPeriod = period ? readPeriod(r, period) : {};
      // BT-8 has no element of its own in CII: it rides inside every VAT
      // breakdown group as ram:DueDateTypeCode.
      set(invoicingPeriod, "descriptionCode", taxPointCode);
      invoice.invoicingPeriod = invoicingPeriod;
    }

    const allowances: DocumentAllowanceCharge[] = [];
    const charges: DocumentAllowanceCharge[] = [];
    for (const entry of r.grpAll(settlement, "SpecifiedTradeAllowanceCharge")) {
      const charge = isCharge(r, entry);
      (charge ? charges : allowances).push(readDocumentAllowanceCharge(r, entry));
    }
    if (allowances.length > 0) invoice.allowances = allowances;
    if (charges.length > 0) invoice.charges = charges;

    summation = r.grp(
      settlement,
      "SpecifiedTradeSettlementHeaderMonetarySummation",
    );
    if (summation) {
      readSettlementAmounts(r, summation, "cii", RAM, invoice, defects, overPrecise);

      // BT-110 and BT-111 are one element twice over, told apart only by
      // @currencyID. The VAT accounting currency is BT-6.
      //
      // ⚠ Matching on @currencyID alone is wrong when BT-6 equals BT-5, which
      // is legal and not rare. The *first* element then matched BT-111, so
      // `declared.taxAmount` was never set and BR-CO-14 silently did not run —
      // a corrupt BT-110 validated as `valid: true`. BT-110 is mandatory and
      // BT-111 is not, so position decides the ambiguous case: the first
      // TaxTotalAmount is always BT-110, and only a later one can be BT-111.
      // When the two currencies genuinely differ, @currencyID still decides,
      // so a document that writes BT-111 first is read correctly too.
      const accountingCurrency = invoice.vatAccountingCurrency;
      const currenciesDiffer =
        accountingCurrency !== undefined &&
        accountingCurrency !== invoice.currency?.toUpperCase();
      let taxTotalIndex = 0;
      // ⚠ A SECOND SILENCE LIVED HERE UNTIL 0.7.2. This loop opened with
      // `const value = Number(amount.text.trim()); if (!Number.isFinite(value))
      // continue;` — so `<ram:TaxTotalAmount>12,34</ram:TaxTotalAmount>` was
      // skipped, `declared.taxAmount` stayed undefined, BR-CO-14 had nothing to
      // compare and never ran, and the element was already consumed by
      // `ramAll` so the unmapped sweep did not mention it either. The document
      // came back `valid: true` with zero findings while KoSIT rejected it as
      // cvc-datatype-valid.1.2.1. The reads now go through
      // `readDeclaredTotalValue`, the same path BT-106/109/112/115 have taken
      // since 0.6.0, so an empty or unreadable VAT total is recorded as a
      // defect and reported as ATW-DECLARED-TOTAL-NOT-A-NUMBER.
      //
      // WHICH TERM IS DECIDED BEFORE THE VALUE IS READ, and the order matters:
      // the old `continue` ran before `taxTotalIndex` was incremented, so an
      // unreadable first amount made the *second* one look like the first and a
      // readable BT-111 was then filed as BT-110. Position is a fact about the
      // document, not about whether the text parses.
      const invoiceCurrency = invoice.currency;
      let inInvoiceCurrency = 0;
      for (const amount of r.ramAll(summation, "TaxTotalAmount")) {
        const currencyId = attr(amount, "currencyID")?.toUpperCase();
        if (invoiceCurrency && attr(amount, "currencyID") === invoiceCurrency) inInvoiceCurrency += 1;
        const inAccountingCurrency =
          accountingCurrency !== undefined &&
          currencyId === accountingCurrency &&
          (currenciesDiffer || taxTotalIndex > 0);
        taxTotalIndex += 1;
        // A third amount in the document currency, after BT-110 has already
        // been read, is neither term. It was ignored before this change and is
        // ignored now: recording a defect against BT-110 for an element that is
        // not BT-110 would put a wrong business term in the finding.
        if (!inAccountingCurrency && declared.taxAmount !== undefined) continue;
        const value = readDeclaredTotalValue(
          r,
          amount,
          inAccountingCurrency ? TAX_AMOUNT_ACCOUNTING_TERM : TAX_AMOUNT_TERM,
          amount.path,
          defects,
          // CII BR-DEC-13/15 compare decimal values. Trailing zeroes
          // and surrounding XML space do not change the number of cents.
          /\.\d{0,2}0*[ \t\r\n]*$/.test(amount.text) ? undefined : overPrecise,
        );
        if (value === undefined) continue;
        if (inAccountingCurrency) {
          invoice.taxAmountInAccountingCurrency = value;
        } else {
          declared.taxAmount = value;
        }
      }
      if (invoiceCurrency) declared.taxTotalsInInvoiceCurrency = inInvoiceCurrency;
    }

    const preceding: PrecedingInvoiceReference[] = [];
    for (const reference of r.grpAll(settlement, "InvoiceReferencedDocument")) {
      const entry: PrecedingInvoiceReference = {
        invoiceNumber: r.ram(reference, "IssuerAssignedID") ?? "",
      };
      set(
        entry,
        "issueDate",
        readDate(r, reference, "FormattedIssueDateTime", {
          namespace: QDT,
          local: "DateTimeString",
        }),
      );
      preceding.push(entry);
    }
    if (preceding.length > 0) invoice.precedingInvoices = preceding;

    const account = r.grp(
      settlement,
      "ReceivableSpecifiedTradeAccountingAccount",
    );
    if (account) set(invoice, "buyerAccountingReference", r.ram(account, "ID"));
  }

  // BG-22 document totals. Read outside the `settlement` branch and through
  // `readDeclaredTotal`, because the interesting cases are the ones where the
  // element — or the whole summation group, or the settlement group above it —
  // is not there at all, and `set` skips `undefined`, which turned "the
  // document does not state BT-115" into "the caller did not supply BT-115".
  //
  // ⚠ On the missing-group case this library is deliberately stricter than the
  // CII schematron. BR-12..15 are written there with
  // `//ram:SpecifiedTradeSettlementHeaderMonetarySummation` as their context,
  // so removing the group removes the context node and the four assertions
  // never evaluate — KoSIT rejects such a document under BR-CO-15 alone
  // (verified 2026-08-14, validator 1.6.2 / XRechnung 3.0.2). The verdict
  // agrees; the citation is ours. The EN 16931 rule text says the invoice shall
  // have BT-106, and it does not, and the UBL binding of the same rules reaches
  // the same conclusion — via the XSD, which makes the block mandatory.
  //
  // THE GROUP CAN BE MISSING AT EITHER OF TWO LEVELS, and both land here: no
  // `ram:SpecifiedTradeSettlementHeaderMonetarySummation`, or no
  // `ram:ApplicableHeaderTradeSettlement` to hold one. The loop runs outside the
  // `settlement` branch precisely so the second case is not quieter than the
  // first — a document missing the whole settlement group states no totals
  // either, and reporting four presence findings for the lighter omission and
  // none for the heavier one would be under-detection exactly where the file is
  // most broken. `transaction` cannot be missing at this point: the function
  // returns early above when it is, with no lines and no settlement to read, and
  // BR-16 is the finding that document deserves.
  const settlementPath =
    settlement?.path ?? `${transaction.path}/ram:ApplicableHeaderTradeSettlement`;
  const summationPath =
    summation?.path ??
    `${settlementPath}/ram:SpecifiedTradeSettlementHeaderMonetarySummation`;
  for (const term of DECLARED_TOTAL_TERMS) {
    readDeclaredTotal(
      r,
      summation,
      term,
      term.cii,
      `${summationPath}/ram:${term.cii}`,
      declared,
      defects,
      RAM,
      overPrecise,
    );
  }
  if (defects.length > 0) declared.defects = defects;
  if (Object.keys(declared).length > 0) invoice.declaredTotals = declared;

  const readLines = r
    .grpAll(transaction, "IncludedSupplyChainTradeLineItem")
    .map((line) => readLine(r, line));
  invoice.lines = readLines.map((read) => read.line);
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
  if (readLines.some((read) => read.declaredNetAmount !== undefined)) {
    declared.lineNetAmounts = readLines.map((read) => read.declaredNetAmount);
    invoice.declaredTotals = declared;
  }

  r.sweep(root);

  const result: ParsedInvoice = { invoice, unmapped: r.unmapped };
  if (customizationId !== undefined) result.customizationId = customizationId;
  if (profileId !== undefined) result.profileId = profileId;
  return result;
}

/**
 * BT-24 → profile.
 *
 * Note what this cannot tell you: Factur-X's EN 16931 profile and plain core
 * EN 16931 state the *same* identifier, `urn:cen.eu:en16931:2017`, so a
 * `facturx-en16931` document reads back as `en16931`. Nothing is lost —
 * `facturx-en16931` reaches exactly the core rule set, and re-generating from
 * the parsed input produces the identical document — but if you need the
 * distinction, keep it yourself.
 */
function profileFor(
  customizationId: string | undefined,
  r: Reader,
  root: XmlElement,
): Profile {
  const path = `${root.path}/rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID`;

  if (customizationId === undefined) {
    r.unmapped.push({
      path,
      name: "ram:ID",
      namespace: RAM,
      kind: "unknown",
      reason:
        'The document states no specification identifier (BT-24), so the profile was ' +
        'set to "en16931" — the core rules only. If this document is meant to be an ' +
        "XRechnung CII invoice, set invoice.profile yourself before validating, or the " +
        "CIUS rules will not run.",
    });
    return "en16931";
  }

  const exact = PROFILE_BY_CUSTOMIZATION_ID[customizationId.trim()];
  if (exact) return exact;

  const guess: Profile = customizationId.toLowerCase().includes("xrechnung")
    ? "xrechnung-cii"
    : "en16931";
  r.unmapped.push({
    path,
    name: "ram:ID",
    namespace: RAM,
    kind: "unknown",
    reason:
      `"${customizationId.slice(0, 120)}" is not a specification identifier (BT-24) this ` +
      `build knows. The profile was set to "${guess}" from the text of the identifier. ` +
      `Check that, because the profile decides which CIUS rules run.`,
    text: customizationId.slice(0, 200),
  });
  return guess;
}
