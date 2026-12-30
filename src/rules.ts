import { financialReview, requiresFinancialReview } from "./financial-review.js";
import { reviewDependencies, compareAmounts, compareTotals, ambiguousSource, unsafeOperands, withholdAmounts, type AmountPair } from "./amount-correction.js";
import { trimXmlSpace } from "./xml-reader.js";
import {lineMatches, sourceLines} from "./line-arithmetic.js";
import { generateXRechnungUBL } from "./generate.js";
import { parseXml, ParseError } from "./xml-parse.js";
import { peppolUblHeader, sourceVatRates } from "./source-rules.js";
import { dateFeedback } from "./date-feedback.js";
import { COUNTRY_CODES_SET } from "./codelists/country.js";
import { decimalVat, VAT_RATE_DECIMALS, effectiveRate, effectiveAllowanceChargeRate, round2, roundTo, sumAmounts, toCents } from "./totals.js";
import { DEFAULT_INVOICE_TYPE_CODE, documentNoun, isCreditNote, xpathRoot } from "./document-type.js";
import { documentRules, thirdPartyPayments } from "./document-rules.js";
import { extendedRules } from "./rules-extended.js";
import { defaultsRules } from "./rules-defaults.js";
import { expandDefaults } from "./defaults.js";
import {
  sellerTaxIdentified,
  allowanceChargesOf,
  CATEGORY_RULE_INFIX,
  linesOf,
  fractionReason,
  looksLikeFractionRate,
  makeRuleContext,
  isXr3Document,
  isXrCvd,
  isXrExtension,
  percentFromFraction,
  totalsOutcomeOf,
  withinAbsoluteTolerance,
  withinSignedTolerance,
  withinUblBaseTolerance,
} from "./rule-kit.js";
import type { RuleContext, RuleFn } from "./rule-kit.js";
import type {
  InvoiceFacts,
  InvoiceInput,
  InvoiceLine,
  Party,
  TeachingError,
  VatCategory,
} from "./types.js";

/**
 * Input-level business rules, evaluated before XML generation.
 *
 * Each rule mirrors an official EN 16931 / XRechnung CIUS / Peppol rule ID, and
 * the message paraphrases the *normative* text of that rule — so the same
 * identifiers appear in our errors, in a KoSIT report, and on our docs pages.
 * Rule text was taken from:
 *   - ConnectingEurope/eInvoicing-EN16931 `ubl/schematron/abstract/EN16931-model.sch`
 *   - itplr-kosit/xrechnung-schematron `src/validation/schematron/ubl/XRechnung-UBL-validation.sch`
 *   - OpenPEPPOL/peppol-bis-invoice-3 `rules/sch/PEPPOL-EN16931-UBL.sch`
 *
 * A rule returns one TeachingError, a list of them (for per-line rules), or null.
 */

// `RuleFn` used to be declared here as well as in rule-kit.ts — two structurally
// identical one-line aliases, which stayed interchangeable only for as long as
// neither changed. Adding the run cache's second parameter is exactly the change
// that would have pulled them apart (`inputRules` composes `baseInputRules` from
// this file with `extendedRules` from the families, so the two types have to be
// the same type), so the local copy is gone and rule-kit.ts is the one place a
// rule's shape is written down.

const DOCS = "https://attestwire.com/rules";

/**
 * Where a *library limitation* (as opposed to a regulation rule) is documented.
 * Findings that carry an `ATW-` rule id are ours, not the regulator's.
 */
const LIMITS_DOCS = "https://github.com/attestwire/en16931#not-implemented-yet";

/**
 * Categories whose `-08` rule compares EXACTLY, per syntax, as the CEN
 * schematrons write it (read from CEN-EN16931-UBL.sch / -CII.sch, Peppol
 * 3.0.20). The two bindings disagree: UBL is exact for the zero-rate
 * categories and ±1 for S, L, M; CII is the other way round, except O,
 * which is exact in both. JSON input has no syntax and keeps ±1.
 */
const EXACT_08: Record<"ubl" | "cii", ReadonlySet<string>> = {
  ubl: new Set(["Z", "E", "AE", "K", "G", "O"]),
  cii: new Set(["S", "O", "L", "M"]),
};

/** Categories whose `-09` rule requires the stated VAT amount to be exactly 0. */
const ZERO_TAX_09: ReadonlySet<string> = new Set(["Z", "E", "AE", "K", "G", "O"]);

/**
 * Categories whose breakdown group CII's BR-CO-17 never reaches.
 * CEN-EN16931-CII.sch puts BR-CO-17 in the rule for every header
 * `ram:ApplicableTradeTax`, and the rules for L, M and O take that same
 * element as context earlier in the pattern. A Schematron pattern gives a node
 * to the first rule that matches it, so the later rule is suppressed there
 * (Saxon's SVRL says so: `svrl:suppressed-rule`). In UBL the category rules
 * sit on another element and BR-CO-17 reaches every group.
 */
const CII_BR_CO_17_SUPPRESSED: ReadonlySet<string> = new Set(["L", "M", "O"]);

const XRECHNUNG_PROFILES = new Set(["xrechnung-ubl", "xrechnung-cii"]);
const isXRechnung = (inv: InvoiceInput) => XRECHNUNG_PROFILES.has(inv.profile);
const isPeppol = (inv: InvoiceInput) => inv.profile === "peppol-bis-3";

const blank = (v: string | undefined | null): boolean =>
  v === undefined || v === null || String(v).trim() === "";

/**
 * BR-DE-28's email shape, `$XR-EMAIL-REGEX` in KoSIT's `common.sch`, verbatim.
 * Deliberately permissive on the local part and strict about the domain having
 * at least one non-empty dot-separated label.
 */
const EMAIL_SHAPE = /^[^@\s]+@([^@.\s]+\.)+[^@.\s]+$/;

/**
 * The country prefixes BR-CO-09 admits on a VAT identifier: every ISO 3166-1
 * alpha-2 code, plus Greece's "EL" derogation.
 *
 * ⚠ This set is NOT the same as BR-CL-14's, and the two must not be merged or
 * derived from one another. BR-CL-14 checks a *country code* element and does
 * not admit "EL"; BR-CO-09 checks the *prefix of a VAT number* and does. That
 * one-element difference is the whole reason a Greek invoice is well formed
 * with BT-31 = "EL123456789" and BT-40 = "GR" at the same time. Collapsing the
 * two sets breaks Greece in one direction or the other.
 *
 * Verified against the XRechnung 3.0.2 configuration
 * (`EN16931-UBL-validation.xsl`): BR-CO-09's literal list is 252 codes and
 * BR-CL-14's is 251, the difference is exactly "EL", and BR-CL-14's list is
 * `COUNTRY_CODES` element for element.
 *
 * Until 0.4.0 this was `/^(EL|[A-Z]{2})/`, which only asserted "two letters".
 * A made-up prefix such as "ZZ123456789" passed here and was rejected by
 * KoSIT under this same rule id — a false `valid: true` on a compliance
 * check, which is the worst direction for the error to point.
 */
const VAT_PREFIX_CODES: ReadonlySet<string> = new Set([
  ...COUNTRY_CODES_SET,
  "EL",
]);

/**
 * ⚠ The two syntaxes do not agree, and this build must not pretend they do.
 *
 * UBL (`EN16931-UBL-validation.xsl`, BR-CO-09):
 *
 *     contains(' 1A AD … ZW ', substring(cbc:CompanyID, 1, 2))
 *
 * CII (`EN16931-CII-validation.xsl`, BR-CO-09):
 *
 *     contains(' 1A AD … ZW ', concat(' ', substring(., 1, 2), ' '))
 *
 * Three differences follow, all of them observed against KoSIT 1.6.2 with the
 * XRechnung 3.0.2 configuration:
 *
 *  1. **The CII needle is space-wrapped; the UBL needle is not.** In UBL the
 *     two characters are looked for anywhere in the list *including across a
 *     token boundary*, so `"D "` matches (it is inside `"AD "`) and `" D"`
 *     matches (it is inside `" DE"`). A VAT number written `"D E123456789"` or
 *     `" DE123456789"` is therefore genuinely **accepted by KoSIT in UBL and
 *     rejected in CII**. That is not a defect in the schematron we get to
 *     round off; it is the rule.
 *  2. **Neither test folds case, and neither strips whitespace.** Until this
 *     fix we did both, up front, so `"de123456789"` reported `valid: true`
 *     here and was rejected by KoSIT under BR-CO-09 in *both* syntaxes.
 *  3. **The two literal lists are not the same list.** UBL carries `SS` and
 *     not `AN`; CII carries `AN` and not `SS`. Both are 252 tokens.
 *
 * The lists are built from `COUNTRY_CODES` (the BR-CL-14 codelist, 251 codes,
 * generated from the same upstream artefact) plus the documented deltas.
 * `src/rules.test.ts` pins both against the schematron literals, verbatim.
 *
 * Note the `contains` semantics are independent of token order: the only
 * two-character substrings of `' A B C '` are the tokens themselves, each
 * token's last character followed by a space, and a space followed by each
 * token's first character. Rebuilding the list in a different order cannot
 * change any verdict.
 */
const brCo09List = (tokens: readonly string[]): string =>
  ` ${tokens.join(" ")} `;

/** UBL BR-CO-09: BR-CL-14's codes, plus `EL`, minus nothing. */
const UBL_VAT_PREFIX_LIST = brCo09List([...VAT_PREFIX_CODES]);

/** CII BR-CO-09: the same, but with `AN` present and `SS` absent. */
const CII_VAT_PREFIX_LIST = brCo09List(
  [...VAT_PREFIX_CODES].filter((c) => c !== "SS").concat("AN"),
);

/**
 * Syntaxes a profile can be emitted in. `en16931` is the awkward one: both
 * `generateXRechnungUBL` and `generateCii` accept it, so an input carrying it
 * may become either document and has to satisfy both rules. Reporting only the
 * laxer of the two would hand a caller `valid: true` on an input that KoSIT
 * rejects the moment they call the other generator.
 */
const SYNTAXES_FOR_PROFILE: Record<string, readonly ("ubl" | "cii")[]> = {
  "xrechnung-ubl": ["ubl"],
  "peppol-bis-3": ["ubl"],
  "xrechnung-cii": ["cii"],
  "facturx-en16931": ["cii"],
  en16931: ["ubl", "cii"],
};

/**
 * BR-CO-09 exactly as the schematron evaluates it, per syntax.
 *
 * `substring(x, 1, 2)` on a value shorter than two characters returns what
 * there is; `slice(0, 2)` does the same. No trimming, no case folding — see
 * the note above.
 */
const vatPrefixAcceptedBy = (syntax: "ubl" | "cii", value: string): boolean => {
  const prefix = value.slice(0, 2);
  return syntax === "ubl"
    ? UBL_VAT_PREFIX_LIST.includes(prefix)
    : CII_VAT_PREFIX_LIST.includes(` ${prefix} `);
};

/**
 * Which syntaxes would refuse this VAT identifier under BR-CO-09. Empty means
 * every syntax the profile can be emitted in accepts it.
 */
const vatPrefixRejectedBy = (
  profile: string,
  value: string,
): readonly ("ubl" | "cii")[] =>
  (SYNTAXES_FOR_PROFILE[profile] ?? ["ubl", "cii"]).filter(
    (syntax) => !vatPrefixAcceptedBy(syntax, value),
  );
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Human-readable names for the VAT categories, used in generated messages. */
const CATEGORY_NAMES: Record<VatCategory, string> = {
  B: "Italian split payment",
  S: "Standard rated",
  Z: "Zero rated",
  E: "Exempt from VAT",
  AE: "Reverse charge",
  K: "Intra-community supply",
  G: "Export outside the EU",
  O: "Not subject to VAT",
  L: "Canary Islands general indirect tax (IGIC)",
  M: "Tax on production, services and imports in Ceuta and Melilla (IPSI)",
};

const err = (e: TeachingError): TeachingError => e;

const usesCategory = (inv: InvoiceInput, cat: VatCategory): boolean =>
  linesOf(inv).some((l) => l?.vatCategory === cat);



// ---------------------------------------------------------------------------
// Data-driven rule families
// ---------------------------------------------------------------------------

/**
 * BR-{S,Z,E,IC,G}-02: a line in these categories requires the seller to be
 * tax-identified. Same shape, but each category fails for a different business
 * reason, so each carries its own message rather than a templated one.
 */
const SELLER_TAX_ID_RULES: {
  category: VatCategory;
  rule: string;
  why: string;
  /**
   * True where the rule text admits only BT-31 or BT-63, and *not* BT-32 —
   * which is BR-IC-02 and BR-G-02. Everything else takes any of the three.
   */
  vatIdOnly?: boolean;
}[] = [
  {
    category: "S",
    rule: "BR-S-02",
    why: "You are charging VAT, so the tax authority must be able to trace the VAT you collected back to a registered taxable person.",
  },
  {
    category: "Z",
    rule: "BR-Z-02",
    why: "Zero-rating is a VAT treatment, not the absence of VAT — the supply is still inside the VAT system and the supplier must be identified.",
  },
  {
    category: "E",
    rule: "BR-E-02",
    why: "An exemption is claimed against a specific national provision, which only a registered taxable person can invoke.",
  },
  {
    // ⚠ Finding 13. BR-AE-02 has two halves and only the buyer half was
    // enforced, so an `en16931` or `peppol-bis-3` invoice with reverse-charge
    // lines and no seller identifier at all returned `valid: true` with zero
    // errors. Only XRechnung caught it, and then under the wrong id (BR-DE-16).
    //
    // The seller half is in the EN 16931 schematron, not a CIUS, so it applies
    // to every profile. Verbatim from `EN16931-UBL-validation.xsl`, the rule
    // fires unless
    //   exists(//cac:AccountingSupplierParty/cac:Party/cac:PartyTaxScheme/cbc:CompanyID)
    //   or exists(//cac:TaxRepresentativeParty/cac:PartyTaxScheme[…'VAT']/cbc:CompanyID)
    // — note the seller half takes *any* PartyTaxScheme, so BT-32 satisfies it,
    // which is why this is not a `vatIdOnly` rule.
    category: "AE",
    rule: "BR-AE-02",
    why: "Under reverse charge you charge no VAT, but the supply is still yours and the authority still has to attribute it to you — the buyer's self-assessed input is matched against a named supplier.",
  },
  {
    category: "K",
    rule: "BR-IC-02",
    vatIdOnly: true,
    why: "An intra-community supply is zero-rated only if both parties are VAT-registered in different member states; your identifier is half of that proof.",
  },
  {
    category: "G",
    rule: "BR-G-02",
    vatIdOnly: true,
    why: "Export zero-rating must be attributable to a registered exporter for the customs/VAT reconciliation to work.",
  },
  {
    category: "L",
    rule: "BR-AF-02",
    why: "IGIC is the Canary Islands' own indirect tax, charged instead of VAT because the archipelago sits outside the EU VAT area. It is still a tax you collect on the state's behalf, so the state still has to be able to trace it to a registered person.",
  },
  {
    category: "M",
    rule: "BR-AG-02",
    why: "IPSI is the indirect tax levied in Ceuta and Melilla, which are likewise outside the EU VAT area. As with IGIC, the tax is real and collected, so the identifier requirement is the same as for a standard-rated supply.",
  },
];

/**
 * BR-{Z,E,AE,IC,G}-05: these categories fix the line VAT rate (BT-152) at zero.
 * A non-zero rate here is almost always a copy-paste from a standard-rated line.
 */
const ZERO_RATE_LINE_RULES: { category: VatCategory; rule: string }[] = [
  { category: "Z", rule: "BR-Z-05" },
  { category: "E", rule: "BR-E-05" },
  { category: "AE", rule: "BR-AE-05" },
  { category: "K", rule: "BR-IC-05" },
  { category: "G", rule: "BR-G-05" },
];

/** BR-DE-3/4/8/9: XRechnung makes city and post code mandatory on both parties. */
const DE_ADDRESS_RULES: {
  rule: string;
  party: "seller" | "buyer";
  key: "city" | "postalCode";
  field: `BT-${number}`;
  label: string;
}[] = [
  { rule: "BR-DE-3", party: "seller", key: "city", field: "BT-37", label: "Seller city" },
  { rule: "BR-DE-4", party: "seller", key: "postalCode", field: "BT-38", label: "Seller post code" },
  { rule: "BR-DE-8", party: "buyer", key: "city", field: "BT-52", label: "Buyer city" },
  { rule: "BR-DE-9", party: "buyer", key: "postalCode", field: "BT-53", label: "Buyer post code" },
];

/** BR-DE-5/6/7: the seller contact group is mandatory in full, not in part. */
const DE_CONTACT_RULES: {
  rule: string;
  key: "name" | "phone" | "email";
  field: `BT-${number}`;
  label: string;
  fix: string;
  example: string;
}[] = [
  {
    rule: "BR-DE-5",
    key: "name",
    field: "BT-41",
    label: "Seller contact point",
    fix: 'Set seller.contact.name to the person or desk that answers invoice queries — a department name such as "Buchhaltung" is acceptable.',
    example: `"contact": { "name": "Buchhaltung" }`,
  },
  {
    rule: "BR-DE-6",
    key: "phone",
    field: "BT-42",
    label: "Seller contact telephone number",
    fix: "Set seller.contact.phone to a reachable number in international format.",
    example: `"contact": { "phone": "+49 30 1234567" }`,
  },
  {
    rule: "BR-DE-7",
    key: "email",
    field: "BT-43",
    label: "Seller contact email address",
    fix: "Set seller.contact.email to a monitored mailbox — this is where the authority sends invoice queries.",
    example: `"contact": { "email": "rechnungen@example.de" }`,
  },
];

/** BR-DE-17: XRechnung narrows UNTDID 1001 to this set. */
const DE_INVOICE_TYPE_CODES = new Set([
  "326", // partial invoice
  "380", // commercial invoice
  "381", // credit note
  "384", // corrected invoice
  "389", // self-billed invoice
  "875", // partial construction invoice
  "876", // partial final construction invoice
  "877", // final construction invoice
]);

// ---------------------------------------------------------------------------
// Rule set
// ---------------------------------------------------------------------------

const baseInputRules: RuleFn[] = [
  // --- BR-02..BR-16: mandatory document-level fields -----------------------

  // BR-02: An Invoice shall have an Invoice number (BT-1).
  (inv) =>
    blank(inv.invoiceNumber)
      ? err({
          rule: "BR-02",
          field: "BT-1",
          severity: "fatal",
          message:
            "An invoice must have an invoice number (BT-1). It is the identifier the buyer, your accounts-receivable ledger and the tax authority all use to refer to this one document, so it must be unique within your numbering sequence.",
          fix: "Set invoiceNumber to your next sequential invoice identifier. Do not reuse a number, even for a document you later cancel — issue a credit note instead.",
          example: `"invoiceNumber": "2026-000142"`,
          xpath: "/ubl:Invoice/cbc:ID",
          docsUrl: `${DOCS}/BR-02`,
        })
      : null,

  // BR-03: An Invoice shall have an Invoice issue date (BT-2).
  (inv, ctx) => {
    if (blank(inv.issueDate)) {
      return err({
        rule: "BR-03",
        field: "BT-2",
        severity: "fatal",
        message:
          "An invoice must have an issue date (BT-2). The issue date fixes the VAT period the invoice falls into and starts the payment clock.",
        fix: 'Set issueDate to the date you issued the document, as an ISO 8601 calendar date ("YYYY-MM-DD"). UBL forbids a time component here.',
          example: `"issueDate": "2026-08-09"`,
        xpath: "/ubl:Invoice/cbc:IssueDate",
        docsUrl: `${DOCS}/BR-03`,
        ...dateFeedback("issueDate", inv.issueDate, ctx?.document),
      });
    }
    if (!ISO_DATE.test(inv.issueDate)) {
      return err({
        rule: "BR-03",
        field: "BT-2",
        severity: "fatal",
        message: `The issue date (BT-2) must be a plain ISO 8601 calendar date, but "${inv.issueDate}" is not in YYYY-MM-DD form. UBL types this element as xs:date, so a timestamp, a locale format such as 09.08.2026, or a trailing "Z" all fail schema validation before any business rule runs.`,
        // Until 2026-09-24 this suggested new Date(x).toISOString().slice(0, 10),
        // which converts to UTC first: a Date built at midnight in Berlin comes
        // out as the day before. The calendar-date finding already warned of it.
        fix: "Write the date as YYYY-MM-DD before assigning it. From a JavaScript Date, build it from the date's own calendar fields (getFullYear(), getMonth() + 1 and getDate(), each zero-padded) rather than with toISOString(), which converts to UTC first and can move the date back a day.",
        example: `"issueDate": "2026-08-09"`,
        xpath: "/ubl:Invoice/cbc:IssueDate",
        docsUrl: `${DOCS}/BR-03`,
        ...dateFeedback("issueDate", inv.issueDate, ctx?.document),
      });
    }
    return null;
  },

  // BR-05: An Invoice shall have an Invoice currency code (BT-5).
  (inv) =>
    blank(inv.currency) || !/^[A-Za-z]{3}$/.test(inv.currency)
      ? err({
          rule: "BR-05",
          field: "BT-5",
          severity: "fatal",
          message: `An invoice must have a currency code (BT-5) from ISO 4217, but ${
            blank(inv.currency) ? "none was provided" : `"${inv.currency}" is not a three-letter code`
          }. Every monetary amount in the document is interpreted against this code.`,
          fix: 'Set currency to the three-letter ISO 4217 alphabetic code, e.g. "EUR". Use the code, not the symbol.',
          example: `"currency": "EUR"`,
          xpath: "/ubl:Invoice/cbc:DocumentCurrencyCode",
          docsUrl: `${DOCS}/BR-05`,
        })
      : null,

  // BR-06: An Invoice shall contain the Seller name (BT-27).
  (inv) =>
    blank(inv.seller?.name)
      ? err({
          rule: "BR-06",
          field: "BT-27",
          severity: "fatal",
          message:
            "An invoice must contain the seller name (BT-27) — the name under which you are registered, not a brand or trading style, unless you also supply the registered name separately.",
          fix: "Set seller.name. If you invoice under a trading name, put the registered name in seller.legalName so both appear in the document.",
          example: `"seller": { "name": "Acme GmbH" }`,
          xpath: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:PartyName/cbc:Name",
          docsUrl: `${DOCS}/BR-06`,
        })
      : null,

  // BR-07: An Invoice shall contain the Buyer name (BT-44).
  (inv) =>
    blank(inv.buyer?.name)
      ? err({
          rule: "BR-07",
          field: "BT-44",
          severity: "fatal",
          message:
            "An invoice must contain the buyer name (BT-44). Without it the recipient cannot prove the invoice was addressed to them, which is a condition of deducting the input VAT.",
          fix: "Set buyer.name to the legal name of the organisation being billed, exactly as they gave it to you.",
          example: `"buyer": { "name": "Kunde GmbH" }`,
          xpath: "/ubl:Invoice/cac:AccountingCustomerParty/cac:Party/cac:PartyName/cbc:Name",
          docsUrl: `${DOCS}/BR-07`,
        })
      : null,

  // BR-08 / BR-10: postal address groups must be present.
  (inv) => {
    const out: TeachingError[] = [];
    if (!inv.seller?.address) {
      out.push({
        rule: "BR-08",
        field: "BG-5",
        severity: "fatal",
        message:
          "An invoice must contain the seller postal address (BG-5). It establishes the place of supply, which determines which country's VAT rules apply.",
        fix: "Set seller.address with at least city, postalCode and countryCode.",
        example: `"address": { "city": "Berlin", "postalCode": "10115", "countryCode": "DE" }`,
        xpath: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:PostalAddress",
        docsUrl: `${DOCS}/BR-08`,
      });
    }
    if (!inv.buyer?.address) {
      out.push({
        rule: "BR-10",
        field: "BG-8",
        severity: "fatal",
        message:
          "An invoice must contain the buyer postal address (BG-8). For cross-border supplies it is what distinguishes a domestic sale from a reverse-charge or intra-community one.",
        fix: "Set buyer.address with at least city, postalCode and countryCode.",
        example: `"address": { "city": "Wien", "postalCode": "1010", "countryCode": "AT" }`,
        xpath: "/ubl:Invoice/cac:AccountingCustomerParty/cac:Party/cac:PostalAddress",
        docsUrl: `${DOCS}/BR-10`,
      });
    }
    return out;
  },

  // BR-09 / BR-11: country codes are mandatory inside those addresses.
  (inv) => {
    const out: TeachingError[] = [];
    const check = (
      party: Party | undefined,
      rule: string,
      field: `BT-${number}`,
      who: string,
      path: string,
    ) => {
      const code = party?.address?.countryCode;
      // With no address, BR-08 / BR-10 report it. In UBL, BR-09 / BR-11 are
      // scoped to the address and so do not fire as well; in CII they are
      // asserted from the document root and do (differential test, 2026-09-23).
      if (!party?.address && inv.declaredTotals?.syntax !== "cii") return;
      if (blank(code) || !/^[A-Za-z]{2}$/.test(code!)) {
        out.push({
          rule,
          field,
          severity: "fatal",
          message: `The ${who} postal address must contain a ${who} country code (${field}) as an ISO 3166-1 alpha-2 code${
            blank(code) ? ", but none was provided" : `, but "${code}" is not a two-letter code`
          }. This code drives the place-of-supply and reverse-charge logic downstream.`,
          fix: `Set ${who === "seller" ? "seller" : "buyer"}.address.countryCode to the two-letter code, e.g. "DE" for Germany and "GR" for Greece — "GR" is the ISO 3166-1 code EN 16931 requires here, while "EL" is only the prefix Greek VAT identifiers (BT-31/BT-48) carry and is not a valid country code for BT-40 or BT-55, where BR-CL-14 rejects it.`,
          example: `"countryCode": "DE"`,
          xpath: path,
          docsUrl: `${DOCS}/${rule}`,
        });
      }
    };
    check(
      inv.seller,
      "BR-09",
      "BT-40",
      "seller",
      "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:PostalAddress/cac:Country/cbc:IdentificationCode",
    );
    check(
      inv.buyer,
      "BR-11",
      "BT-55",
      "buyer",
      "/ubl:Invoice/cac:AccountingCustomerParty/cac:Party/cac:PostalAddress/cac:Country/cbc:IdentificationCode",
    );
    return out;
  },

  // BR-16: An Invoice shall have at least one Invoice line (BG-25).
  (inv) =>
    linesOf(inv).length === 0
      ? err({
          rule: "BR-16",
          field: "BG-25",
          severity: "fatal",
          message:
            "An invoice must have at least one invoice line (BG-25). A document with no lines has no taxable supply to describe, so it cannot be an invoice — even if its totals are zero.",
          fix: "Add at least one entry to lines. To invoice a flat fee, use quantity 1 with unitCode \"C62\" (one) and the fee as unitPrice.",
          example: `"lines": [{ "id": "1", "description": "Retainer", "quantity": 1, "unitCode": "C62", "unitPrice": 500, "vatCategory": "S", "vatRate": 19 }]`,
          xpath: "/ubl:Invoice/cac:InvoiceLine",
          docsUrl: `${DOCS}/BR-16`,
        })
      : null,

  // BR-CO-26: the seller must be identifiable.
  //
  // The rule names exactly three terms: the seller identifier (BT-29), the
  // seller legal registration identifier (BT-30) and the seller VAT identifier
  // (BT-31). Any one of them satisfies it.
  //
  // ⚠ THIS CHECK USED TO READ A DIFFERENT LIST, and it was wrong in both
  // directions at once. It accepted BT-32, the seller tax registration
  // identifier, which the rule does not name — so a document identified only
  // by a national tax number passed here and was rejected downstream. And it
  // ignored BT-29, which the rule does name — so a document identified by a
  // GLN or a national organisation number, and by nothing else, was rejected
  // here and accepted downstream. The message underneath already listed the
  // right three terms, which is how the mismatch was found: the prose and the
  // code disagreed.
  (inv) =>
    inv.seller &&
    blank(inv.seller.identifier?.value) &&
    blank(inv.seller.legalRegistrationId) &&
    blank(inv.seller.vatId)
      ? err({
          rule: "BR-CO-26",
          field: ["BT-29", "BT-30", "BT-31"],
          severity: "fatal",
          message:
            "In order for the buyer to automatically identify you, the invoice must carry at least one of the seller identifier (BT-29), seller legal registration identifier (BT-30) or seller VAT identifier (BT-31). A name and address alone are not machine-resolvable to a supplier record.",
          fix: "Set seller.vatId (BT-31) if you are VAT-registered, otherwise seller.legalRegistrationId (BT-30) such as your commercial-register number.",
          example: `"seller": { "vatId": "DE123456789", "legalRegistrationId": "HRB 12345" }`,
          docsUrl: `${DOCS}/BR-CO-26`,
        })
      : null,

  // --- BR-21..BR-27: per-line mandatory fields -----------------------------

  (inv) => {
    const out: TeachingError[] = [];
    for (const [index, line] of linesOf(inv).entries()) {
      const at = `/ubl:Invoice/cac:InvoiceLine[${index + 1}]`;
      const where = `Line ${index + 1}${line.id ? ` (id "${line.id}")` : ""}`;

      if (blank(line.id)) {
        out.push({
          rule: "BR-21",
          field: "BT-126",
          severity: "fatal",
          message: `${where} has no invoice line identifier (BT-126). Every line needs an identifier that is unique within the document, because allowances, charges and dispute references all point at lines by this value.`,
          fix: 'Set line.id. Sequential strings ("1", "2", "3") are conventional and sufficient.',
          example: `"id": "1"`,
          xpath: `${at}/cbc:ID`,
          docsUrl: `${DOCS}/BR-21`,
        });
      }

      if (typeof line.quantity !== "number" || Number.isNaN(line.quantity)) {
        out.push({
          rule: "BR-22",
          field: "BT-129",
          severity: "fatal",
          message: `${where} has no invoiced quantity (BT-129). The quantity is a required factor of the line net amount, so it must be present even when it is 1.`,
          fix: "Set line.quantity to a number. For a flat fee or a subscription period, use 1.",
          example: `"quantity": 10`,
          xpath: `${at}/cbc:InvoicedQuantity`,
          docsUrl: `${DOCS}/BR-22`,
        });
      }

      if (blank(line.unitCode)) {
        out.push({
          rule: "BR-23",
          field: "BT-130",
          severity: "fatal",
          message: `${where} has no unit of measure code (BT-130). EN 16931 requires a code from UN/ECE Recommendation 20, not a free-text unit — "hours" is not valid, "HUR" is.`,
          fix: 'Set line.unitCode to the UN/ECE Rec 20 code: "HUR" hours, "DAY" days, "H87" pieces, "C62" one (a unit of anything), "MTR" metres, "KGM" kilograms, "MON" months. resolveUnitCode() turns a unit word such as "Stk" or "hours" into its code.',
          example: `"unitCode": "HUR"`,
          xpath: `${at}/cbc:InvoicedQuantity/@unitCode`,
          docsUrl: `${DOCS}/BR-23`,
        });
      }

      if (blank(line.description)) {
        out.push({
          rule: "BR-25",
          field: "BT-153",
          severity: "fatal",
          message: `${where} has no item name (BT-153). The buyer must be able to tell what was supplied from the invoice alone; an internal SKU in place of a name does not satisfy this.`,
          fix: "Set line.description to a short human-readable item name, and put any longer explanation in line.longDescription (BT-154).",
          example: `"description": "Senior engineering consultancy"`,
          xpath: `${at}/cac:Item/cbc:Name`,
          docsUrl: `${DOCS}/BR-25`,
        });
      }

      if (typeof line.unitPrice !== "number" || Number.isNaN(line.unitPrice)) {
        out.push({
          rule: "BR-26",
          field: "BT-146",
          severity: "fatal",
          message: `${where} has no item net price (BT-146). The net price is the price after any line discount and excluding VAT.`,
          fix: "Set line.unitPrice to the net unit price, excluding VAT.",
          example: `"unitPrice": 150`,
          xpath: `${at}/cac:Price/cbc:PriceAmount`,
          docsUrl: `${DOCS}/BR-26`,
        });
      } else if (line.unitPrice < 0) {
        out.push({
          rule: "BR-27",
          field: "BT-146",
          severity: "fatal",
          message: `${where} has a negative item net price (BT-146: ${line.unitPrice}). The net price must never be negative — EN 16931 models reductions as allowances, not as negative prices.`,
          // This fix field pointed at a credit note, then stopped pointing at
          // one on 2026-08-09 because the build could not emit one, and now
          // points at one again. The rule for it has not changed: name only
          // paths that work. All three of these do.
          fix: 'Make unitPrice positive and express the reduction as a line allowance instead — line.allowances[] carries the amount (BT-136), an optional base amount and percentage (BT-137/BT-138) and a reason (BT-139/BT-140), and it is subtracted from the line net amount for you. That is the mechanism EN 16931 intends here. To reverse a supply entirely, issue a credit note: set invoiceTypeCode to "381" and state the amounts positively, with precedingInvoices naming the invoice you are crediting (BT-25). The document type, not the sign, is what conveys the direction. "384" (corrected invoice) is the third option, for a process that replaces the earlier document rather than adjusting it.',
          example: `"unitPrice": 150`,
          xpath: `${at}/cac:Price/cbc:PriceAmount`,
          docsUrl: `${DOCS}/BR-27`,
        });
      }
    }
    return out;
  },

  // --- BR-CO-09: VAT identifier country prefixes ---------------------------
  //
  // The rule names three identifiers, not two: the Seller VAT identifier
  // (BT-31), the Seller tax representative VAT identifier (BT-63) and the
  // Buyer VAT identifier (BT-48). BT-63 was left out until 0.4.0 on the belief
  // that the input model had no BG-11 group. It has carried
  // `taxRepresentative` since 0.2.0 — see types.ts — so an unprefixed
  // representative number passed here and was then rejected by KoSIT.
  //
  // The schematron context differs by syntax — `//cac:PartyTaxScheme[…'VAT']`
  // in UBL, `//ram:SpecifiedTaxRegistration/ram:ID[@schemeID='VA']` in CII —
  // and so does the test itself. See `vatPrefixAcceptedBy` above: this build
  // used to fold case and strip whitespace before the lookup, and the
  // schematron does neither, so `"de123456789"` was reported valid here and
  // rejected by KoSIT in both syntaxes.
  (inv) => {
    const out: TeachingError[] = [];
    const check = (
      value: string | undefined,
      field: `BT-${number}`,
      who: string,
      path: string,
      example: string,
    ) => {
      // Deliberately NOT `blank()`. The generators emit the identifier element
      // whenever the string is truthy, so a value of `" "` reaches the
      // document and the schematron context fires on it. Probed: `" "` is
      // rejected by KoSIT under BR-CO-09 in CII and accepted in UBL (the
      // unwrapped needle finds a space in the list), and `""` emits no element
      // at all and is accepted by both.
      if (value === undefined || value === null || value === "") return;
      const raw = value;
      const rejectedBy = vatPrefixRejectedBy(inv.profile, raw);
      if (rejectedBy.length > 0) {
        // The prefix exactly as the schematron sees it: no trimming, no
        // upper-casing. Reporting the folded form would describe a value the
        // validator never looks at.
        const prefix = raw.slice(0, 2);
        // Several different failures wear the same rule id, and they need
        // different sentences. A number with no prefix at all ("123456789") is
        // self-evident once named. A number whose prefix *looks* like a country
        // and is not ("ZZ123456789") is not: without saying that the prefix is
        // looked up in the code list, the reader sees two capital letters where
        // the message asks for two capital letters.
        const looksLikeACode = /^[A-Z]{2}$/.test(prefix);
        const upper = prefix.toUpperCase();
        // A lower-case or space-broken prefix is the commonest way to trip
        // this, and the least obvious: the value looks right to a human.
        const casing =
          !looksLikeACode && /^[A-Za-z]{2}$/.test(prefix) && VAT_PREFIX_CODES.has(upper)
            ? ` The lookup is case-sensitive — "${upper}" is in the list and "${prefix}" is not, so write the prefix in capitals.`
            : "";
        const spacing =
          casing === "" && /\s/.test(prefix)
            ? ` The first two characters are "${prefix}" — there is whitespace inside the prefix. The lookup takes the first two characters literally and does not strip it.`
            : "";
        // "UK" is the one wrong prefix common enough to be worth naming: it is
        // reserved in ISO 3166-1 and never assigned, so a British VAT number
        // written "UK123456789" is refused for that reason alone.
        const detail = casing || spacing || (
          !looksLikeACode
            ? ""
            : prefix === "UK"
              ? ` The United Kingdom is "GB" in ISO 3166-1 — "UK" is a reserved code and is in no version of the list.`
              : ` The prefix is looked up in the code list, not just checked for being two letters, and "${prefix}" is not in it.`
        );
        // When the two syntaxes disagree, say which one refuses it rather than
        // leaving the caller to discover it on the other generator.
        const syntaxNote =
          rejectedBy.length === 1 && (SYNTAXES_FOR_PROFILE[inv.profile]?.length ?? 0) > 1
            ? ` This value is refused in ${rejectedBy[0] === "cii" ? "CII" : "UBL"} syntax and accepted in the other: the two schematrons word the same rule differently, and the "en16931" profile can be emitted as either, so it has to satisfy both.`
            : "";
        out.push({
          rule: "BR-CO-09",
          field,
          severity: "fatal",
          message: `The ${who} VAT identifier (${field}) must start with a country prefix in accordance with ISO 3166-1 alpha-2, but "${value}" does not.${detail}${syntaxNote} Greece is the one exception: it uses the prefix "EL" rather than "GR".`,
          fix: `Prefix the number with the issuing country's two-letter code — a German number 123456789 becomes "DE123456789". Store it prefixed; do not add the prefix only at render time.`,
          example,
          xpath: path,
          docsUrl: `${DOCS}/BR-CO-09`,
        });
      }
    };
    check(
      inv.seller?.vatId,
      "BT-31",
      "seller",
      "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:PartyTaxScheme/cbc:CompanyID",
      `"vatId": "DE123456789"`,
    );
    check(
      inv.buyer?.vatId,
      "BT-48",
      "buyer",
      "/ubl:Invoice/cac:AccountingCustomerParty/cac:Party/cac:PartyTaxScheme/cbc:CompanyID",
      `"vatId": "DE123456789"`,
    );
    check(
      inv.taxRepresentative?.vatId,
      "BT-63",
      "seller tax representative",
      "/ubl:Invoice/cac:TaxRepresentativeParty/cac:PartyTaxScheme/cbc:CompanyID",
      `"taxRepresentative": { "name": "Fiscal Rep France SARL", "vatId": "FR12345678901" }`,
    );
    return out;
  },

  // --- VAT category consistency --------------------------------------------

  // BR-S-02 / BR-Z-02 / BR-E-02 / BR-IC-02 / BR-G-02: seller must be tax-identified.
  //
  // Not one predicate: the categories differ in *which* identifiers they
  // accept, and 0.1.x got two of them wrong by treating them as one. BR-S-02,
  // BR-Z-02, BR-E-02 and BR-AE-02 admit the seller tax registration identifier
  // (BT-32) as an alternative to the VAT identifier; BR-IC-02 and BR-G-02 do
  // not — a national tax number is not evidence of VAT registration, and
  // zero-rating an intra-community supply or an export is lawful only against a
  // VAT identifier (BT-31) or a tax representative's (BT-63). A seller with a
  // Steuernummer and no USt-IdNr. passed here and was rejected by the
  // regulator's own validator.
  (inv, ctx) => {
    if (!inv.seller) return null;
    const representativeVatId = inv.taxRepresentative?.vatId;
    const withVatId = !blank(inv.seller.vatId) || !blank(representativeVatId);
    const withAnyTaxId =
      sellerTaxIdentified(inv.seller, ctx) || !blank(representativeVatId);
    const out: TeachingError[] = [];
    for (const spec of SELLER_TAX_ID_RULES) {
      if (!usesCategory(inv, spec.category)) continue;
      if (spec.vatIdOnly ? withVatId : withAnyTaxId) continue;
      out.push({
        rule: spec.rule,
        field: spec.vatIdOnly ? ["BT-31", "BT-63"] : ["BT-31", "BT-32"],
        severity: "fatal",
        message: spec.vatIdOnly
          ? `A line uses VAT category ${spec.category} (${CATEGORY_NAMES[spec.category]}), so the invoice must carry the seller VAT identifier (BT-31) or the seller tax representative VAT identifier (BT-63). Note what is *not* accepted: the seller tax registration identifier (BT-32) satisfies BR-S-02, BR-Z-02, BR-E-02 and BR-AE-02, and does not satisfy this one. A national tax number proves you are registered for tax; it does not prove you are registered for VAT, and only the second justifies zero-rating. ${spec.why}`
          : `A line uses VAT category ${spec.category} (${CATEGORY_NAMES[spec.category]}), so the invoice must carry the seller VAT identifier (BT-31), the seller tax registration identifier (BT-32), or a seller tax representative (BG-11). ${spec.why}`,
        fix: spec.vatIdOnly
          ? 'Set seller.vatId to your VAT identifier (e.g. "DE123456789"). If you are registered through a fiscal representative, set taxRepresentative instead — name, vatId and address, all three (BR-18, BR-19, BR-56). A Steuernummer in seller.taxRegistrationId will not satisfy this category.'
          : 'Set seller.vatId (e.g. "DE123456789"). If you are not VAT-registered but have a national tax number, set seller.taxRegistrationId instead.',
        example: `"seller": { "vatId": "DE123456789" }`,
        docsUrl: `${DOCS}/${spec.rule}`,
      });
    }
    return out;
  },

  // BR-AE-02: reverse charge requires identifiers on BOTH sides.
  (inv) => {
    if (!usesCategory(inv, "AE")) return null;
    const buyerIdentified =
      !blank(inv.buyer?.vatId) || !blank(inv.buyer?.legalRegistrationId);
    if (buyerIdentified) return null;
    return err({
      rule: "BR-AE-02",
      field: ["BT-48", "BT-47"],
      severity: "fatal",
      message:
        "A line uses VAT category AE (reverse charge), so the invoice must contain the buyer VAT identifier (BT-48) and/or the buyer legal registration identifier (BT-47). Under reverse charge the buyer accounts for the VAT themselves, and the tax authority matches your zero-rated output against their self-assessed input using that identifier.",
      fix: "Set buyer.vatId to your client's VAT number — validate it against VIES on the invoice date and keep the response. If the number is invalid at the time of supply, the liability stays with you.",
      example: `"buyer": { "vatId": "ATU12345678" }`,
      docsUrl: `${DOCS}/BR-AE-02`,
    });
  },

  // BR-IC-02: intra-community supply requires the buyer's VAT ID specifically.
  (inv) => {
    if (!usesCategory(inv, "K")) return null;
    if (!blank(inv.buyer?.vatId)) return null;
    return err({
      rule: "BR-IC-02",
      field: "BT-48",
      severity: "fatal",
      message:
        "A line uses VAT category K (intra-community supply), which requires the buyer VAT identifier (BT-48) — a legal registration number is not a substitute here. Zero-rating an intra-community supply is only lawful if the customer is VAT-registered in another member state and you can evidence that number.",
      fix: "Set buyer.vatId to the customer's VAT number in the destination member state, verify it via VIES, and retain the confirmation with the invoice.",
      example: `"buyer": { "vatId": "FR12345678901" }`,
      docsUrl: `${DOCS}/BR-IC-02`,
    });
  },

  // BR-IC-12: intra-community supply requires a deliver-to country code.
  (inv) =>
    usesCategory(inv, "K") && blank(inv.deliverTo?.countryCode)
      ? err({
          rule: "BR-IC-12",
          field: "BT-80",
          severity: "fatal",
          message:
            "An invoice with an intra-community supply (category K) must state the deliver-to country code (BT-80). The zero rate depends on the goods physically leaving your member state, so the destination has to be on the document.",
          fix: 'Set deliverTo.countryCode to the ISO 3166-1 alpha-2 code of the destination member state — it must differ from the seller country. Under XRechnung you must also supply deliverTo.city and deliverTo.postalCode (BR-DE-10, BR-DE-11).',
          example: `"deliverTo": { "city": "Lyon", "postalCode": "69001", "countryCode": "FR" }`,
          xpath: "/ubl:Invoice/cac:Delivery/cac:DeliveryLocation/cac:Address/cac:Country/cbc:IdentificationCode",
          docsUrl: `${DOCS}/BR-IC-12`,
        })
      : null,

  // BR-IC-11: intra-community supply requires a delivery date or invoicing period.
  //
  // The official test is `string-length(ActualDeliveryDate) > 1 or
  // exists(InvoicePeriod/*)`. Until 2026-09-23 only BT-72 was checked, so a
  // K invoice that stated its period and no delivery date was rejected here
  // and accepted by KoSIT (7 documents in the ZUGFeRD corpus).
  (inv) =>
    usesCategory(inv, "K") &&
    blank(inv.deliveryDate) &&
    blank(inv.invoicingPeriod?.startDate) &&
    blank(inv.invoicingPeriod?.endDate) &&
    blank(inv.invoicingPeriod?.descriptionCode)
      ? err({
          rule: "BR-IC-11",
          field: "BT-72",
          severity: "fatal",
          message:
            "An invoice with an intra-community supply (category K) must state the actual delivery date (BT-72) or an invoicing period (BG-14). The delivery date determines the period in which the supply is reported on your recapitulative statement.",
          fix: 'Set deliveryDate to the date the goods left, as "YYYY-MM-DD", or state the invoicing period (invoicingPeriod.startDate and endDate) the supplies fall in.',
          example: `"deliveryDate": "2026-08-05"`,
          xpath: "/ubl:Invoice/cac:Delivery/cbc:ActualDeliveryDate",
          docsUrl: `${DOCS}/BR-IC-11`,
        })
      : null,

  // BR-S-05: standard-rated lines need a rate greater than zero.
  (inv) => {
    const out: TeachingError[] = [];
    for (const [index, line] of linesOf(inv).entries()) {
      if (line.vatCategory !== "S") continue;
      const rate = line.vatRate;
      // Judged as written: BT-152 has two decimals, so 1e-300 goes out as
      // 0.00 and the document then fails the rule this let it through.
      if (typeof rate === "number" && Number.isFinite(rate) && roundTo(rate, VAT_RATE_DECIMALS) > 0) continue;
      out.push({
        rule: "BR-S-05",
        field: "BT-152",
        severity: "fatal",
        message: `Line ${index + 1} uses VAT category S (standard rated), so the invoiced item VAT rate (BT-152) must be greater than zero, but it is ${
          rate === undefined ? "missing" : typeof rate === "number" && rate > 0 ? `${rate}, which is written as 0.00 at two decimals` : rate
        }. A zero rate with category S is contradictory — if you genuinely charge no VAT, the category is Z, E, AE, K, G or O, and each of those has different evidencing requirements.`,
        fix: 'Set line.vatRate to the applicable percentage as a number (19 for the German standard rate, 7 for the reduced rate). If no VAT is due, change vatCategory instead of setting the rate to 0.',
        example: `"vatCategory": "S", "vatRate": 19`,
        xpath: `/ubl:Invoice/cac:InvoiceLine[${index + 1}]/cac:Item/cac:ClassifiedTaxCategory/cbc:Percent`,
        docsUrl: `${DOCS}/BR-S-05`,
      });
    }
    return out;
  },

  // BR-{Z,E,AE,IC,G}-05: these categories fix the rate at zero.
  (inv, ctx) => {
    const out: TeachingError[] = [];
    for (const [index, line] of linesOf(inv).entries()) {
      const spec = ZERO_RATE_LINE_RULES.find(
        (s) => s.category === line.vatCategory,
      );
      if (!spec) continue;
      // Generation supplies zero by default. An exported invoice has to
      // state the rate itself, even if no tax is due.
      if (line.vatRate === 0 || (line.vatRate === undefined && !ctx?.document)) continue;
      out.push({
        rule: spec.rule,
        field: "BT-152",
        severity: "fatal",
        message: `Line ${index + 1} uses VAT category ${spec.category} (${CATEGORY_NAMES[spec.category]}), so the invoiced item VAT rate (BT-152) must be 0, but it is ${line.vatRate ?? "missing"}. No VAT is charged on this line, so any non-zero rate would make the document's VAT breakdown disagree with its totals.`,
        fix: ctx?.document ? "Check the line’s VAT category. If it is correct, include an explicit zero rate in the exported line." : `Set line.vatRate to 0 (or omit it) for category ${spec.category}. If you did mean to charge ${line.vatRate}% VAT, the category should be S instead.`,
        example: `"vatCategory": "${spec.category}", "vatRate": 0`,
        xpath: `/ubl:Invoice/cac:InvoiceLine[${index + 1}]/cac:Item/cac:ClassifiedTaxCategory/cbc:Percent`,
        docsUrl: `${DOCS}/${spec.rule}`,
      });
    }
    return out;
  },

  // BR-O-05 / BR-O-02: "not subject to VAT" is the strictest category.
  (inv) => {
    const out: TeachingError[] = [];
    if (!usesCategory(inv, "O")) return out;

    for (const [index, line] of linesOf(inv).entries()) {
      if (line.vatCategory !== "O") continue;
      if (line.vatRate === undefined) continue;
      out.push({
        rule: "BR-O-05",
        field: "BT-152",
        severity: "fatal",
        message: `Line ${index + 1} uses VAT category O (not subject to VAT), so it must not carry an invoiced item VAT rate (BT-152) at all — not even 0. "Outside the scope of VAT" means the transaction has no rate, which is a different statement from "the rate is zero".`,
        fix: "Remove vatRate from this line. If the supply is inside the scope of VAT but taxed at 0%, use category Z instead.",
        example: `"vatCategory": "O"`,
        xpath: `/ubl:Invoice/cac:InvoiceLine[${index + 1}]/cac:Item/cac:ClassifiedTaxCategory/cbc:Percent`,
        docsUrl: `${DOCS}/BR-O-05`,
      });
    }

    if (!blank(inv.seller?.vatId) || !blank(inv.buyer?.vatId)) {
      out.push({
        rule: "BR-O-02",
        field: ["BT-31", "BT-48"],
        severity: "fatal",
        message:
          "This invoice uses VAT category O (not subject to VAT), so it must not contain the seller VAT identifier (BT-31), the seller tax representative VAT identifier (BT-63) or the buyer VAT identifier (BT-48). Quoting a VAT number on a transaction declared outside the scope of VAT is self-contradictory, and BR-O-11/BR-O-12 further forbid mixing category O with any other category on the same document.",
        fix: "Remove seller.vatId and buyer.vatId from an invoice that uses category O. If some lines really are within the scope of VAT, they belong on a separate invoice.",
        docsUrl: `${DOCS}/BR-O-02`,
      });
    }
    return out;
  },

  // BR-E-10: exempt breakdowns need a reason; there is no standard default text.
  (inv, ctx) =>
    !ctx?.document && usesCategory(inv, "E") &&
    blank(inv.vatExemptionReasons?.E) &&
    blank(inv.vatExemptionReasonCodes?.E)
      ? err({
          rule: "BR-E-10",
          field: ["BT-120", "BT-121"],
          severity: "fatal",
          message:
            'A VAT breakdown with category E (exempt from VAT) must have a VAT exemption reason code (BT-121) or reason text (BT-120). Unlike reverse charge or export, "exempt" has no single standard wording — the exemption is granted by a specific provision, and the buyer and the auditor both need to know which one you are relying on.',
          fix: 'Set vatExemptionReasons.E to the statutory reason, ideally naming the provision, e.g. "Steuerbefreit nach §4 Nr. 21 UStG" or "Exempt under Article 132 of Directive 2006/112/EC". A VATEX code in vatExemptionReasonCodes.E satisfies the rule on its own, and is the machine-checkable form: "VATEX-EU-132-1I" for education.',
          example: `"vatExemptionReasons": { "E": "Exempt under Article 132(1)(i) of Directive 2006/112/EC" }`,
          xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:TaxExemptionReason",
          docsUrl: `${DOCS}/BR-E-10`,
        })
      : null,

  // --- BR-CO-* arithmetic, checked against caller-declared totals -----------

  (inv, ctx) => {
    const declared = inv.declaredTotals;
    if (!declared || linesOf(inv).length === 0) return null;

    const outcome = totalsOutcomeOf(inv, ctx);
    // a malformed line is already reported by BR-22 / BR-26
    if (outcome.threw) return null;
    const computed = outcome.totals;

    const out: TeachingError[] = [];
    const compare = (
      declaredValue: number | undefined,
      computedValue: number,
      rule: string,
      field: `BT-${number}`,
      formula: string,
      why: string,
      /**
       * How the expected figure was arrived at, for the message. The three
       * chained totals (BR-CO-13/-15/-16) are checked against the document's
       * OWN stated summands, not against the line arithmetic — see
       * {@link stated} — so "the invoice lines compute to" would be a lie
       * there.
       */
      source = "the invoice lines compute to",
    ) => {
      // `typeof NaN === "number"`, and round2 throws on a non-finite input, so
      // a declared total of NaN or Infinity used to take down the whole rule
      // run with an unhandled RangeError instead of producing findings. The
      // value is reported as ATW-DECLARED-TOTAL-NOT-FINITE in rules-decimals.ts.
      if (typeof declaredValue !== "number" || !Number.isFinite(declaredValue)) return;
      if (round2(declaredValue) === computedValue) return;
      const delta = round2(round2(declaredValue) - computedValue);
      out.push({
        rule,
        field,
        severity: "fatal",
        ...compareTotals(inv.currency, field, declaredValue, computedValue),
        ...(field==="BT-115" ? {xpath:`${xpathRoot(inv)}/cac:LegalMonetaryTotal/cbc:PayableAmount`} : {}),
        message: `${rule} requires ${formula}. You declared ${round2(declaredValue).toFixed(2)} for ${field}, but ${source} ${computedValue.toFixed(2)} — a difference of ${delta > 0 ? "+" : ""}${delta.toFixed(2)} ${inv.currency}. ${why}`,
        fix: (field === "BT-106" ? "Round each line to 2 decimals first, then add the line amounts. "
          : field === "BT-109" ? "Start with the sum of the lines. Subtract invoice discounts and add invoice charges. "
          : field === "BT-110" ? "Round the VAT for each group to two decimals, then add those amounts. "
          : field === "BT-112" ? "Add the VAT total to the amount before VAT. "
          : "Confirm cleared payments in the ledger before changing the balance. If a deposit is disputed, wait for proof. Start with the total including VAT. Subtract prepayments and add the signed rounding amount. " +
            (rule === "BR-DEX-09" ? "Include signed third-party payments. " : "")) +
          "Check those figures against your records. Correct the source entry or total that disagrees and check the invoice again.",
        example: `"declaredTotals": { "${field === "BT-106" ? "lineExtensionAmount" : field === "BT-109" ? "taxExclusiveAmount" : field === "BT-110" ? "taxAmount" : field === "BT-112" ? "taxInclusiveAmount" : "payableAmount"}": ${computedValue.toFixed(2)} }`,
        docsUrl: `${DOCS}/${rule}`,
      });
    };

    // One finding per rule id per document. The schematron defines BR-CO-10 and
    // BR-CO-14 once each, and each of them is a sum: BT-106 = Σ BT-131 and
    // BT-110 = Σ BT-117. When the document states its own summands, the
    // stated-versus-stated check in the next rule is the one that matches what
    // KoSIT does — it sums what is written on the lines and in the breakdown,
    // not what they ought to compute to — so it owns the id and this
    // derived-value twin stands down rather than emitting a second finding
    // under the same name with a different delta. A caller reading
    // `errors: ['BR-CO-14', 'BR-CO-14']` sees one rule contradicting itself.
    //
    // Nothing is lost by standing down: the only document the stated check
    // passes and this one would fail is one whose lines are internally
    // consistent with a stated total but whose own arithmetic is wrong, which
    // is PEPPOL-EN16931-R120 (reported per line) and is not a BR-CO-10
    // violation at all — KoSIT accepts it under BR-CO-10.
    const statesLineNetAmounts =
      declared.lineNetAmounts?.some(
        (value) => typeof value === "number" && Number.isFinite(value),
      ) ?? false;
    const statesGroupTaxAmounts =
      declared.subtotals?.some(
        (sub) => typeof sub.taxAmount === "number" && Number.isFinite(sub.taxAmount),
      ) ?? false;

    if (!statesLineNetAmounts) {
      compare(
        declared.lineExtensionAmount,
        computed.lineExtensionAmount,
        "BR-CO-10",
        "BT-106",
        "the sum of invoice line net amounts (BT-106) to equal Σ BT-131",
        "This is a pure addition check, so a mismatch means either a line is missing from your total or a line amount was rounded differently.",
      );
    }
    // --- BR-CO-13 / -15 / -16 are CHAINED totals, and the chain is stated ----
    //
    // Root cause of 74 disagreement cells over 26 documents in the first
    // benchmark run (2026-08-16), every one of them a false positive of ours.
    //
    // These three rules do not re-derive the invoice. They assert an identity
    // between figures the document *states*:
    //
    //     BT-109 = BT-106 − BT-107 + BT-108
    //     BT-112 = BT-109 + BT-110
    //     BT-115 = BT-112 − BT-113 + BT-114
    //
    // We were comparing each declared total against our own recomputation from
    // the line data instead. On a document whose stated totals are internally
    // perfect that is a different question, and it answers differently the
    // moment any line's own arithmetic rounds a cent away from its stated
    // BT-131 — the recomputed BT-106 shifts by 0.01, and the shift then
    // propagates into BT-109, BT-112 and BT-115, so ONE line's rounding emits
    // three fatal findings on a document every official validator accepts.
    // kosit-testsuite/standard/03.01a-INVOICE_uncefact.xml is the worked
    // example: fourteen stated line amounts summing to exactly 687.28 = BT-109,
    // + 117.58 VAT = 804.86 = BT-112, and we said 804.87.
    //
    // The correct reading is the one BR-CO-10 and BR-CO-14 already got (see the
    // note above): a stated summand is the summand. Line-versus-stated is a
    // real check and it is still made — by BR-CO-10 on BT-106, by BR-CO-14 on
    // BT-110, and per line by PEPPOL-EN16931-R120 — so nothing is lost here
    // except three findings that were counting the same cent three times.
    //
    // The fallback to the computed figure is what keeps the JSON path working:
    // a caller who hands us lines and only a `payableAmount` has stated no
    // BT-112 for BR-CO-16 to chain from, and "compute it for me" is precisely
    // what an omitted total means in `InvoiceInput`.
    const stated = (
      value: number | undefined,
      fallback: number,
    ): number => (typeof value === "number" && Number.isFinite(value) ? round2(value) : fallback);

    const CHAINED = "the document's own stated figures give";

    compare(
      declared.taxExclusiveAmount,
      sumAmounts([
        stated(declared.lineExtensionAmount, computed.lineExtensionAmount),
        -stated(declared.allowanceTotalAmount, computed.allowanceTotalAmount),
        stated(declared.chargeTotalAmount, computed.chargeTotalAmount),
      ]),
      "BR-CO-13",
      "BT-109",
      "the invoice total without VAT (BT-109) to equal BT-106 − document allowances (BT-107) + document charges (BT-108)",
      "BT-107 and BT-108 are separate disclosures, not a net figure: a document allowance and a document charge of the same size leave BT-109 unchanged and still both appear. Check that your own BT-109 subtracts the allowances and adds the charges, in that order.",
      CHAINED,
    );
    if (!statesGroupTaxAmounts) {
      compare(
        declared.taxAmount,
        computed.taxAmount,
        "BR-CO-14",
        "BT-110",
        "the invoice total VAT amount (BT-110) to equal Σ VAT category tax amounts (BT-117)",
        "VAT is computed per category-and-rate group and rounded there (BR-CO-17), then summed. Computing VAT on the document total instead of per group is the usual cause of a one-cent break.",
      );
    }
    // The CII binding of BR-CO-15 ends `or GrandTotal = TaxBasisTotal`: a CII
    // invoice whose total with VAT equals its total without passes whatever
    // its VAT total says (differential test, 2026-09-23; see rules-core.ts).
    const ciiNoVat =
      declared.syntax === "cii" &&
      typeof declared.taxInclusiveAmount === "number" &&
      declared.taxInclusiveAmount === declared.taxExclusiveAmount;
    if (!ciiNoVat) compare(
      declared.taxInclusiveAmount,
      sumAmounts([
        stated(declared.taxExclusiveAmount, computed.taxExclusiveAmount),
        stated(declared.taxAmount, computed.taxAmount),
      ]),
      "BR-CO-15",
      "BT-112",
      "the invoice total with VAT (BT-112) to equal BT-109 + BT-110",
      "Check whether one of BT-109 or BT-110 is also flagged above; BR-CO-15 often fails only as a consequence.",
      CHAINED,
    );
    const thirdParty = thirdPartyPayments(inv, ctx);
    if (thirdParty !== undefined && !Number.isFinite(thirdParty)) {
      out.push({
        rule: "BR-DEX-09", field: "BT-115", severity: "fatal",
        message: "A third-party payment amount is missing or is not a finite decimal.",
        fix: "Supply a signed decimal PaidAmount on every PrepaidPayment.",
        docsUrl: `${DOCS}/BR-DEX-09`,
      });
      return out;
    }
    compare(
      declared.payableAmount,
      sumAmounts([
        stated(declared.taxInclusiveAmount, computed.taxInclusiveAmount),
        -computed.paidAmount,
        computed.roundingAmount,
        thirdParty ?? 0,
      ]),
      thirdParty === undefined ? "BR-CO-16" : "BR-DEX-09",
      "BT-115",
      thirdParty !== undefined ? "BT-115 to equal BT-112 − BT-113 + BT-114 + signed third-party payments" :
      "the amount due for payment (BT-115) to equal BT-112 − paid amount (BT-113) + rounding amount (BT-114)",
      "BT-113 (paid amount) is subtracted and BT-114 (rounding amount) is added — and BT-114 is signed, so a rounding-down carries a negative value. The difference alone cannot tell you whether a payment cleared.",
      CHAINED,
    );
    return out;
  },

  // --- BR-CO-10 / BR-*-08 / BR-CO-17 against declared line and group figures
  //
  // Finding 9. `declaredTotals` used to carry only the six document totals, so
  // a stated line net amount (BT-131) and a stated VAT breakdown (BT-116,
  // BT-117) reached nothing: both parsers recorded them as `unmapped`
  // "recomputed" notes and threw the values away. The consequence was a
  // document with three fatal schematron violations — BT-131 77.77 where the
  // arithmetic says 99.99, BT-116 55.55, BT-117 11.11 — validating here as
  // `valid: true` with zero errors, while KoSIT REJECTED it with
  // `[BR-CO-10, BR-CO-14, BR-S-08, PEPPOL-EN16931-R120]` in both syntaxes.
  //
  // Probed 2026-08-12, KoSIT 1.6.2 / XRechnung 3.0.2. The four ids below are
  // the ones the validator actually returned, not the ones the rule text
  // suggests.
  (inv, ctx) => {
    const declared = inv.declaredTotals;
    if (!declared) return null;
    const lines = linesOf(inv);
    if (lines.length === 0) return null;

    const outcome = totalsOutcomeOf(inv, ctx);
    const out: TeachingError[] = [];

    // Peppol's own reading of a line with a missing factor: quantity 1,
    // price 0, base quantity 1 (the `let` defaults in PEPPOL-EN16931-UBL.sch).
    // Used for R120 when the engine cannot compute the lines, which is exactly
    // when a quantity or price is absent; returning early then (as until
    // 2026-09-23) hid 14 R120 findings KoSIT reports.
    const peppolLine = (line: InvoiceLine | undefined): number | undefined => {
      if (!line) return undefined;
      const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
      const base = num(line.baseQuantity, 1) || 1;
      const sum = (entries: { amount?: number }[] | undefined) =>
        (entries ?? []).reduce((t, e) => t + num(e?.amount, 0), 0);
      return round2((num(line.quantity, 1) * num(line.unitPrice, 0)) / base + sum(line.charges) - sum(line.allowances));
    };

    // --- PEPPOL-EN16931-R120: BT-131 = BT-129 × BT-146 / BT-149 − ΣBT-136 + ΣBT-141
    //
    // Gated the way KoSIT gates it. The rule lives in the Peppol schematron,
    // and the XRechnung 3.0.2 configuration embeds it — verified, not assumed:
    // an XRechnung document with a corrupt BT-131 came back carrying this id.
    // The id alone does not imply fatal severity. Plain `en16931` has no equivalent rule, and BR-CO-10 below catches the
    // same corruption there through the sum.
    const declaredLines = declared.lineNetAmounts;
    if (declaredLines && (isPeppol(inv) || isXRechnung(inv))) {
      const sources = sourceLines(ctx?.document?.root);
      for (const [index, stated] of declaredLines.entries()) {
        if (typeof stated !== "number" || !Number.isFinite(stated)) continue;
        const derived = outcome.threw ? peppolLine(lines[index]) : outcome.totals.lineNetAmounts[index];
        if (derived === undefined) continue;
        // KoSIT widens HUF tolerance. OpenPeppol 3.0.21 uses 0.02 for all currencies.
        const hufXr = isXRechnung(inv) && inv.currency?.toUpperCase() === "HUF";
        const slack = hufXr ? 0.5 : 0.02;
        const line = lines[index];
        let pair: AmountPair | undefined;
        if (!line) continue;
        const matched = lineMatches(line, stated, hufXr, sources[index], value => { pair = value; });
        if (matched === null) {
          out.push({
            rule:"ATW-NUMBER-TOO-LARGE", field:"BT-131", severity:"fatal", docsUrl:LIMITS_DOCS,
            message:"The decimals on line "+(index+1)+" are too long to check the net amount safely.",
            fix:"Check the quantity, price and price base. If the precision is intentional, use a validator that supports longer decimals.",
          });
          continue;
        }
        if (matched ?? (Math.abs(stated - derived) <= slack)) continue;
        out.push({
          rule: "PEPPOL-EN16931-R120",
          field: "BT-131",
          // KoSIT v2.6.0 peppol-into-xr.xsl changes this flag to warning.
          severity: isXr3Document(inv, ctx) ? "warning" : "fatal",
          ...compareAmounts(inv.currency, "BT-131", pair, index),
          message: `Line ${line.id ?? index + 1} states a net amount of ${stated}. Its quantity, price, charges and discounts differ from that amount by more than ${slack} ${inv.currency}.`,
          fix: "Confirm the quantity, price, discounts and charges against the order or delivery record before changing the line total. Multiply the quantity by the net price divided by its base quantity. Add line charges and deduct line discounts. Keep the original price precision until you calculate the total.",
          example: `"quantity": ${line?.quantity ?? 1}, "unitPrice": ${line?.unitPrice ?? 0}`,
          xpath: `/ubl:Invoice/cac:InvoiceLine[${index + 1}]/cbc:LineExtensionAmount`,
          docsUrl: `${DOCS}/PEPPOL-EN16931-R120`,
        });
      }
    }

    // Everything below compares against the computed totals. A line the
    // engine cannot compute is already reported by BR-22 / BR-26.
    if (outcome.threw) return out;
    const computed = outcome.totals;

    // --- BR-CO-10: BT-106 = Σ BT-131, using the amounts the document states.
    //
    // The schematron sums what is written on the lines, not what the lines
    // ought to compute to, so when the document states its line amounts they
    // are the summands. Without this, a stated BT-106 that matched the *derived*
    // line total passed while KoSIT compared it against the *stated* one.
    if (declaredLines && declaredLines.some((value) => typeof value === "number")) {
      const statedSum = sumAmounts(declaredLines.filter((v): v is number =>
        typeof v === "number" && Number.isFinite(v)));
      const target =
        typeof declared.lineExtensionAmount === "number" &&
        Number.isFinite(declared.lineExtensionAmount)
          ? round2(declared.lineExtensionAmount)
          : computed.lineExtensionAmount;
      if (statedSum !== target) {
        out.push({
          rule: "BR-CO-10",
          field: "BT-106",
          severity: "fatal",
          ...compareTotals(inv.currency, "BT-106", declared.lineExtensionAmount, statedSum),
          message: `BR-CO-10 requires the sum of invoice line net amounts (BT-106) to equal Σ BT-131. The lines state ${statedSum.toFixed(2)} between them, against a BT-106 of ${target.toFixed(2)} — a difference of ${round2(target - statedSum) > 0 ? "+" : ""}${round2(target - statedSum).toFixed(2)} ${inv.currency}.`,
          fix: `Correct whichever of the two is wrong. The sum is of the *stated* line amounts, each rounded to two decimals first, so a line whose own arithmetic is also wrong shows up separately as PEPPOL-EN16931-R120.`,
          example: `"declaredTotals": { "lineExtensionAmount": ${statedSum.toFixed(2)} }`,
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:LineExtensionAmount",
          docsUrl: `${DOCS}/BR-CO-10`,
        });
      }
    }

    // --- BR-{S,Z,E,AE,IC,G,O,AF,AG}-08 and BR-CO-17, per breakdown group.
    const declaredSubtotals = declared.subtotals;
    if (declaredSubtotals && declaredSubtotals.length > 0) {
      // Compare the buyer's XML as written. Generation rounds rates to two
      // places, but a line at 7.0001% cannot support a breakdown at 7%.
      // The source line total takes precedence over the price calculation:
      // legitimate rounding within R120 can accumulate over many lines.
      const fromXml = declared.syntax !== undefined;
      // Keep the literal CII code for XPath-based rules. For the sum,
      // XML padding alone cannot move a line into a different VAT group.
      const sumCategory = (code: VatCategory | undefined) =>
        declared.syntax === "cii" && typeof code === "string" ? trimXmlSpace(code) as VatCategory : code;
      const rates = fromXml && ctx?.document ? sourceVatRates(inv, ctx.document.root) : undefined;
      const key = (item: object, category: string | undefined, rate: number | undefined) => {
        // Only standard, IGIC and IPSI groups partition their sums by rate.
        // Exempt and zero-rate groups sum by category even on a bad rate.
        if (category !== "S" && category !== "L" && category !== "M") return category ?? "";
        return `${category}|${rate === undefined ? "" : fromXml ? rates?.get(item) ?? rate : round2(rate)}`;
      };
      const groups = new Map<string, bigint>();
      const add = (item: object, category: VatCategory, rate: number | undefined, amount: number) => {
        if (!Number.isFinite(amount)) return;
        const id = key(item, sumCategory(category), rate);
        groups.set(id, (groups.get(id) ?? 0n) + toCents(amount));
      };
      for (const [index, line] of lines.entries()) {
        if (!line) continue;
        const amount = declaredLines?.[index];
        add(line, line.vatCategory, fromXml ? line.vatRate : effectiveRate(line),
          typeof amount === "number" && Number.isFinite(amount) ? amount : computed.lineNetAmounts[index] ?? 0);
      }
      for (const {entry,isCharge} of allowanceChargesOf(inv, ctx)) {
        add(entry, entry.vatCategory, fromXml ? entry.vatRate : effectiveAllowanceChargeRate(entry),
          isCharge ? entry.amount : -entry.amount);
      }

      for (const [groupIndex, stated] of declaredSubtotals.entries()) {
        const category = sumCategory(stated.category);
        const amount = groups.get(key(stated, category, stated.rate));
        const match = amount !== undefined ? {taxableAmount: Number(amount) / 100}
          : fromXml && category ? {taxableAmount: 0} : undefined;

        // BT-116, against what the lines in that group state between them.
        // In UBL the `-08` family's tolerance is the schematron's own ±1 whole
        // unit of currency, signed on both sides (see `withinSignedTolerance`),
        // and comparing exactly would reject documents KoSIT accepts. The CEN
        // CII schematron is not the same: BR-S-08, BR-O-08, BR-AF-08 and
        // BR-AG-08 there test `BasisAmount = round(sum(...))`, exactly, while
        // Z, E, AE, K and G keep the ±1. A differential run against KoSIT on
        // 2026-09-23 found 60 CII documents passed here and rejected there.
        const syntax = inv.declaredTotals?.syntax;
        const exact = syntax !== undefined && EXACT_08[syntax].has(category ?? "S");
        // A UBL rate group needs a matching line or adjustment even if
        // its base is zero. Without that link an empty sum can look correct.
        const missingRate = syntax === "ubl" && !exact && amount === undefined &&
          (category === "S" || category === "L" || category === "M");
        const actual = stated.taxableAmount;
        const agrees = (a: number, b: number) => exact ? round2(a) === round2(b)
          : syntax === "ubl" ? withinUblBaseTolerance(a, b) : withinSignedTolerance(a, b);
        if (
          match && category !== "B" &&
          typeof actual === "number" && Number.isFinite(actual) &&
          (missingRate || !agrees(round2(actual), match.taxableAmount) ||
            (syntax === "ubl" && Math.abs(round2(actual - match.taxableAmount)) === 1))
        ) {
          const rule = category
            ? `BR-${CATEGORY_RULE_INFIX[category] ?? "S"}-08`
            : "BR-S-08";
          const delta = round2(round2(actual) - match.taxableAmount);
          const boundary = !missingRate && agrees(round2(actual), match.taxableAmount);
          out.push({
            rule,
            field: "BT-116",
            severity: boundary ? "warning" : "fatal",
            ...(amount === undefined ? {} : compareTotals(inv.currency, "BT-116", actual, match.taxableAmount, groupIndex)),
            message: missingRate
              ? `No line, allowance or charge uses the rate ${stated.rate ?? "(missing)"}% shown in this VAT breakdown. The rate must also appear on a line or adjustment.`
              : `The VAT breakdown for category ${category ?? "?"}${stated.rate === undefined ? "" : ` at ${stated.rate}%`} states a taxable amount (BT-116) of ${round2(actual).toFixed(2)}. The lines and adjustments come to ${match.taxableAmount.toFixed(2)}, a difference of ${delta > 0 ? "+" : ""}${delta.toFixed(2)}.${exact ? " The taxable amount must match this sum exactly." : ""}` +
                (boundary ? " The reference calculation accepts this difference due to rounding at its tolerance limit. Check the amount before sending." : ""),
            fix: "Check each VAT rate. For each group, add the line amounts and charges, subtract the allowances and compare the result with the taxable amount.",
            example: `"declaredTotals": { "subtotals": [{ "category": "${category ?? "S"}", "taxableAmount": ${match.taxableAmount.toFixed(2)} }] }`,
            xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal/cbc:TaxableAmount",
            docsUrl: `${DOCS}/${rule}`,
          });
        }

        // BT-117, against the group's own stated base and rate.
        //
        // ⚠ The tolerance is a whole unit of currency, not a cent. The
        // schematron writes `abs(BT-117) - 1 < expected and abs(BT-117) + 1 >
        // expected`, with `expected` computed from `abs(BT-116)`, plus a
        // separate branch: where `round(BT-119) = 0`, `round(BT-117)` must be
        // 0. A first draft of this rule used ±0.02 and reported BR-CO-17 on a
        // document KoSIT accepts — the probe caught it. `rules-vat.ts` applies
        // the same helpers to the *computed* breakdown; this applies them to
        // the *stated* one, which is where a parsed document's corruption is.
        // BR-S-09 / BR-AF-09 / BR-AG-09 on the stated group: BT-117 within 1
        // (exclusive) of |BT-116| × BT-119 / 100, rounded to two decimals.
        // BR-CO-17 below tests the same thing under its own id; the official
        // validators report the category id, so both are raised. The two
        // bindings do not round the same number. CEN-EN16931-UBL.sch casts
        // both operands to xs:decimal, so a half cent is exactly half and
        // rounds up, which is `round2`, as BR-CO-17 has it. CEN-EN16931-CII.sch
        // leaves ram:RateApplicablePercent uncast, so XPath multiplies in
        // xs:double, and `Math.round(|BT-116| × BT-119) / 100` is that
        // expression: 1,034.10 at 25% is 258.53 in UBL and 258.52 in CII.
        // Until 2026-10-03 both syntaxes took the CII form, and a UBL document
        // KoSIT accepts failed BR-S-09 (stated-breakdown.test.ts). JSON input
        // has no syntax and takes the decimal value, the one the library
        // computes. In CII, BR-AF-09 and BR-AG-09 are `true()` and never fire.
        if (
          stated.category &&
          (stated.category === "S" ||
            ((stated.category === "L" || stated.category === "M") && inv.declaredTotals?.syntax !== "cii")) &&
          typeof stated.taxAmount === "number" &&
          Number.isFinite(stated.taxAmount) &&
          typeof stated.taxableAmount === "number" &&
          Number.isFinite(stated.taxableAmount) &&
          typeof stated.rate === "number" &&
          Number.isFinite(stated.rate)
        ) {
          const product = Math.abs(stated.taxableAmount) * stated.rate;
          const expected =
            syntax === "cii" ? Math.round(product) / 100 : decimalVat(Math.abs(stated.taxableAmount), stated.rate);
          if (!withinAbsoluteTolerance(stated.taxAmount, expected)) {
            const rule = `BR-${CATEGORY_RULE_INFIX[stated.category] ?? stated.category}-09`;
            out.push({
              rule,
              field: "BT-117",
              severity: "fatal",
              ...compareTotals(inv.currency, "BT-117", stated.taxAmount, stated.taxableAmount < 0 ? -expected : expected, groupIndex),
              message: `The VAT breakdown for category ${stated.category} at ${stated.rate}% states a VAT amount (BT-117) of ${round2(stated.taxAmount).toFixed(2)} ${inv.currency} on a taxable amount of ${round2(stated.taxableAmount).toFixed(2)}, which at that rate is ${(stated.taxableAmount < 0 ? -expected : expected).toFixed(2)}. ${rule} allows a difference of strictly less than 1.00.`,
              fix: "Compute the group's VAT amount from its own taxable amount and rate, and check the rate matches the lines in the group.",
              xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal/cbc:TaxAmount",
              docsUrl: `${DOCS}/${rule}`,
            });
          }
        }

        // BR-{Z,E,AE,IC,G,O}-09: in these categories the stated VAT amount
        // must be exactly 0, in both syntaxes. BR-CO-17 below allowed anything
        // that rounds to 0 (up to 0.49); KoSIT rejects 0.01 (differential
        // test, 2026-09-23).
        if (
          stated.category &&
          ZERO_TAX_09.has(stated.category) &&
          typeof stated.taxAmount === "number" &&
          Number.isFinite(stated.taxAmount) &&
          round2(stated.taxAmount) !== 0
        ) {
          const rule = `BR-${CATEGORY_RULE_INFIX[stated.category] ?? stated.category}-09`;
          out.push({
            rule,
            field: "BT-117",
            severity: "fatal",
            ...compareTotals(inv.currency, "BT-117", stated.taxAmount, 0, groupIndex),
            message: `The VAT breakdown for category ${stated.category} states a VAT amount (BT-117) of ${round2(stated.taxAmount).toFixed(2)} ${inv.currency}. ${rule} requires it to be exactly 0: category ${stated.category} charges no VAT, and no tolerance applies.`,
            fix: `Set the group's VAT amount to 0.00. If VAT is really due on these lines, their category is not ${stated.category}.`,
            xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal/cbc:TaxAmount",
            docsUrl: `${DOCS}/${rule}`,
          });
        }

        // BR-CO-17. CEN-EN16931-CII.sch differs from the UBL binding twice: it
        // writes the tolerance with <= and >=, where UBL and every -09 rule
        // write < and >, and it never reaches a group of category L, M or O
        // (CII_BR_CO_17_SUPPRESSED). With BR-AF-09 and BR-AG-09 `true()` in
        // CII, nothing there checks an L or M group's VAT amount. KoSIT
        // 1.6.3, 2026-10-03 (stated-breakdown.test.ts).
        if (
          typeof stated.taxAmount === "number" &&
          Number.isFinite(stated.taxAmount) &&
          typeof stated.taxableAmount === "number" &&
          Number.isFinite(stated.taxableAmount) &&
          typeof stated.rate === "number" &&
          Number.isFinite(stated.rate) &&
          !(syntax === "cii" && CII_BR_CO_17_SUPPRESSED.has(stated.category ?? ""))
        ) {
          const expected = decimalVat(Math.abs(stated.taxableAmount), stated.rate);
          const bounds = syntax === "cii" ? "inclusive" : "exclusive";
          const ok =
            Math.round(stated.rate) === 0
              ? Math.round(stated.taxAmount) === 0
              : withinAbsoluteTolerance(stated.taxAmount, expected, bounds);
          if (!ok) {
            const signed = decimalVat(stated.taxableAmount, stated.rate);
            out.push({
              rule: "BR-CO-17",
              field: "BT-117",
              severity: "fatal",
              ...(Math.round(stated.rate) === 0 && stated.rate !== 0 ? {} : compareTotals(inv.currency, "BT-117", stated.taxAmount, signed, groupIndex)),
              message: `BR-CO-17 requires the VAT category tax amount (BT-117) to equal BT-116 × (BT-119 / 100). This group states ${round2(stated.taxAmount).toFixed(2)} against a stated taxable amount of ${round2(stated.taxableAmount).toFixed(2)} at ${stated.rate}%, which is ${signed.toFixed(2)} ${inv.currency}. The rule's tolerance is a whole unit of currency, ${bounds === "inclusive" ? "inclusive in the CII binding" : "exclusive"}, so this is outside it.`,
              fix: `${
                looksLikeFractionRate(stated.category, stated.rate)
                  ? `${fractionReason(stated.category)}: if ${stated.rate} is a rate kept as a fraction, the percentage is ${percentFromFraction(stated.rate)}, so correct the rate (BT-119 here, and BT-152 on any line that carries it too) rather than the amount. Otherwise, compute`
                  : "Compute"
              } BT-117 from the group's own BT-116 and BT-119, rounded half-up to two decimals. A rate carrying more decimals than BT-119 is written to is the usual cause: normalise the rate first, then compute the amount from the normalised rate, so the two come from one number.`,
              example: `"vatRate": ${stated.rate}`,
              xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal/cbc:TaxAmount",
              docsUrl: `${DOCS}/BR-CO-17`,
            });
          }
        }
      }

      // --- BR-CO-14: BT-110 = Σ BT-117, over the *stated* groups.
      const statedTaxAmounts = declaredSubtotals.filter(
        (sub) => typeof sub.taxAmount === "number" && Number.isFinite(sub.taxAmount),
      );
      if (statedTaxAmounts.length > 0) {
        const statedSum = sumAmounts(statedTaxAmounts.map(sub => sub.taxAmount!));
        const target =
          typeof declared.taxAmount === "number" && Number.isFinite(declared.taxAmount)
            ? round2(declared.taxAmount)
            : computed.taxAmount;
        if (statedSum !== target) {
          out.push({
            rule: "BR-CO-14",
            field: "BT-110",
            severity: "fatal",
            ...compareTotals(inv.currency, "BT-110", declared.taxAmount, statedSum),
            message: `BR-CO-14 requires the invoice total VAT amount (BT-110) to equal Σ BT-117. The breakdown groups state ${statedSum.toFixed(2)} between them, against a BT-110 of ${target.toFixed(2)} — a difference of ${round2(target - statedSum) > 0 ? "+" : ""}${round2(target - statedSum).toFixed(2)} ${inv.currency}.`,
            fix: `Check each VAT amount (BT-117), its sign and its currency against your records first. Round each group to two decimals and compare their sum with total VAT (BT-110). Correct the source of the difference and check the new export.`,
            example: `"declaredTotals": { "taxAmount": ${statedSum.toFixed(2)} }`,
            xpath: "/ubl:Invoice/cac:TaxTotal/cbc:TaxAmount",
            docsUrl: `${DOCS}/BR-CO-14`,
          });
        }
      }
    }

    return out;
  },

  // --- Electronic addresses (Peppol / XRechnung transport) ------------------

  (inv, ctx) => {
    const out: TeachingError[] = [];
    const relevant = isPeppol(inv) || isXRechnung(inv);
    if (!relevant && !ctx?.document) return out;
    // KoSIT imports R010/R020 as fatal for received XRechnung documents.
    const transportRequired = isPeppol(inv) || isXr3Document(inv, ctx);
    const severity = transportRequired ? "fatal" : "warning";
    const cii = ctx?.document?.root.local === "CrossIndustryInvoice";
    const processPath = cii ? "/rsm:CrossIndustryInvoice/rsm:ExchangedDocumentContext/ram:BusinessProcessSpecifiedDocumentContextParameter/ram:ID"
      : ctx?.document?.root.local === "CreditNote" ? "/cn:CreditNote/cbc:ProfileID" : "/ubl:Invoice/cbc:ProfileID";
    if (transportRequired && ctx?.document && blank(ctx.document.profileId)) {
      out.push({
        rule: "PEPPOL-EN16931-R001", severity: "fatal", field: "BT-23",
        message: "The invoice does not identify its business process (BT-23).",
        fix: "Supply the process identifier agreed with the receiver in ProfileID (UBL) or BusinessProcessSpecifiedDocumentContextParameter/ID (CII).",
        xpath: processPath,
        docsUrl: `${DOCS}/PEPPOL-EN16931-R001`,
      });
    }

    if (isPeppol(inv) && ctx?.document) {
      // OpenPeppol 3.0.21 allows the two French processes in UBL only.
      const id = ctx.document.profileId?.trim();
      const french = !cii && (id === "urn:peppol:france:billing:regulated" ||
        id === "urn:peppol:france:billing:non-regulated");
      if (!french && id !== "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0" &&
          id !== "urn:peppol:bis:billing_with_response") {
        out.push({
          rule: "PEPPOL-EN16931-R007", severity: "fatal", field: "BT-23",
          message: "Peppol cannot route this invoice without a supported billing process identifier (BT-23).",
          fix: "Confirm the billing process with your buyer. Set " + (cii ? "BusinessProcessSpecifiedDocumentContextParameter/ID" : "ProfileID") +
            " to the agreed identifier and check again. For standard Peppol billing use urn:fdc:peppol.eu:2017:poacc:billing:01:1.0.",
          xpath: processPath, docsUrl: `${DOCS}/PEPPOL-EN16931-R007`,
        });
      }
    }

    const check = (
      party: Party | undefined,
      rule: string,
      field: `BT-${number}`,
      who: string,
      schemeRule: string,
      schemeField: `BT-${number}`,
      path: string,
    ) => {
      if (cii) {
        const role = who === "seller" ? "Seller" : "Buyer";
        path = `/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeAgreement/ram:${role}TradeParty/ram:URIUniversalCommunication/ram:URIID`;
      }
      const addr = party?.electronicAddress;
      if (!addr && !relevant) return;
      if (relevant && (!addr || blank(addr.value))) {
        out.push({
          rule,
          field,
          severity,
          message: `The ${who} electronic address (${field}) must be provided. This is the routing identifier a Peppol access point uses to deliver the document — a postal address and an email are not substitutes, and without it the invoice cannot be addressed on the network.`,
          fix: `Confirm the ${who}’s registered electronic address and scheme. Save both in the ${who} record and export again. ` +
            (cii ? "In CII, use URIID with schemeID inside URIUniversalCommunication." :
             inv.declaredTotals?.syntax === "ubl" ? "In UBL, put EndpointID with schemeID before PartyIdentification and PartyName in the party record." :
             `Set ${who}.electronicAddress with schemeId and value.`),
          example: `"electronicAddress": { "schemeId": "9930", "value": "DE123456789" }`,
          xpath: path,
          docsUrl: `${DOCS}/${rule}`,
        });
        return;
      }
      if (!cii && addr && blank(addr.schemeId)) {
        out.push({
          rule: schemeRule,
          field: schemeField,
          severity: "fatal",
          message: `The ${who} electronic address (${field}) must have a scheme identifier. The bare value "${addr.value}" is ambiguous — the same string can be a VAT number under one scheme and a GLN under another, and the receiving access point resolves it by scheme.`,
          fix: 'Set electronicAddress.schemeId to the Peppol EAS code, e.g. "9930" for a German VAT identifier, "0204" for a Leitweg-ID, "0088" for a GLN.',
          example: `"electronicAddress": { "schemeId": "9930", "value": "${addr.value}" }`,
          xpath: `${path}/@schemeID`,
          docsUrl: `${DOCS}/${schemeRule}`,
        });
      }
    };

    check(
      inv.seller,
      "PEPPOL-EN16931-R020",
      "BT-34",
      "seller",
      "BR-62",
      "BT-34",
      "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cbc:EndpointID",
    );
    check(
      inv.buyer,
      "PEPPOL-EN16931-R010",
      "BT-49",
      "buyer",
      "BR-63",
      "BT-49",
      "/ubl:Invoice/cac:AccountingCustomerParty/cac:Party/cbc:EndpointID",
    );
    return out;
  },

  // --- BR-DE-*: XRechnung CIUS --------------------------------------------

  // BR-DE-15: buyer reference (Leitweg-ID) required under XRechnung.
  (inv) =>
    isXRechnung(inv) && blank(inv.buyerReference)
      ? err({
          rule: "BR-DE-15",
          field: "BT-10",
          severity: "fatal",
          message:
            "XRechnung requires a buyer reference (BT-10). For German public-sector buyers this is the Leitweg-ID; business buyers may supply any reference, but the field must be present.",
          fix: "Ask your client for their Leitweg-ID (public sector) or an order/customer reference, and set buyerReference.",
          example: `"buyerReference": "04011000-1234512345-06"`,
          xpath: "/ubl:Invoice/cbc:BuyerReference",
          docsUrl: `${DOCS}/BR-DE-15`,
        })
      : null,

  // BR-DE-1: payment instructions (BG-16) are mandatory.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    if (!inv.payment || blank(inv.payment.meansCode)) {
      return err({
        rule: "BR-DE-1",
        field: "BG-16",
        severity: "fatal",
        message:
          "XRechnung requires payment instructions (BG-16) with a payment means type code (BT-81). Core EN 16931 leaves this optional, but the German CIUS makes it mandatory so that a public-sector payer can settle the invoice without a phone call.",
        fix: 'Set payment.meansCode to a UNTDID 4461 code: "58" SEPA credit transfer, "30" credit transfer, "59" SEPA direct debit, "48" card, "57" standing agreement, "97" clearing between partners. Each code obliges its own group: for 30/58 set payment.iban (BG-17), for 59 set payment.directDebit (BG-19), for 48/54/55 set payment.card (BG-18).',
        example: `"payment": { "meansCode": "58", "iban": "DE02120300000000202051", "accountName": "Acme GmbH" }`,
        xpath: "/ubl:Invoice/cac:PaymentMeans",
        docsUrl: `${DOCS}/BR-DE-1`,
      });
    }
    return null;
  },

  // BR-61: credit-transfer payment means require an account identifier.
  (inv, ctx) => {
    // UBL checks the transfer, CII checks the account if present and
    // CII-SR-470 handles a missing account. Keep their identifiers distinct.
    if (ctx?.document && (isPeppol(inv) || isXr3Document(inv, ctx))) return null;
    const payment = inv.payment;
    if (!payment || blank(payment.meansCode)) return null;
    const creditTransfer = ["30", "58"].includes(payment.meansCode.trim());
    if (!creditTransfer || !blank(payment.iban)) return null;
    return err({
      rule: "BR-61",
      field: "BT-84",
      severity: "fatal",
      message: `The payment means type code (BT-81) is "${payment.meansCode}", which means a credit transfer, so the payment account identifier (BT-84) must be present. You have told the buyer to transfer money without saying where to.`,
      fix: "Set payment.iban to the receiving account (IBAN inside SEPA). Add payment.bic only if the account is outside SEPA or your bank requires it.",
      example: `"payment": { "meansCode": "58", "iban": "DE02120300000000202051" }`,
      xpath: "/ubl:Invoice/cac:PaymentMeans/cac:PayeeFinancialAccount/cbc:ID",
      docsUrl: `${DOCS}/BR-61`,
    });
  },

  // BR-DE-2 plus BR-DE-5/6/7: the seller contact group, in full.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    const contact = inv.seller?.contact;
    const empty =
      !contact ||
      (blank(contact.name) && blank(contact.phone) && blank(contact.email));
    if (empty) {
      return err({
        rule: "BR-DE-2",
        field: "BG-6",
        severity: "fatal",
        message:
          "XRechnung requires the seller contact group (BG-6), and requires it complete: contact point (BT-41), telephone number (BT-42) and email address (BT-43) are each individually mandatory under BR-DE-5, BR-DE-6 and BR-DE-7. A public-sector payer must have a named human route to query the invoice.",
        fix: "Set seller.contact with all three of name, phone and email. A shared departmental identity is fine and usually preferable to a named individual.",
        example: `"contact": { "name": "Buchhaltung", "phone": "+49 30 1234567", "email": "rechnungen@example.de" }`,
        xpath: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:Contact",
        docsUrl: `${DOCS}/BR-DE-2`,
      });
    }
    const out: TeachingError[] = [];
    for (const spec of DE_CONTACT_RULES) {
      if (!blank(contact[spec.key])) continue;
      out.push({
        rule: spec.rule,
        field: spec.field,
        severity: "fatal",
        message: `XRechnung requires the element "${spec.label}" (${spec.field}). The seller contact group is present but incomplete — BR-DE-5, BR-DE-6 and BR-DE-7 each make one part of it mandatory, so supplying two of the three still fails.`,
        fix: spec.fix,
        example: spec.example,
        xpath: `/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:Contact/${
          spec.key === "name"
            ? "cbc:Name"
            : spec.key === "phone"
              ? "cbc:Telephone"
              : "cbc:ElectronicMail"
        }`,
        docsUrl: `${DOCS}/${spec.rule}`,
      });
    }
    return out;
  },

  // BR-DE-3/4/8/9: city and post code on both parties.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    const out: TeachingError[] = [];
    for (const spec of DE_ADDRESS_RULES) {
      const party = spec.party === "seller" ? inv.seller : inv.buyer;
      if (!party?.address) continue; // BR-08 / BR-10 already reported it
      if (!blank(party.address[spec.key])) continue;
      out.push({
        rule: spec.rule,
        field: spec.field,
        severity: "fatal",
        message: `XRechnung requires the element "${spec.label}" (${spec.field}). Core EN 16931 only requires the country code, but the German CIUS additionally makes city and post code mandatory on both parties so that the address is deliverable, not merely jurisdictional.`,
        fix: `Set ${spec.party}.address.${spec.key}.`,
        example:
          spec.key === "city" ? `"city": "Berlin"` : `"postalCode": "10115"`,
        xpath: `/ubl:Invoice/cac:Accounting${spec.party === "seller" ? "Supplier" : "Customer"}Party/cac:Party/cac:PostalAddress/${spec.key === "city" ? "cbc:CityName" : "cbc:PostalZone"}`,
        docsUrl: `${DOCS}/${spec.rule}`,
      });
    }
    return out;
  },

  // BR-DE-10 / BR-DE-11: once BG-15 exists, it must be a complete address.
  // Caught in the wild by the KoSIT validator: emitting a deliver-to address
  // with only a country code passes core EN 16931 and is rejected by XRechnung.
  (inv) => {
    if (!isXRechnung(inv) || !inv.deliverTo) return null;
    const out: TeachingError[] = [];
    const checks = [
      {
        rule: "BR-DE-10",
        field: "BT-77" as const,
        label: "Deliver to city",
        key: "city" as const,
        example: `"deliverTo": { "city": "Lyon", "postalCode": "69001", "countryCode": "FR" }`,
      },
      {
        rule: "BR-DE-11",
        field: "BT-78" as const,
        label: "Deliver to post code",
        key: "postalCode" as const,
        example: `"deliverTo": { "city": "Lyon", "postalCode": "69001", "countryCode": "FR" }`,
      },
    ];
    for (const check of checks) {
      if (!blank(inv.deliverTo[check.key])) continue;
      out.push({
        rule: check.rule,
        field: check.field,
        severity: "fatal",
        message: `XRechnung requires the element "${check.label}" (${check.field}) whenever the deliver-to address group (BG-15) is present. BG-15 is optional, but it is all-or-nothing: a delivery address consisting only of a country code is rejected, even though core EN 16931 accepts it.`,
        fix: `Either set deliverTo.${check.key}, or drop deliverTo entirely and keep only deliveryDate (BT-72) — unless a rule such as BR-IC-12 requires the destination country, in which case you must supply the full address.`,
        example: check.example,
        xpath: `/ubl:Invoice/cac:Delivery/cac:DeliveryLocation/cac:Address/${check.key === "city" ? "cbc:CityName" : "cbc:PostalZone"}`,
        docsUrl: `${DOCS}/${check.rule}`,
      });
    }
    return out;
  },

  // BR-DE-16: at least one seller tax identifier when a tax code is used.
  //
  // Two clauses of the official test were missing before 0.2.0, and they fail
  // in opposite directions. The trigger is `$BT-95 or $BT-102 or $BT-151` —
  // a document level allowance or charge carrying a supported code arms the
  // rule just as a line does, so gating on lines alone let a document whose
  // lines are all "O" but whose freight charge is "S" through. And the escape
  // is `(cac:TaxRepresentativeParty, $BT-31orBT-32Path)` — BG-11 satisfies the
  // rule on its own, so a seller trading through a fiscal representative, who
  // legitimately has neither BT-31 nor BT-32, was being refused outright.
  (inv, ctx) => {
    if (!isXRechnung(inv)) return null;
    const supported = ["S", "Z", "E", "AE", "K", "G", "L", "M"];
    const taxed =
      linesOf(inv).some((l) => supported.includes(l?.vatCategory)) ||
      allowanceChargesOf(inv, ctx).some((t) =>
        supported.includes(t.entry.vatCategory),
      );
    if (!taxed || !inv.seller) return null;
    if (sellerTaxIdentified(inv.seller, ctx)) return null;
    // Element existence, matching both the official test (which asks only
    // whether cac:TaxRepresentativeParty is there) and this build's generator,
    // which emits the group on the same bare truthiness. BR-56 and BR-19 are
    // what require BG-11 to be filled in once it exists.
    if (inv.taxRepresentative) return null;
    return err({
      rule: "BR-DE-16",
      field: ["BT-31", "BT-32"],
      severity: "fatal",
      message:
        "XRechnung requires that, when the tax codes S, Z, E, AE, K, G, L or M are used — on an invoice line (BT-151), a document level allowance (BT-95) or a document level charge (BT-102) — at least one of the seller VAT identifier (BT-31), the seller tax registration identifier (BT-32) or a seller tax representative party (BG-11) is present. This is stricter than core EN 16931, which only imposes it per category.",
      fix: 'Set seller.vatId (Umsatzsteuer-Identifikationsnummer, e.g. "DE123456789") or seller.taxRegistrationId (Steuernummer, e.g. "181/815/08155"). If you sell through a fiscal representative, supplying taxRepresentative (BG-11) satisfies this rule instead — it carries its own VAT identifier (BT-63) and address.',
      example: `"seller": { "vatId": "DE123456789" }`,
      docsUrl: `${DOCS}/BR-DE-16`,
    });
  },

  // BR-DE-17: restricted UNTDID 1001 code set.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    const code = (inv.invoiceTypeCode ?? DEFAULT_INVOICE_TYPE_CODE).trim();
    if (DE_INVOICE_TYPE_CODES.has(code)) return null;
    return err({
      rule: "BR-DE-17",
      field: "BT-3",
      severity: "warning",
      message: `XRechnung asks that the ${documentNoun(inv)} type code (BT-3) be one of 326, 380, 381, 384, 389, 875, 876 and 877 from UNTDID 1001, but "${code}" was supplied. The rule is one rule across both document types: KoSIT's schematron tests \`cbc:InvoiceTypeCode = $supportedInvAndCNTypeCodes or cbc:CreditNoteTypeCode = $supportedInvAndCNTypeCodes\`, against one eight-code list, so a credit note is held to exactly the same eight. The German text says "sollen", and KoSIT flags the rule "warning" rather than "fatal": a buyer may still require one of the listed codes. Treat it as a portal-compatibility finding rather than a rejection — a receiving system that only branches on the eight listed codes will not know what to do with yours, which is a slower and more expensive failure than a bounce.`,
      fix: 'Use "380" for a commercial invoice, "384" for a corrected invoice (and then also supply precedingInvoices with the number of the invoice you are correcting, BR-DE-26), "326" for a partial invoice, "389" for self-billing, "381" for a credit note. All eight generate: "381" and the rest of the UNTDID 1001 credit-note list emit a ubl:CreditNote in the UBL syntax and a CrossIndustryInvoice with ram:TypeCode 381 in CII.',
      example: `"invoiceTypeCode": "380"`,
      xpath: `${xpathRoot(inv)}/cbc:${isCreditNote(inv) ? "CreditNoteTypeCode" : "InvoiceTypeCode"}`,
      docsUrl: `${DOCS}/BR-DE-17`,
    });
  },

  // BR-DE-27: telephone number should contain at least three digits.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    const phone = inv.seller?.contact?.phone;
    if (blank(phone)) return null; // BR-DE-6 covers absence
    const digits = (phone!.match(/\d/g) ?? []).length;
    if (digits >= 3) return null;
    return err({
      rule: "BR-DE-27",
      field: "BT-42",
      severity: "warning",
      message: `The seller contact telephone number (BT-42) should contain at least three digits, but "${phone}" contains ${digits}. KoSIT flags this as a warning. The buyer may be unable to call the seller.`,
      fix: 'Write the full number in international format, e.g. "+49 30 1234567".',
      example: `"phone": "+49 30 1234567"`,
      xpath: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:Contact/cbc:Telephone",
      docsUrl: `${DOCS}/BR-DE-27`,
    });
  },

  // BR-DE-28: email address shape.
  (inv) => {
    if (!isXRechnung(inv)) return null;
    const email = inv.seller?.contact?.email;
    if (blank(email)) return null; // BR-DE-7 covers absence
    const value = email!.trim();
    // KoSIT's $XR-EMAIL-REGEX from common.sch, transcribed literally:
    //   ^[^@\s]+@([^@.\s]+\.)+[^@.\s]+$
    //
    // Before 0.2.0 this was hand-coded from the rule's German *prose* rather
    // than its executable test, and diverged in both directions: "a@b.de" and
    // "ab.@example.de" were rejected (the prose's "at least two characters
    // either side" and "no trailing dot in the local part" are not in the
    // regex, which accepts any non-@, non-space local part), while
    // "user@localhost" and "user@example..de" were accepted (the regex requires
    // at least one dot-terminated domain label, and no empty label). Transcribe
    // the test, never the description of the test.
    if (EMAIL_SHAPE.test(value)) return null;
    return err({
      rule: "BR-DE-28",
      field: "BT-43",
      severity: "warning",
      message: `The seller contact email address (BT-43) should contain one address without spaces, such as info@example.org. Check for a name, an extra "@" or a missing domain suffix in "${value}".`,
      fix: "Supply a single, plain email address — no display name, no angle brackets, no comma-separated list.",
      example: `"email": "rechnungen@example.de"`,
      xpath: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:Contact/cbc:ElectronicMail",
      docsUrl: `${DOCS}/BR-DE-28`,
    });
  },
];

/**
 * The full rule set.
 *
 * `baseInputRules` above is the original wave; everything since lives in
 * `rules-*.ts` files behind `extendedRules`, which is the one seam this file
 * exposes. Add a family by writing a new `rules-*.ts` and appending it in
 * `rules-extended.ts` — not by growing the array above.
 */
export const inputRules: RuleFn[] = [
  ...baseInputRules, ...extendedRules,
  (inv, ctx) => financialReview(inv, ctx?.document?.root, ctx),
];

/**
 * One finding for input that is not an invoice object at all, or null when it is one.
 *
 * `validateInput` is the entry point for payloads that never met a type
 * checker, and the ones that are not an object failed worst: `undefined`, which
 * is what an Express route without a body parser passes, took the run down with
 * a TypeError from inside a rule, and the XML text of a file came back as nine
 * findings about fields a string was never going to have. Each is now one
 * finding that says what arrived and which function wanted it.
 */
function notAnInvoiceObject(inv: unknown): TeachingError | null {
  const bytes = ArrayBuffer.isView(inv) || inv instanceof ArrayBuffer;
  if (inv !== null && typeof inv === "object" && !Array.isArray(inv) && !bytes) return null;
  const document = bytes || (typeof inv === "string" && /^\s*(?:<|%PDF)/.test(inv));
  const what =
    inv === undefined || inv === null
      ? String(inv)
      : Array.isArray(inv)
        ? "an array"
        : bytes
          ? "the bytes of a file"
          : typeof inv === "string"
            ? document
              ? "text that starts like an XML or PDF document"
              : "text"
            : `${/^[aeiou]/.test(typeof inv) ? "an" : "a"} ${typeof inv}`;
  return {
    rule: "ATW-INPUT-TYPE",
    field: [],
    severity: "fatal",
    message: `validateInput() checks an invoice object (InvoiceInput), but it was given ${what}.${
      document ? " A UBL or CII file, or a Factur-X PDF, is checked with validate() instead." : ""
    }`,
    fix: document
      ? "Call validate(document). It reads UBL, CII and Factur-X / ZUGFeRD PDF, runs the same rules, and gives each finding its line in the file."
      : inv === undefined
        ? "Pass the invoice object. In an Express route the usual cause is a missing body parser: add app.use(express.json()) so that req.body is the parsed invoice."
        : "Pass the invoice as a plain object with the InvoiceInput fields. If it arrived as JSON text, parse it first.",
    docsUrl: LIMITS_DOCS,
  };
}

export interface InputValidationOptions {
  /** Language for supported explanations. Defaults to English. */
  locale?: string;
  /** Intended XML output. Peppol supports both syntaxes, whose local rules can differ. */
  syntax?: "ubl" | "cii";
}

/**
 * Every rule over one input: the findings `validateInput` sorts into errors,
 * warnings and information, in rule order. Accepts business facts as
 * `validateInput` does.
 */
export function runInputRules(input: InvoiceInput | InvoiceFacts): TeachingError[];
export function runInputRules(input: InvoiceInput | InvoiceFacts, options?: InputValidationOptions): TeachingError[];
export function runInputRules(input: InvoiceInput | InvoiceFacts, options?: InputValidationOptions): TeachingError[] {
  return evaluate(input, undefined, options?.syntax);
}

/** Internal entry point for validate(). Never trust a JSON property to enable an XML extension. */
export function runDocumentRules(input: InvoiceInput, document: NonNullable<RuleContext["document"]>): TeachingError[] {
  return evaluate(input, document);
}

function evaluate(input: InvoiceInput | InvoiceFacts, document?: RuleContext["document"], syntax?: RuleContext["syntax"]): TeachingError[] {
  const notAnObject = notAnInvoiceObject(input);
  if (notAnObject) return [notAnObject];
  // Business facts first (0.14.0). A `vatScenario` stands for codes, and so
  // does an IBAN with no payment means code; the document the generators write
  // carries the codes, so every rule judges the explicit invoice the facts
  // stand for (`applyDefaults`). The facts themselves are judged as the caller
  // stated them, by the one family that reads them: on the explicit invoice it
  // has nothing left to read and returns null, so nothing is reported twice.
  // Input with nothing to fill in, which includes every document read from
  // XML, comes back as the same object and runs exactly as it always did.
  const inv = expandDefaults(input);
  const out: TeachingError[] = [];
  let typeError: TypeError | RangeError | null = null;
  const run = (rules: readonly RuleFn[], subject: InvoiceInput, ctx?: RuleContext) => {
    for (const rule of rules) {
      let result;
      try {
        result = rule(subject, ctx);
      } catch (error) {
        // The rules trust the InvoiceInput types. A JavaScript or JSON caller
        // can still pass a number where text belongs, and a rule calling
        // `.trim()` on it threw out of validateInput (fuzz run, 2026-09-23).
        // Report it once, as a finding; anything else is a bug and propagates.
        // A RangeError is the same thing for numbers (a NaN or 1e308 the rule
        // cannot round); the input check usually names it already.
        if (!(error instanceof TypeError) && !(error instanceof RangeError)) throw error;
        typeError ??= error;
        continue;
      }
      if (!result) continue;
      if (Array.isArray(result)) out.push(...result);
      else out.push(result);
    }
  };
  if (inv !== input) run(defaultsRules, input as InvoiceInput);
  // One pass, one set of totals. See `RuleContext` in rule-kit.ts for why this
  // is built here — at the top of a single run, thrown away at the bottom of it
  // — rather than keyed on `inv` in a WeakMap that would outlive the caller's
  // next edit to the invoice.
  //
  // Building it eagerly is safe even for input `computeTotals` cannot handle:
  // `makeRuleContext` records the throw instead of propagating it, so a rule
  // that swallows the defect still swallows it and the one rule that does not
  // still raises it, at the point in the run where it always did.
  // A selection left over from a different profile in an editor cannot
  // change the binding of a fixed-syntax invoice. Imported XML always
  // uses the source tree. Only core and Peppol offer both generators.
  const targetSyntax: RuleContext["syntax"] = document ? undefined :
    inv.profile === "xrechnung-ubl" ? "ubl" :
    inv.profile === "xrechnung-cii" || inv.profile === "facturx-en16931" ? "cii" : syntax;
  const context = { ...makeRuleContext(inv), document, syntax: targetSyntax };
  run(inputRules, inv, context);
  // A syntax-neutral Peppol model can also be written as CII. Only check
  // German domestic UBL requirements when the caller selected that output.
  // XML readers always check their original tree, never a regenerated copy.
  if (!document && targetSyntax === "ubl" && inv.profile === "peppol-bis-3" &&
      typeof inv.seller?.address?.countryCode === "string" && inv.seller.address.countryCode.trim().toUpperCase() === "DE" &&
      typeof inv.buyer?.address?.countryCode === "string" && inv.buyer.address.countryCode.trim().toUpperCase() === "DE" &&
      !typeError && !out.some(f => f.severity === "fatal")) {
    try {
      const root = parseXml(generateXRechnungUBL(inv, { indent: "" }));
      peppolUblHeader(root, (rule, field, message, fix) => {
        out.push({rule, field, severity: "fatal", message, fix, docsUrl: `${DOCS}/${rule}`});
      });
    } catch (error) {
      // A rejected value must never turn validation into an exception or
      // put the submitted XML in the response.
      if (error instanceof TypeError || error instanceof RangeError) typeError = error;
      else if (error instanceof ParseError) out.push({
        rule: "ATW-XSD-UBL-STRUCTURE", field: [], severity: "fatal",
        message: "The generated UBL file could not be read for the German domestic checks.",
        fix: "Check the size of attachments and remove any invalid XML characters before exporting again.",
        docsUrl: `${DOCS}/ATW-XSD-UBL-STRUCTURE`,
      });
      else throw error;
    }
  }
  if (document) for (const finding of documentRules(inv, document.root, context)) out.push(finding);
  if (document && (isXrExtension(inv, context) || isXrCvd(inv, context))) {
    const overrides = new Map(isXrExtension(inv, context) ? [
      ["BR-CL-10","BR-DEX-04"], ["BR-CL-11","BR-DEX-05"], ["BR-CL-21","BR-DEX-06"],
      ["BR-CL-25","BR-DEX-07"], ["BR-CL-26","BR-DEX-08"], ["BR-CL-24","BR-DEX-01"],
    ] : [["BR-CL-13","BR-TMP-CVD-01"]]);
    for (const finding of out) {
      const rule = overrides.get(finding.rule);
      if (rule) Object.assign(finding, { rule, docsUrl: `${DOCS}/${rule}` });
    }
  }
  // The exception's own text is deliberately NOT in the message. It is the
  // runtime's wording, not ours, and a service that returns findings to its
  // callers (apps/api) promises never to echo an exception; a scan of that
  // service's source cannot see a message built here (review, 2026-09-23).
  if (typeError && !out.some((f) => /^ATW-(INPUT-TYPE|NUMBER-|VAT-RATE-OUT|AMOUNT-OUT|DECLARED-TOTAL)/.test(f.rule))) {
    out.push({
      rule: "ATW-INPUT-TYPE",
      field: [],
      severity: "fatal",
      message: "A field of the invoice has a value of the wrong type, so some rules could not run. The input model expects text as strings, amounts as numbers, and lists as arrays.",
      fix: "Check the invoice object against the InvoiceInput type, for example by building it in TypeScript. A value parsed from JSON or a form is the usual cause: \"19\" where 19 is expected, or a number where text is.",
      docsUrl: LIMITS_DOCS,
    });
  }
  // Currency conflicts make even a numerically sound delta misleading.
  // Invalid numbers can also cause a fallback total to replace a summand.
  // Keep the diagnostics but withhold machine-readable amounts until recheck.
  if (out.some(f => f.correction) && (out.some(requiresFinancialReview) || unsafeOperands(inv, out) || (document && ambiguousSource(document.root, inv)))) {
    withholdAmounts(out);
  } else if (out.some(f=>f.correction)) {
    reviewDependencies(inv, out, !!document && !document.root.children.some(n=>n.local==="PrepaidPayment"), document?.root);
  }
  return out;
}
