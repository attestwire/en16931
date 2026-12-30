import { documentCases, extension, ubl, cii, payment } from "../scripts/document-cases.mjs";
import { readFileSync, readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { inputRules, validateInput, validate } from "./index.js";
import { CATEGORY_RULE_INFIX, makeRuleContext } from "./rule-kit.js";
import type { RuleContext } from "./rule-kit.js";
import { clean, cleanLine, withInvoice, withLine } from "./testkit.js";
import type {
  InvoiceFacts,
  InvoiceInput,
  InvoiceLineFacts,
  InvoiceTotals,
  TeachingError,
  VatCategory,
} from "./types.js";

/**
 * Cross-cutting guarantees about the whole rule set.
 *
 * The teaching error is the product. A rule that fires with an empty `fix`, a
 * `docsUrl` that does not resolve, or a message that restates the rule id has
 * technically detected the problem and has failed at the job. These tests hold
 * every rule to the same bar, including the ones added after them.
 *
 * ⚠ THINGS OUTSIDE THIS PACKAGE ARE GENERATED FROM THESE RULES. The rule pages
 * on the website and `apps/api/src/rules-content.js` are both produced by
 * running this library and publishing what it returns — nothing on them is
 * authored by hand. So a change to a rule id, a message, a `fix` or a
 * `docsUrl` makes those committed artefacts stale, and nothing here can tell
 * you: this package has no idea they exist, and would not be a zero-dependency
 * library if it did. If you change a rule, regenerate them and run the whole
 * repository's tests, not just this package's.
 */

/** `clean`, stated as business facts: lines may leave the VAT category to a scenario. */
const withFacts = (overrides: Partial<InvoiceFacts>): InvoiceInput =>
  ({ ...clean, ...overrides }) as unknown as InvoiceInput;

/** A line with no VAT category of its own. */
const factLine = (overrides: Partial<InvoiceLineFacts> = {}): InvoiceLineFacts => {
  const { vatCategory: _category, vatRate: _rate, ...line } = cleanLine();
  return { ...line, ...overrides };
};

const outOfScopeParty = {
  seller: { ...clean.seller, vatId: undefined, taxRegistrationId: "18/181/08155" },
  buyer: { ...clean.buyer, vatId: undefined },
};

/**
 * One fixture per member of the per-category `-08` family: a stated taxable
 * amount (BT-116) that the lines behind it cannot produce.
 *
 * The single line multiplies out to 10 × 150 = 1500.00, so a stated 55.55 is
 * not a rounding argument — it is outside the family's ±1 tolerance by three
 * orders of magnitude.
 *
 * The nine ids are written out rather than derived from the category codes.
 * EN 16931 does not name these rules after the code BT-151 carries: `K` is
 * `BR-IC-08`, `L` is `BR-AF-08` and `M` is `BR-AG-08`. Deriving the id from
 * the code would produce three ids that resolve to nothing, which is why
 * `CATEGORY_RULE_INFIX` exists in rule-kit.ts and why this list is literal.
 *
 * Category `O` ("outside the scope of VAT") gets its own shape: it carries no
 * rate at all, and its breakdown is refused outright from a party that quotes
 * a VAT number (BR-O-11..-14). Stating a rate or keeping the VAT ids would
 * bury the one id this fixture exists to fire.
 */
const declaredTaxableWrongPerCategory: [string, InvoiceInput][] = (
  [
    ["S", 19],
    ["Z", 0],
    ["E", 0],
    ["AE", 0],
    ["K", 0],
    ["G", 0],
    ["L", 7],
    ["M", 10],
  ] as const
).map(([category, rate]) => [
  `declaredTaxableWrong${category}`,
  withInvoice({
    profile: "en16931",
    lines: [cleanLine({ vatCategory: category, vatRate: rate })],
    declaredTotals: {
      subtotals: [{ category, rate, taxableAmount: 55.55, taxAmount: 0 }],
    },
  }),
]);

declaredTaxableWrongPerCategory.push([
  "declaredTaxableWrongO",
  withInvoice({
    profile: "en16931",
    ...outOfScopeParty,
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
    vatExemptionReasons: { O: "Not subject to VAT" },
    declaredTotals: {
      subtotals: [{ category: "O", taxableAmount: 55.55, taxAmount: 0 }],
    },
  }),
]);

/**
 * One pair of fixtures per non-S VAT category, for the `-01` and `-09`
 * families on a document read from XML.
 *
 * Until these existed, fourteen members of the two families sat in
 * ARITHMETIC_INVARIANTS with the reason "no fixture yet", while the 0.9.0
 * CHANGELOG said the families were reachable from a document. That is the
 * battery-versus-rule mistake of 2026-08-12 again: whether the battery
 * exercises a rule says nothing about whether a caller can trip it, and the
 * list put "you cannot trip this rule" on fourteen pages a caller can trip.
 *
 *  - `-01`: lines in the category, and a stated breakdown with only an S group.
 *  - `-09`: a stated group of the category whose VAT is not its taxable amount
 *    times its rate. For the zero-VAT categories that is any VAT at all; for
 *    L and M (BR-AF-09, BR-AG-09) 1.00 on a 1500.00 base at 7%.
 *
 * `declaredTotals.syntax` is what marks the input as a parsed document, which
 * is the only case these checks run on.
 */
const statedDocument = (subtotals: NonNullable<InvoiceInput["declaredTotals"]>["subtotals"]) => ({
  syntax: "ubl" as const,
  specificationIdentifier: "urn:cen.eu:en16931:2017",
  subtotals,
});

/**
 * What a category needs besides its breakdown, so each fixture below fires the
 * rule it is named for and no other rule OF ITS OWN CATEGORY (review,
 * 2026-09-23: without these the E pair also fired BR-E-10, the K pair
 * BR-IC-12, and the O pair BR-O-02 and BR-O-05). Rules of other families still
 * fire alongside where the shape makes them true: a missing group also moves
 * the S group's figures (BR-S-08, BR-CO-14), and the O pair's out-of-scope
 * parties bring BR-CO-26. The test below pins the category-family part only.
 */
const CATEGORY_EXTRAS: Partial<Record<VatCategory, Partial<InvoiceInput>>> = {
  E: { vatExemptionReasons: { E: "Exempt under Article 132 of the VAT Directive" } },
  K: {
    buyer: { ...clean.buyer, vatId: "FR12345678901" },
    deliverTo: { city: "Lyon", postalCode: "69001", countryCode: "FR" },
    vatExemptionReasons: { K: "Intra-community supply" },
  },
  O: { ...outOfScopeParty, vatExemptionReasons: { O: "Not subject to VAT" } },
};

const documentBreakdownPerCategory: [string, InvoiceInput][] = (
  [
    ["Z", 0],
    ["E", 0],
    ["AE", 0],
    ["K", 0],
    ["G", 0],
    ["O", undefined],
    ["L", 7],
    ["M", 7],
  ] as const
).flatMap(([category, rate]) => {
  const lines = [cleanLine({ vatCategory: category, vatRate: rate })];
  // What each category needs besides its breakdown, so the fixture fires the
  // rule it is named for and not a neighbour: an exemption reason for the
  // exempting categories (their -10), and for O the out-of-scope parties.
  const extra = CATEGORY_EXTRAS[category] ?? {};
  return [
    [
      `documentMissingGroup${category}`,
      withInvoice({
        profile: "en16931",
        ...extra,
        lines,
        declaredTotals: statedDocument([
          { category: "S", rate: 19, taxableAmount: 1500, taxAmount: 285 },
        ]),
      }),
    ],
    [
      `documentGroupVatWrong${category}`,
      withInvoice({
        profile: "en16931",
        ...extra,
        lines,
        declaredTotals: statedDocument([
          { category, rate, taxableAmount: 1500, taxAmount: rate ? 1 : 5 },
        ]),
      }),
    ],
  ] as [string, InvoiceInput][];
});

/**
 * A battery broad enough to fire every rule that *can* fire on this input
 * model. Rules that are invariants of the library's own arithmetic — the
 * per-category -01 and -09 families, BR-12..BR-15, BR-45/46/48, BR-CO-18 and
 * BR-DEC-19/-20/-23 — are absent by construction: they only fire if
 * computeTotals regresses, which is what they are there for. That list is
 * written out in `ARITHMETIC_INVARIANTS` below and checked, not assumed.
 */
const BATTERY: [string, InvoiceInput][] = [
  ["clean", clean],
  ["cleanPeppol", withInvoice({ profile: "peppol-bis-3" })],
  ["cleanCore", withInvoice({ profile: "en16931" })],
  [
    "empty",
    {
      profile: "en16931",
      invoiceNumber: "",
      issueDate: "",
      currency: "",
      seller: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
      buyer: { name: "", address: { city: "", postalCode: "", countryCode: "" } },
      lines: [],
    } as unknown as InvoiceInput,
  ],
  ["emptyXRechnung", withInvoice({
    invoiceNumber: "",
    issueDate: "",
    currency: "",
    buyerReference: "",
    payment: undefined,
    deliveryDate: undefined,
    seller: { name: "Acme GmbH" } as never,
    buyer: { name: "Kunde GmbH" } as never,
    lines: [],
  })],
  ["emptyPeppol", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: undefined },
    buyer: { ...clean.buyer, electronicAddress: undefined },
  })],
  ["lineEmpty", withLine({
    id: "",
    description: "",
    quantity: undefined as never,
    unitCode: "",
    unitPrice: undefined as never,
    vatCategory: undefined as never,
    vatRate: undefined,
  })],
  ["lineNegativePrice", withLine({ unitPrice: -5 })],
  ["lineBaseQuantityZero", withLine({ baseQuantity: 0 })],
  ["badDate", withInvoice({ issueDate: "09.08.2026" })],
  ["badCurrency", withInvoice({ currency: "euro" })],
  ["badInvoiceType", withInvoice({ invoiceTypeCode: "999" })],
  ["emptyInvoiceType", withInvoice({ invoiceTypeCode: "" })],
  ["creditNoteType", withInvoice({ invoiceTypeCode: "381" })],
  // The credit-note battery. `creditNoteType` above is a *clean* credit note —
  // it fires the advisory and nothing else — so each ATW- credit-note finding
  // needs a fixture of its own that breaks exactly one thing.
  ["creditNoteWithReference", withInvoice({
    invoiceTypeCode: "381",
    precedingInvoices: [{ invoiceNumber: "2026-000142", issueDate: "2026-08-09" }],
  })],
  ["creditNoteNegative", withInvoice({
    invoiceTypeCode: "381",
    lines: [cleanLine({ quantity: -10 })],
    precedingInvoices: [{ invoiceNumber: "2026-000142" }],
  })],
  ["creditNoteDueDateUnbound", withInvoice({
    invoiceTypeCode: "381",
    dueDate: "2026-09-08",
    payment: undefined,
    precedingInvoices: [{ invoiceNumber: "2026-000142" }],
  })],
  ["creditNoteProjectReference", withInvoice({
    invoiceTypeCode: "381",
    projectReference: "PRJ-ERECHNUNG-2026",
    precedingInvoices: [{ invoiceNumber: "2026-000142" }],
  })],
  ["correctedInvoice", withInvoice({ invoiceTypeCode: "384" })],
  ["badCountry", withInvoice({
    seller: { ...clean.seller, address: { ...clean.seller.address, countryCode: "UK" } },
  })],
  ["badUnit", withLine({ unitCode: "hours" })],
  ["badCategory", withLine({ vatCategory: "X" as never })],
  ["badEas", withInvoice({
    seller: { ...clean.seller, electronicAddress: { schemeId: "0003", value: "x" } },
  })],
  ["blankEndpointScheme", withInvoice({
    seller: { ...clean.seller, electronicAddress: { schemeId: "", value: "x" } },
    buyer: { ...clean.buyer, electronicAddress: { schemeId: "", value: "y" } },
  })],
  ["noCategoryOnly", withLine({ vatCategory: "" as never })],
  ["badMeansCode", withInvoice({ payment: { meansCode: "999" } })],
  ["noMeansCode", withInvoice({ payment: { meansCode: "" } })],
  ["cardMeansCode", withInvoice({ payment: { meansCode: "48" } })],
  ["directDebitMeansCode", withInvoice({ payment: { meansCode: "59" } })],
  ["noIban", withInvoice({ payment: { meansCode: "58" } })],
  ["badIban", withInvoice({ payment: { meansCode: "58", iban: "DE02120300000000202052" } })],
  ["badSkonto", withInvoice({ paymentTerms: "#SKONTO#TAGE=14#PROZENT=2#\n" })],
  ["noDeliveryDate", withInvoice({ deliveryDate: undefined })],
  ["deliverToNoCountry", withInvoice({
    deliverTo: { city: "Lyon", postalCode: "69001" } as never,
  })],
  ["deliverToPartial", withInvoice({ deliverTo: { countryCode: "FR" } })],
  ["unprefixedVat", withInvoice({ seller: { ...clean.seller, vatId: "123456789" } })],
  ["noSellerTaxId", withInvoice({
    seller: { ...clean.seller, vatId: undefined, taxRegistrationId: undefined },
  })],
  ...(["S", "Z", "E", "AE", "K", "G"] as const).map(
    (c) =>
      [
        `noSellerTaxId_${c}`,
        withInvoice({
          profile: "en16931",
          seller: { ...clean.seller, vatId: undefined, taxRegistrationId: undefined },
          buyer: { ...clean.buyer, vatId: undefined, legalRegistrationId: undefined },
          lines: [cleanLine({ vatCategory: c, vatRate: c === "S" ? 19 : 0 })],
        }),
      ] as [string, InvoiceInput],
  ),
  ["noSellerIdAtAll", withInvoice({
    seller: {
      ...clean.seller,
      vatId: undefined,
      taxRegistrationId: undefined,
      legalRegistrationId: undefined,
    },
  })],
  ["noContact", withInvoice({ seller: { ...clean.seller, contact: undefined } })],
  ["partialContact", withInvoice({
    seller: { ...clean.seller, contact: { name: "Buchhaltung" } },
  })],
  ["contactNoName", withInvoice({
    seller: { ...clean.seller, contact: { ...clean.seller.contact, name: "" } },
  })],
  ["shortPhone", withInvoice({
    seller: { ...clean.seller, contact: { ...clean.seller.contact, phone: "call" } },
  })],
  ["badEmail", withInvoice({
    seller: {
      ...clean.seller,
      contact: { ...clean.seller.contact, email: "Buchhaltung <x@y.example>" },
    },
  })],
  ["noAddressParts", withInvoice({
    seller: { ...clean.seller, address: { countryCode: "DE" } as never },
    buyer: { ...clean.buyer, address: { countryCode: "DE" } as never },
  })],
  ["noBuyerReference", withInvoice({ buyerReference: "" })],
  ["zeroRateStandard", withLine({ vatCategory: "S", vatRate: 0 })],
  ...(["Z", "E", "AE", "K", "G"] as const).map(
    (c) => [`rated_${c}`, withLine({ vatCategory: c, vatRate: 19 })] as [string, InvoiceInput],
  ),
  ["ratedO", withInvoice({ ...outOfScopeParty, lines: [cleanLine({ vatCategory: "O", vatRate: 0 })] })],
  ["exemptNoReason", withInvoice({
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasons: undefined,
  })],
  ...(["AE", "K", "G"] as const).map(
    (c) =>
      [
        `blankReason_${c}`,
        withInvoice({
          buyer: { ...clean.buyer, vatId: "NL123456789B01" },
          deliverTo: { city: "Lyon", postalCode: "69001", countryCode: "FR" },
          lines: [cleanLine({ vatCategory: c, vatRate: 0 })],
          vatExemptionReasons: { [c]: "" },
        }),
      ] as [string, InvoiceInput],
  ),
  ["blankReasonO", withInvoice({
    ...outOfScopeParty,
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
    vatExemptionReasons: { O: "" },
  })],
  ["reasonOnStandard", withInvoice({ vatExemptionReasons: { S: "not applicable" } })],
  ["reasonOnZero", withInvoice({
    lines: [cleanLine({ vatCategory: "Z", vatRate: 0 })],
    vatExemptionReasons: { Z: "no VAT" },
  })],
  ["outOfScopeWithVatIds", withInvoice({
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
  })],
  ["outOfScopeOnly", withInvoice({
    ...outOfScopeParty,
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
  })],
  ["outOfScopeMixed", withInvoice({
    ...outOfScopeParty,
    lines: [
      cleanLine({ vatCategory: "O", vatRate: undefined }),
      cleanLine({ id: "2", vatCategory: "S", vatRate: 19 }),
    ],
  })],
  ["intraCommunityNoDelivery", withInvoice({
    buyer: { ...clean.buyer, vatId: undefined },
    lines: [cleanLine({ vatCategory: "K", vatRate: 0 })],
    deliveryDate: undefined,
  })],
  ["badTotals", withInvoice({
    declaredTotals: {
      lineExtensionAmount: 1,
      taxExclusiveAmount: 1,
      taxAmount: 1,
      taxInclusiveAmount: 1,
      payableAmount: 1,
    },
  })],
  // BR-CO-13 and BR-CO-16 are chain links, and since 0.7.3 they are checked
  // against the figures the document itself states rather than against our
  // recomputation of the lines. `badTotals` above no longer reaches either of
  // them: with every total stated as 1, BT-109 = BT-106 − 0 + 0 and
  // BT-115 = BT-112 − 0 + 0 both hold, and only BR-CO-15 (1 ≠ 1 + 1) breaks.
  // This fixture breaks the two links instead: BT-109 is 100 below
  // BT-106, and BT-115 is 685 below BT-112, while every other identity holds.
  ["brokenTotalsChain", withInvoice({
    declaredTotals: {
      lineExtensionAmount: 1500,
      taxExclusiveAmount: 1400,
      taxAmount: 285,
      taxInclusiveAmount: 1685,
      payableAmount: 1000,
    },
  })],
  ["overPreciseTotals", withInvoice({
    declaredTotals: {
      lineExtensionAmount: 1500.001,
      taxExclusiveAmount: 1500.001,
      taxAmount: 285.0004,
      taxInclusiveAmount: 1785.0011,
      payableAmount: 1785.0011,
    },
  })],
  ["nonFiniteTotals", withInvoice({
    declaredTotals: { taxAmount: Number.NaN, payableAmount: Number.POSITIVE_INFINITY },
  })],
  // One cent past MAX_MONETARY_AMOUNT: the arithmetic refuses to sum it.
  ["amountOutOfRange", withLine({ quantity: 1, unitPrice: 100_000_000_000_000 })],

  // The XML path, in model form. `declaredTotals.defects` is what the two
  // readers write when the *document* fails to state a total readably, and it
  // is the reason BR-12..BR-15 left ARITHMETIC_INVARIANTS in 0.6.0: they are
  // presence rules, and a parsed document can now be missing something.
  ["parsedTotalsAbsent", withInvoice({
    declaredTotals: {
      defects: [
        {
          key: "lineExtensionAmount",
          field: "BT-106",
          state: "absent",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:LineExtensionAmount",
        },
        {
          key: "taxExclusiveAmount",
          field: "BT-109",
          state: "absent",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount",
        },
        {
          key: "taxInclusiveAmount",
          field: "BT-112",
          state: "absent",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:TaxInclusiveAmount",
        },
        {
          key: "payableAmount",
          field: "BT-115",
          state: "absent",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:PayableAmount",
        },
      ],
    },
  })],
  ["parsedTotalsUnreadable", withInvoice({
    declaredTotals: {
      defects: [
        {
          key: "payableAmount",
          field: "BT-115",
          state: "unreadable",
          text: "12,34",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:PayableAmount",
        },
        {
          key: "taxExclusiveAmount",
          field: "BT-109",
          state: "empty",
          xpath: "/ubl:Invoice/cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount",
        },
      ],
    },
  })],

  // --- wave B: the groups the model gained in 0.2.0 -------------------------
  ["allowanceEmpty", withInvoice({
    allowances: [{ amount: undefined, vatCategory: undefined } as never],
  })],
  ["chargeEmpty", withInvoice({
    charges: [{ amount: undefined, vatCategory: undefined } as never],
  })],
  ["allowanceNoReason", withInvoice({
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 19 }],
  })],
  ["chargeNoReason", withInvoice({
    charges: [{ amount: 10, vatCategory: "S", vatRate: 19 }],
  })],
  ["allowanceOverPrecise", withInvoice({
    allowances: [
      { amount: 10.005, baseAmount: 100.005, percentage: 10, vatCategory: "S", vatRate: 19, reason: "Rabatt" },
    ],
  })],
  ["chargeOverPrecise", withInvoice({
    charges: [
      { amount: 10.005, baseAmount: 100.005, percentage: 10, vatCategory: "S", vatRate: 19, reason: "Versand" },
    ],
  })],
  ["allowanceBadReasonCode", withInvoice({
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 19, reasonCode: "FC" }],
  })],
  ["chargeBadReasonCode", withInvoice({
    charges: [{ amount: 10, vatCategory: "S", vatRate: 19, reasonCode: "95" }],
  })],
  ["allowanceZeroRateS", withInvoice({
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 0, reason: "Rabatt" }],
  })],
  ["chargeZeroRateS", withInvoice({
    charges: [{ amount: 10, vatCategory: "S", vatRate: 0, reason: "Versand" }],
  })],
  ...(["Z", "E", "AE", "K", "G"] as const).map(
    (c) =>
      [
        `allowanceRated_${c}`,
        withInvoice({
          allowances: [{ amount: 10, vatCategory: c, vatRate: 19, reason: "Rabatt" }],
          charges: [{ amount: 10, vatCategory: c, vatRate: 19, reason: "Versand" }],
          vatExemptionReasons: c === "E" ? { E: "Steuerfrei" } : undefined,
        }),
      ] as [string, InvoiceInput],
  ),
  ["allowanceRatedO", withInvoice({
    ...outOfScopeParty,
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
    allowances: [{ amount: 10, vatCategory: "O", vatRate: 0, reason: "Rabatt" }],
    charges: [{ amount: 10, vatCategory: "O", vatRate: 0, reason: "Versand" }],
  })],
  ["allowanceMixedWithO", withInvoice({
    ...outOfScopeParty,
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 19, reason: "Rabatt" }],
    charges: [{ amount: 10, vatCategory: "S", vatRate: 19, reason: "Versand" }],
  })],
  ...(["S", "Z", "E", "AE", "K", "G"] as const).map(
    (c) =>
      [
        `allowanceNoSellerId_${c}`,
        withInvoice({
          profile: "en16931",
          seller: { ...clean.seller, vatId: undefined, taxRegistrationId: undefined },
          buyer: { ...clean.buyer, vatId: undefined, legalRegistrationId: undefined },
          lines: [cleanLine({ vatCategory: c, vatRate: c === "S" ? 19 : 0 })],
          allowances: [
            { amount: 10, vatCategory: c, vatRate: c === "S" ? 19 : 0, reason: "Rabatt" },
          ],
          charges: [
            { amount: 10, vatCategory: c, vatRate: c === "S" ? 19 : 0, reason: "Versand" },
          ],
          vatExemptionReasons: c === "E" ? { E: "Steuerfrei" } : undefined,
        }),
      ] as [string, InvoiceInput],
  ),
  ["allowanceTaxRegOnly", withInvoice({
    profile: "en16931",
    seller: { ...clean.seller, vatId: undefined, taxRegistrationId: "18/181/08155" },
    lines: [cleanLine({ vatCategory: "G", vatRate: 0 })],
    allowances: [{ amount: 10, vatCategory: "G", vatRate: 0, reason: "Rabatt" }],
  })],
  ["declaredAllowanceTotals", withInvoice({
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 19, reason: "Rabatt" }],
    charges: [{ amount: 5, vatCategory: "S", vatRate: 19, reason: "Versand" }],
    declaredTotals: { allowanceTotalAmount: 1, chargeTotalAmount: 1 },
  })],
  ["declaredAllowanceTotalsOverPrecise", withInvoice({
    allowances: [{ amount: 10, vatCategory: "S", vatRate: 19, reason: "Rabatt" }],
    charges: [{ amount: 5, vatCategory: "S", vatRate: 19, reason: "Versand" }],
    declaredTotals: { allowanceTotalAmount: 10.005, chargeTotalAmount: 5.005 },
  })],
  ["lineAllowanceEmpty", withLine({
    allowances: [{ amount: undefined } as never],
    charges: [{ amount: undefined } as never],
  })],
  ["lineAllowanceOverPrecise", withLine({
    allowances: [{ amount: 1.005, baseAmount: 10.005, percentage: 10, reason: "Rabatt" }],
    charges: [{ amount: 1.005, baseAmount: 10.005, percentage: 10, reason: "Zuschlag" }],
  })],
  ["lineAllowanceBadReasonCode", withLine({
    allowances: [{ amount: 1, reasonCode: "FC" }],
    charges: [{ amount: 1, reasonCode: "95" }],
  })],

  // references, parties, periods
  ["payeeNoName", withInvoice({ payee: { name: "" } })],
  ["payeeSameAsSeller", withInvoice({ payee: { name: clean.seller.name } })],
  ["taxRepEmpty", withInvoice({
    taxRepresentative: { name: "", vatId: "", address: { city: "", postalCode: "", countryCode: "" } },
  })],
  ["taxRepNoAddress", withInvoice({
    taxRepresentative: { name: "Fiskal GmbH", vatId: "DE555555555" } as never,
  })],
  ["precedingNoNumber", withInvoice({ precedingInvoices: [{ invoiceNumber: "" }] })],
  ["supportingNoReference", withInvoice({ supportingDocuments: [{ reference: "" }] })],
  ["cardPanTooLong", withInvoice({
    payment: { meansCode: "48", card: { primaryAccountNumber: "4111111111111111" } },
  })],
  ["itemAttributeEmpty", withLine({ itemAttributes: [{ name: "", value: "" }] })],
  ["standardItemNoScheme", withLine({ standardItemId: { value: "04012345678901" } })],
  ["classificationNoScheme", withLine({
    itemClassifications: [{ code: "72154000" } as never],
  })],
  ["classificationBadScheme", withLine({
    itemClassifications: [{ code: "72154000", schemeId: "NOPE" }],
  })],
  ["badOriginCountry", withLine({ originCountryCode: "UK" })],
  ["badStandardItemScheme", withLine({
    standardItemId: { value: "04012345678901", schemeId: "9930" },
  })],
  ["emptyPeriod", withInvoice({ invoicingPeriod: {} })],
  ["invertedPeriod", withInvoice({
    invoicingPeriod: { startDate: "2026-07-31", endDate: "2026-07-01" },
  })],
  ["malformedPeriod", withInvoice({
    invoicingPeriod: { startDate: "01.07.2026", endDate: "31.07.2026" },
  })],
  ["emptyLinePeriod", withLine({ period: {} })],
  ["invertedLinePeriod", withLine({
    period: { startDate: "2026-07-31", endDate: "2026-07-01" },
  })],
  ["taxPointAndCode", withInvoice({
    taxPointDate: "2026-07-31",
    invoicingPeriod: { descriptionCode: "35" },
  })],
  ["badPeriodCode", withInvoice({ invoicingPeriod: { descriptionCode: "99" } })],
  ["taxCurrencyNoAmount", withInvoice({ vatAccountingCurrency: "SEK" })],
  ["taxAmountNoCurrency", withInvoice({ taxAmountInAccountingCurrency: 100 })],
  ["badTaxCurrency", withInvoice({
    vatAccountingCurrency: "SEKK",
    taxAmountInAccountingCurrency: 100,
  })],
  ["overPreciseAccountingAmounts", withInvoice({
    vatAccountingCurrency: "SEK",
    taxAmountInAccountingCurrency: 100.005,
    paidAmount: 10.005,
    roundingAmount: 0.005,
  })],
  ["badNoteSubjectCode", withInvoice({ note: "Hinweis", noteSubjectCode: "ZZ9" })],
  ["badObjectScheme", withInvoice({
    invoicedObjectIdentifier: { value: "OBJ-1", schemeId: "NOPE" },
  })],
  ["badLineObjectScheme", withLine({
    objectIdentifier: { value: "OBJ-1", schemeId: "NOPE" },
  })],
  ["badPartyIdentifierScheme", withInvoice({
    seller: { ...clean.seller, identifier: { value: "X", schemeId: "9930" } },
  })],
  ["badLegalRegistrationScheme", withInvoice({
    seller: { ...clean.seller, legalRegistrationId: "HRB 1", legalRegistrationSchemeId: "9930" },
  })],
  ["badVatexCode", withInvoice({
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasonCodes: { E: "NOT-A-VATEX" },
  })],
  ["badMimeCode", withInvoice({
    supportingDocuments: [
      { reference: "A", attachment: { filename: "a.zip", mimeCode: "application/zip", content: "AA==" } },
    ],
  })],
  ["badDeliveryLocationScheme", withInvoice({
    deliverToLocationId: { value: "LOC-1", schemeId: "9930" },
  })],
  ["duplicateAttachmentNames", withInvoice({
    supportingDocuments: [
      { reference: "A", attachment: { filename: "a.pdf", mimeCode: "application/pdf", content: "AA==" } },
      { reference: "B", attachment: { filename: "a.pdf", mimeCode: "application/pdf", content: "AA==" } },
    ],
  })],

  // payment groups
  ["transferPlusCard", withInvoice({
    payment: {
      meansCode: "58",
      iban: "DE02120300000000202051",
      card: { primaryAccountNumber: "411111**11" },
    },
  })],
  ["cardComplete", withInvoice({
    payment: { meansCode: "48", card: { primaryAccountNumber: "411111**11" } },
  })],
  ["directDebitIncomplete", withInvoice({
    payment: { meansCode: "59", directDebit: {} },
  })],
  ["negativeGrossPrice", withLine({ grossUnitPrice: -200, priceDiscount: -50 })],
  ["creditTransferGroupNoIban", withInvoice({
    payment: { meansCode: "97", accountName: "Acme GmbH", bic: "BYLADEM1001" },
  })],
  ["outOfScopeAllowanceWithVatIds", withInvoice({
    lines: [cleanLine({ vatCategory: "O", vatRate: undefined })],
    allowances: [{ amount: 10, vatCategory: "O", reason: "Rabatt" }],
    charges: [{ amount: 10, vatCategory: "O", reason: "Versand" }],
  })],
  ["cardPlusTransferAndDebit", withInvoice({
    payment: {
      meansCode: "48",
      card: { primaryAccountNumber: "411111**11" },
      iban: "DE02120300000000202051",
      directDebit: { mandateReference: "M-1", creditorIdentifier: "DE98ZZZ09999999999", debitedAccount: "DE98700500001234567890" },
    },
  })],
  ["debitPlusTransfer", withInvoice({
    payment: {
      meansCode: "59",
      iban: "DE02120300000000202051",
      directDebit: { mandateReference: "M-1", creditorIdentifier: "DE98ZZZ09999999999", debitedAccount: "DE98700500001234567890" },
    },
  })],
  ["directDebitBadIban", withInvoice({
    payment: {
      meansCode: "59",
      directDebit: {
        mandateReference: "M-1",
        creditorIdentifier: "DE98ZZZ09999999999",
        debitedAccount: "DE98700500001234567891",
      },
    },
  })],

  // wave C — the Peppol tail. Everything here is on the peppol-bis-3 profile,
  // because that is the only profile on which any of it fires.
  ["peppolNoReference", withInvoice({
    profile: "peppol-bis-3",
    buyerReference: undefined,
    orderReference: undefined,
  })],
  ["duplicateVatCurrency", withInvoice({ vatAccountingCurrency: "EUR", taxAmountInAccountingCurrency: 285 })],
  ["convertedVatSign", withInvoice({ vatAccountingCurrency: "USD", taxAmountInAccountingCurrency: -310 })],
  ["peppolSameCurrency", withInvoice({
    profile: "peppol-bis-3",
    vatAccountingCurrency: "EUR",
    taxAmountInAccountingCurrency: 285,
  })],
  // STD: in the CEN list and not in Peppol's since 3.0.21, which admits STN,
  // the code that replaced it (see scripts/build-peppol.mjs).
  ["peppolUnknownCurrency", withInvoice({ profile: "peppol-bis-3", currency: "STD" })],
  ["peppolUnroutableScheme", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "EM", value: "a@b.example" } },
  })],
  ["peppolBadGln", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0088", value: "7300010000002" } },
  })],
  ["peppolBadNorwegianOrg", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0192", value: "991825828" } },
  })],
  ["peppolBadDanishCvr", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0184", value: "DK1234567" } },
  })],
  ["peppolBadBelgianNumber", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0208", value: "0848934497" } },
  })],
  ["peppolBadItalianCodes", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0201", value: "TOOLONG" }, identifier: { schemeId: "0210", value: "123" } },
    buyer: { ...clean.buyer, electronicAddress: { schemeId: "9906", value: "IT01234567890" }, identifier: { schemeId: "0211", value: "IT01234567890" } },
  })],
  ["peppolBadItalianEndpointCf", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "9907", value: "123" } },
  })],
  ["peppolBadSwedishOrg", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0007", value: "2021005488" } },
  })],
  ["peppolBadAbn", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, electronicAddress: { schemeId: "0151", value: "51824753557" } },
  })],
  ["peppolBadDanishSecondary", withInvoice({
    profile: "peppol-bis-3",
    seller: { ...clean.seller, identifier: { schemeId: "0096", value: "123" } },
    buyer: { ...clean.buyer, identifier: { schemeId: "0198", value: "12345678" } },
  })],
  // The Dutch rules 3.0.21 added: KVK (0106), OIN (0190), establishment
  // number (0217), VAT number as an address (9944) and as a VAT identifier.
  ["peppolBadDutchIdentifiers", withInvoice({
    profile: "peppol-bis-3",
    seller: {
      ...clean.seller,
      electronicAddress: { schemeId: "9944", value: "NL123456789" },
      identifier: { schemeId: "0217", value: "12345678" },
      legalRegistrationId: "1234567",
      legalRegistrationSchemeId: "0106",
    },
    buyer: {
      ...clean.buyer,
      vatId: "NL123456789",
      electronicAddress: { schemeId: "0190", value: "1234567890" },
    },
  })],
  ["peppolPercentageNoBase", withInvoice({
    profile: "peppol-bis-3",
    allowances: [{ amount: 50, percentage: 5, vatCategory: "S", vatRate: 19 }],
  })],
  ["peppolBaseNoPercentage", withInvoice({
    profile: "peppol-bis-3",
    charges: [{ amount: 50, baseAmount: 1000, vatCategory: "S", vatRate: 19 }],
  })],
  ["peppolAllowanceArithmetic", withInvoice({
    profile: "peppol-bis-3",
    allowances: [{ amount: 60, baseAmount: 1000, percentage: 5, vatCategory: "S", vatRate: 19 }],
  })],
  ["peppolPriceGroup", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ unitPrice: 91, grossUnitPrice: 100, priceDiscount: 10 })],
  })],
  ["peppolVatSignMismatch", withInvoice({
    profile: "peppol-bis-3",
    vatAccountingCurrency: "SEK",
    taxAmountInAccountingCurrency: -3200,
  })],
  ["peppolDirectDebitNoMandate", withInvoice({
    profile: "peppol-bis-3",
    payment: { meansCode: "59", directDebit: { debitedAccount: "DE02120300000000202051" } },
  })],
  ["peppolLinePeriodOutside", withInvoice({
    profile: "peppol-bis-3",
    deliveryDate: undefined,
    invoicingPeriod: { startDate: "2026-07-01", endDate: "2026-07-31" },
    lines: [cleanLine({ period: { startDate: "2026-06-01", endDate: "2026-08-31" } })],
  })],
  ["peppolBaseQuantityZero", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ baseQuantity: 0 })],
  })],
  ["peppolBadTypeCode", withInvoice({ profile: "peppol-bis-3", invoiceTypeCode: "325" })],
  // "261" is on the credit-note half of BR-CL-01 and not on the invoice half,
  // so this build routes it to a ubl:CreditNote — where Peppol judges it by
  // P0101, whose list is 381/396/81/83/532 and does not contain it. P0100 must
  // NOT fire here: its context element does not exist on that document.
  ["peppolBadCreditNoteTypeCode", withInvoice({
    profile: "peppol-bis-3",
    invoiceTypeCode: "261",
  })],
  ["peppolNoteSubjectCode", withInvoice({
    profile: "peppol-bis-3",
    note: "Delivery in two parts.",
    noteSubjectCode: "AAI",
  })],
  ["peppolGermanOnlyTypeCode", withInvoice({
    profile: "peppol-bis-3",
    invoiceTypeCode: "384",
    precedingInvoices: [{ invoiceNumber: "2026-000141" }],
    buyer: {
      ...clean.buyer,
      vatId: "FR12345678901",
      address: { city: "Lyon", postalCode: "69001", countryCode: "FR" },
    },
  })],
  ["peppolVatexCategoryMismatch", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasons: { E: "Exento" },
    vatExemptionReasonCodes: { E: "VATEX-EU-G" },
  })],
  ["peppolVatexOnE", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "AE", vatRate: 0 })],
    buyer: { ...clean.buyer, vatId: "FR12345678901" },
    vatExemptionReasonCodes: { AE: "VATEX-EU-D" },
  })],
  ["peppolVatexOnE2", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "AE", vatRate: 0 })],
    buyer: { ...clean.buyer, vatId: "FR12345678901" },
    vatExemptionReasonCodes: { AE: "VATEX-EU-F" },
  })],
  ["peppolVatexOnE3", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "AE", vatRate: 0 })],
    buyer: { ...clean.buyer, vatId: "FR12345678901" },
    vatExemptionReasonCodes: { AE: "VATEX-EU-J" },
  })],
  ["peppolVatexOnOthers", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasons: { E: "Exento" },
    vatExemptionReasonCodes: { E: "VATEX-EU-O" },
  })],
  ["peppolVatexOnOthers2", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasons: { E: "Exento" },
    vatExemptionReasonCodes: { E: "VATEX-EU-IC" },
  })],
  ["peppolVatexOnOthers3", withInvoice({
    profile: "peppol-bis-3",
    lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
    vatExemptionReasons: { E: "Exento" },
    vatExemptionReasonCodes: { E: "VATEX-EU-AE" },
  })],

  // wave C — the regional Spanish categories.
  ["regionalNoSellerId", withInvoice({
    seller: { name: "Acme SL", address: { city: "Las Palmas", postalCode: "35001", countryCode: "ES" } } as never,
    lines: [
      cleanLine({ id: "1", vatCategory: "L", vatRate: 7 }),
      cleanLine({ id: "2", vatCategory: "M", vatRate: 10 }),
    ],
  })],
  ["regionalNoRate", withInvoice({
    lines: [
      cleanLine({ id: "1", vatCategory: "L", vatRate: undefined }),
      cleanLine({ id: "2", vatCategory: "M", vatRate: undefined }),
    ],
  })],
  ["regionalAllowanceNoRate", withInvoice({
    seller: { name: "Acme SL", address: { city: "Las Palmas", postalCode: "35001", countryCode: "ES" } } as never,
    lines: [cleanLine({ vatCategory: "L", vatRate: 7 })],
    allowances: [
      { amount: 25, vatCategory: "L", reason: "Descuento" },
      { amount: 25, vatCategory: "M", reason: "Descuento" },
    ],
    charges: [
      { amount: 25, vatCategory: "M", reason: "Transporte" },
      { amount: 25, vatCategory: "L", reason: "Transporte" },
    ],
  })],
  ["regionalExemptionReason", withInvoice({
    lines: [
      cleanLine({ id: "1", vatCategory: "L", vatRate: 7 }),
      cleanLine({ id: "2", vatCategory: "M", vatRate: 10 }),
    ],
    vatExemptionReasons: { L: "Exento", M: "Exento" },
  })],
  ["mixedSplit", withInvoice({ lines: [cleanLine({vatCategory:"S"}), cleanLine({id:"2",vatCategory:"B"})] })],
  ["splitPaymentCategory", withLine({ vatCategory: "B" as never, vatRate: 22 })],
  // Wave D. A date that is well-formed but names no day on the calendar: the
  // shape regex accepts it, `xs:date` does not, and the two reachable ids for
  // it differ by profile.
  ["impossibleDate", withInvoice({ issueDate: "2026-02-30", dueDate: "2026-13-01" })],
  [
    "impossibleDatePeppol",
    withInvoice({ profile: "peppol-bis-3", issueDate: "2026-02-30" }),
  ],
  // Wave D. P0110 was implemented in 0.2.0 after three waves of being omitted
  // on an inverted premise; it gets battery coverage so it cannot quietly
  // regress the same way.
  [
    "vatexPinsTheCategory",
    withInvoice({
      profile: "peppol-bis-3",
      vatExemptionReasonCodes: { S: "VATEX-EU-I" },
    }),
  ],
  // 2026-08-12, finding 9. Until now the stated BT-131, BT-116 and BT-117 were
  // read out of a document and thrown away, so PEPPOL-EN16931-R120, the -08
  // family and BR-CO-17 were genuinely unreachable from caller input and the
  // note below said so. `declaredTotals` now carries them, which makes all
  // three reachable — a caller can state them directly, and both parsers do.
  [
    "declaredLineAndBreakdownDisagree",
    withInvoice({
      declaredTotals: {
        lineNetAmounts: [77.77],
        subtotals: [
          { category: "S", rate: 19, taxableAmount: 55.55, taxAmount: 11.11 },
        ],
      },
    }),
  ],
  [
    "declaredVatAmountOutsideTheTolerance",
    withInvoice({
      declaredTotals: {
        subtotals: [
          { category: "S", rate: 19, taxableAmount: 1500, taxAmount: 0 },
        ],
      },
    }),
  ],
  // 2026-08-12, second pass. The fixture above fires `BR-S-08` and nothing
  // else in that family, and for a while the count in this file treated the
  // other eight members as unreachable on that evidence alone. They are not:
  // the rule is one per VAT category, and a caller can state a wrong taxable
  // amount on any of the nine. Whether a battery happens to exercise a rule
  // says nothing about whether a caller can trip it, and reading it as if it
  // did put "you cannot trip this rule" on eight pages that readers can trip.
  // One fixture per category, so no member can go unexercised again.
  ...declaredTaxableWrongPerCategory,
  // Input the generators cannot write faithfully (rules-representable.ts,
  // from the 2026-09-23 fuzz run), and a wrongly typed field (ATW-INPUT-TYPE).
  ["textOnlyNul", withInvoice({ note: "\u0000" })],
  ["vatRateRounded", withLine({ vatRate: 5.125 })],
  ["vatRateHuge", withLine({ vatRate: 1e308 })],
  // A rate kept as a fraction (rules-vat.ts): 0.19 for 19% validated clean.
  ["vatRateFraction", withLine({ vatRate: 0.19 })],
  ["allowancePercentNaN", withLine({ allowances: [{ amount: 1, percentage: Number.NaN, reason: "Discount" }] })],
  ["grossPriceHuge", withLine({ grossUnitPrice: 1e21 })],
  ["wrongType", withInvoice({ payment: { ...clean.payment!, meansCode: 58 as unknown as string } })],
  // A document read from XML (declaredTotals.syntax is what the readers set):
  // BT-24 absent is BR-01; no stated VAT breakdown is BR-CO-18 and BR-S-01,
  // which a computed breakdown can never trigger (differential test, 2026-09-23).
  ["documentNoBT24", withInvoice({
    declaredTotals: {
      syntax: "ubl",
      specificationIdentifier: "",
      subtotals: [{ category: "S", rate: 19, taxableAmount: 1500, taxAmount: 285 }],
    },
  })],
  ["unknownProfile", withInvoice({ profile: "zz" as never })],
  ["documentNoBreakdown", withInvoice({ declaredTotals: { syntax: "ubl", specificationIdentifier: "urn:cen.eu:en16931:2017" } })],
  ...documentBreakdownPerCategory,
  // BR-DEC-19 / -20 / -23 are measured on the serialised value (rules-
  // decimals.ts). A document that writes "1500.000" states three decimals
  // whatever the number is, and the readers record it in `overPrecise`. These
  // three sat in ARITHMETIC_INVARIANTS until 2026-09-23 for want of this
  // fixture, while rules-decimals.test.ts already fired BR-DEC-23 from XML.
  ["documentOverPreciseBreakdownAndLine", withInvoice({
    declaredTotals: {
      syntax: "ubl",
      specificationIdentifier: "urn:cen.eu:en16931:2017",
      subtotals: [{ category: "S", rate: 19, taxableAmount: 1500, taxAmount: 285 }],
      overPrecise: [
        { field: "BT-116", decimals: 3, text: "1500.000", xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal[1]/cbc:TaxableAmount", group: 1 },
        { field: "BT-117", decimals: 3, text: "285.000", xpath: "/ubl:Invoice/cac:TaxTotal/cac:TaxSubtotal[1]/cbc:TaxAmount", group: 1 },
        { field: "BT-131", decimals: 3, text: "1500.000", xpath: "/ubl:Invoice/cac:InvoiceLine[1]/cbc:LineExtensionAmount", line: 1 },
      ],
    },
  })],
  // BR-45 / BR-46 / BR-47 / BR-48 on the breakdown a document STATES
  // (rules-vat.ts, 0.10.0): a group with no figures and no category. A group
  // with no taxable amount validated clean until then. This is also what
  // reaches BR-47 now: its computed-path twin only fires when no input item
  // is uncategorised (BR-CO-04 and BR-32/37 report those).
  ["documentStatedGroupIncomplete", withInvoice({
    declaredTotals: statedDocument([{}]),
  })],
  // The VAT scenarios (rules-defaults.ts, 0.14.0): business facts in place of
  // codes. Each fixture states a scenario, so validateInput judges the facts as
  // stated and everything else on the explicit invoice they stand for.
  ["vatScenarioApplied", withFacts({
    vatScenario: "intra-eu-services",
    buyer: { ...clean.buyer, vatId: "FR12345678901", address: { city: "Lyon", postalCode: "69001", countryCode: "FR" } },
    lines: [factLine()],
  })],
  ["vatScenarioUnknown", withFacts({
    lines: [factLine({ vatScenario: "intra-eu-service" as never })],
  })],
  ["vatScenarioConflict", withFacts({
    lines: [factLine({ vatScenario: "export", vatCategory: "S", vatRate: 19 })],
  })],
  ["vatScenarioFactMissing", withFacts({
    vatScenario: "intra-eu-goods",
    buyer: { ...clean.buyer, vatId: "FR12345678901", address: { city: "Lyon", postalCode: "69001", countryCode: "FR" } },
    lines: [factLine()],
  })],
  ["vatScenarioUnsupported", withFacts({
    vatScenario: "small-business-exemption",
    seller: { ...clean.seller, address: { city: "Linz", postalCode: "4020", countryCode: "AT" } },
    lines: [factLine()],
  })],
  // An IBAN and no payment means code: "58" is inferred and noted (0.14.0).
  ["paymentMeansInferred", withFacts({
    payment: { iban: "DE02120300000000202051", accountName: "Acme GmbH" },
  })],
  // The identifier checks (rules-identifiers.ts): a Leitweg-ID with a wrong
  // check digit in BT-10, one without its hyphens under scheme 0204, an IBAN
  // with a wrong check digit outside BR-DE-19's reach (credit transfer 30), a
  // lower-case BIC, and a SIREN and a SIRET whose Luhn checks fail.
  ["leitwegIdCheckDigits", withInvoice({ buyerReference: "04011000-1234512345-07" })],
  ["leitwegIdForm", withInvoice({
    buyer: { ...clean.buyer, electronicAddress: { schemeId: "0204", value: "04011000123451234506" } },
  })],
  ["ovtBareId", withInvoice({
    buyer: { ...clean.buyer, electronicAddress: { schemeId: "0216", value: "12345671" } },
  })],
  ["ibanCheckDigits", withInvoice({ payment: { meansCode: "30", iban: "DE02120300000000202052" } })],
  ["bicCase", withInvoice({ payment: { ...clean.payment!, bic: "byladem1001" } })],
  ["sirenCheckDigit", withInvoice({
    seller: { ...clean.seller, legalRegistrationId: "123456789", legalRegistrationSchemeId: "0002" },
  })],
  ["siretCheckDigit", withInvoice({ buyer: { ...clean.buyer, identifier: { schemeId: "0009", value: "12345678200011" } } })],
];

/** Every finding the battery produces, tagged with the case that produced it. */
const harvested: { fixture: string; error: TeachingError }[] = [];
for (const [fixture, invoice] of BATTERY) {
  const result = validateInput(invoice);
  for (const error of [
    ...result.errors,
    ...result.warnings,
    ...result.information,
  ]) {
    harvested.push({ fixture, error });
  }
}

// XML-only rules must also fire on a real file.
const ids = (xml: string) => validate(xml).errors.map(e => e.rule);
it("keeps extension permissions scoped to the exact BT-24", () => {
  expect(ids(extension.replace('schemeID="9930"', 'schemeID="XR02"'))).not.toContain("BR-CL-25");
  expect(ids(ubl.replace('schemeID="9930"', 'schemeID="XR02"'))).toContain("BR-CL-25");
  expect(ids(payment.replace("1891.79</cbc:PayableAmount>", "1896.79</cbc:PayableAmount>"))).toEqual([]);
  expect(ids(payment)).toContain("BR-DEX-09");
});
it("checks the received process and endpoints in both syntaxes", () => {
  expect(ids(ubl.replace(/<cbc:ProfileID>.*?<\/cbc:ProfileID>/, ""))).toContain("PEPPOL-EN16931-R001");
  expect(ids(cii.replace(/<ram:BusinessProcessSpecifiedDocumentContextParameter>[\s\S]*?<\/ram:BusinessProcessSpecifiedDocumentContextParameter>/, ""))).toContain("PEPPOL-EN16931-R001");
  expect(ids(ubl.replace(/<cbc:EndpointID.*?<\/cbc:EndpointID>/g, ""))).toEqual(expect.arrayContaining(["PEPPOL-EN16931-R010", "PEPPOL-EN16931-R020"]));
});
it("preserves R120 as a warning in XRechnung and fatal in Peppol", () => {
  const xml = ubl.replace("1500.00</cbc:LineExtensionAmount>", "1501.00</cbc:LineExtensionAmount>");
  expect(validate(xml).warnings.map(f => f.rule)).toContain("PEPPOL-EN16931-R120");
  expect(validate(xml, { profile: "peppol-bis-3" }).errors.map(f => f.rule)).toContain("PEPPOL-EN16931-R120");
});

it("keeps historical XRechnung 2.1 outside the 3.0 transport overlay", () => {
  const legacy = ubl.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:xoev-de:kosit:standard:xrechnung_2.1")
    .replace(/<cbc:ProfileID>.*?<\/cbc:ProfileID>/, "")
    .replace(/<cbc:EndpointID.*?<\/cbc:EndpointID>/g, "");
  expect(ids(legacy)).toEqual([]);
});
const firedIds = [...new Set([...harvested.map(h => h.error.rule), ...documentCases.flatMap(xml => { const r = validate(xml); return [...r.errors, ...r.warnings].map(f => f.rule); })])].sort();

/**
 * Every rule id this build can emit, read out of the source rather than typed
 * here.
 *
 * Two halves, because the rules emit their ids two ways:
 *
 *  1. Literals. Most rules carry `rule: "BR-CL-14"` or hold the id in a spec
 *     table, so a scan of the string literals in src/ finds them.
 *  2. The per-category families. Nine VAT categories × ten suffixes, built at
 *     runtime as `BR-${CATEGORY_RULE_INFIX[category]}-${suffix}` in rules.ts,
 *     rules-vat.ts and rules-allowance.ts. No literal exists to scan, so the
 *     grid is expanded from the same table the rules use. Members outside the
 *     grid (BR-IC-11/-12, BR-O-11..-14) are literals and come from half 1.
 *
 * A scan of literals will also pick up a rule id merely *named* in a comment.
 * That is the intended trade: an id mentioned in src/ and fired by nothing is
 * something a reader should be told about, and NOT_IMPLEMENTED below is where
 * a genuinely unimplemented one is recorded, in the open.
 */
const RULE_ID_IN_SOURCE = /"((?:BR|PEPPOL|ATW|UBL|CII|DE-R|NL-R|IT-R)-[A-Za-z0-9-]+)"/g;

const srcDir = new URL(".", import.meta.url);

const literalRuleIds = readdirSync(srcDir)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .flatMap((name) => [
    ...readFileSync(new URL(name, srcDir), "utf8").matchAll(RULE_ID_IN_SOURCE),
  ])
  .map((match) => match[1]);

const perCategoryGrid = Object.values(CATEGORY_RULE_INFIX).flatMap((infix) =>
  Array.from({ length: 10 }, (_unused, i) => `BR-${infix}-${String(i + 1).padStart(2, "0")}`),
);

const ALL_RULE_IDS = [
  ...new Set([...literalRuleIds, ...perCategoryGrid]),
].sort();

/**
 * The rule ids no caller input can reach, each with the reason.
 *
 * These constrain figures the library computes rather than figures it reads.
 * `computeTotals` rounds every amount to two decimals before it is written, it
 * builds one breakdown group per category-and-rate pair present on the lines,
 * and it derives each group's taxable and VAT amounts from those lines. So the
 * rules below can only fire if that arithmetic regresses — which is what they
 * are for, and why leaving them in is right even though no fixture reaches
 * them.
 *
 * Being on this list is a claim about the *rule*, not about this battery. If a
 * caller can state the figure a rule checks, the rule is reachable and belongs
 * in BATTERY, however awkward the fixture. That distinction is the whole of
 * finding 9: the `-08` family sat here while callers could trip all nine.
 */
const ARITHMETIC_INVARIANTS: Record<string, string> = {
  // BR-12, BR-13, BR-14 and BR-15 sat here until 0.6.0, with the reason "the
  // total is computed, never read". That was true of the JSON model and false
  // of a parsed document, and the four rules are the presence rules for exactly
  // the case the readers used to drop. `declaredTotals.defects` makes the
  // absence a fact the model can hold, so the fixtures above reach them and
  // they are ordinary reachable rules now — the same move the `-08` family made
  // in 0.4.0, for the same reason.
  // BR-45, BR-46, BR-48, BR-DEC-19, BR-DEC-20 and BR-DEC-23 were the last six,
  // until adversarial review on 2026-09-23 tripped all of them from a document:
  // the three BR-DEC rules through a stated value written to three decimals
  // (and the reasons here named the wrong terms, BT-106/109/115 for what are
  // BT-116/117/131), and BR-45/46/48 through a stated group with a missing
  // figure, which 0.10.0 checks. The list is empty. It stays, because the next
  // rule that only guards this library's own arithmetic belongs here, with its
  // reason, and a rule that is neither fired nor listed still fails the suite.
  // The per-category -01 and -09 families sat here too, all eighteen, then
  // fourteen after 0.9.0. None of them belongs: on a document read from XML
  // the stated breakdown is checked, so every member is reachable, and
  // documentBreakdownPerCategory above fires each one.
};

/**
 * Rule ids named in src/ but not implemented — deliberately, and with the
 * reason recorded here rather than in a comment nobody greps.
 *
 * Empty today. It is not a place to park a rule that is merely inconvenient to
 * fire: a rule with an implementation belongs in BATTERY or in
 * ARITHMETIC_INVARIANTS, and putting it here instead would hide exactly the
 * gap those two lists exist to expose.
 */
const NOT_IMPLEMENTED: string[] = [];

describe("the rule set as a whole", () => {
  it("fires each per-category document fixture's own rule, and no other rule of that category", () => {
    for (const [name, invoice] of documentBreakdownPerCategory) {
      const category = name.replace(/^document(MissingGroup|GroupVatWrong)/, "") as VatCategory;
      const infix = CATEGORY_RULE_INFIX[category];
      const target = `BR-${infix}-${name.startsWith("documentMissingGroup") ? "01" : "09"}`;
      const result = validateInput(invoice);
      const family = [...result.errors, ...result.warnings, ...result.information]
        .map((e) => e.rule)
        .filter((rule) => rule.startsWith(`BR-${infix}-`));
      expect([...new Set(family)], name).toEqual([target]);
    }
  });

  it("never throws, whatever it is handed", () => {
    for (const [fixture, invoice] of BATTERY) {
      expect(() => validateInput(invoice), fixture).not.toThrow();
    }
  });

  it("is exercised by the battery", () => {
    expect(harvested.length).toBeGreaterThanOrEqual(270);
    expect(firedIds.length).toBeGreaterThan(0);
  });

  // WHY THERE IS NO NUMBER HERE ANY MORE.
  //
  // This test used to read `expect(firedIds.length).toBe(N)`. N was 248, then
  // 251, then 254, and it was wrong twice — not because the library changed,
  // but because a literal cannot tell you *which* rule is missing, only that
  // the total moved. The 254 was the worse kind of wrong: it passed. It
  // recorded the size of this battery and was read as the count of rules a
  // caller can trip, and on that reading eight rule pages told readers "you
  // cannot trip this rule" about rules they can trip.
  //
  // So the guard is completeness, not arithmetic. Every rule id this build can
  // emit is either fired by the battery or named in ARITHMETIC_INVARIANTS with
  // the reason it cannot be. A new rule that nobody exercises fails this test
  // and the failure names the id.
  // Pins each rule's severity. Mutation testing on 2026-09-23 found that 13
  // rules could be downgraded from fatal to warning with every test still
  // green: the suite checked which rule ids fired, never how severe they were,
  // and a warning does not make an invoice invalid. The battery above reaches
  // every reachable rule (the test below enforces that), so one snapshot of
  // rule -> severities covers them all, including rules added later.
  //
  // A deliberate severity change shows up here as a snapshot diff: review it,
  // then run vitest with -u.
  it("keeps every rule at its reviewed severity", () => {
    const seen = new Map<string, Set<string>>();
    for (const [, inv] of BATTERY) {
      const r = validateInput(inv);
      for (const f of [...r.errors, ...r.warnings, ...r.information]) {
        if (!seen.has(f.rule)) seen.set(f.rule, new Set());
        seen.get(f.rule)!.add(f.severity);
      }
    }
    const pinned = Object.fromEntries(
      [...seen.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([rule, sev]) => [rule, [...sev].sort().join("|")]),
    );
    expect(pinned).toMatchSnapshot();
  });

  // The snapshot above pins what the Peppol rules do; this pins it to what
  // Peppol says. scripts/build-peppol.mjs fails when the pinned schematron
  // flags a known id differently from its WARNING_R_IDS, and this fails when
  // the rule family reports an id at a different severity from that list.
  // R052 and R053 had neither half: 3.0.21 made them fatal, and this library
  // went on reporting them as warnings without any test noticing.
  it("reports every Peppol rule id at the flag the pinned schematron gives it", () => {
    const script = readFileSync(new URL("../scripts/build-peppol.mjs", import.meta.url), "utf8");
    const list = (name: string): string[] => {
      const match = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(script);
      if (!match) throw new Error(`scripts/build-peppol.mjs no longer declares ${name}`);
      return [...match[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    };
    const known = list("KNOWN_R_IDS");
    const warnings = list("WARNING_R_IDS");
    // Where the family departs from the flag on purpose. The CII R002 is
    // fatal, the UBL one cannot fail, and `profile` does not say which syntax
    // will be emitted; see the rule in rules-peppol.ts.
    const departures: Record<string, string> = { "PEPPOL-EN16931-R002": "warning" };

    const seen = new Map<string, Set<string>>();
    for (const [, inv] of BATTERY) {
      if (inv.profile !== "peppol-bis-3") continue;
      const r = validateInput(inv);
      for (const f of [...r.errors, ...r.warnings, ...r.information]) {
        if (!known.includes(f.rule)) continue;
        if (!seen.has(f.rule)) seen.set(f.rule, new Set());
        seen.get(f.rule)!.add(f.severity);
      }
    }
    // Every national identifier rule is implemented, so every one must be seen,
    // or a severity could drift on a rule this loop never reaches.
    for (const id of known.filter((k) => k.startsWith("PEPPOL-COMMON-"))) {
      expect([...seen.keys()], id).toContain(id);
    }
    for (const [rule, severities] of seen) {
      const flag = departures[rule] ?? (warnings.includes(rule) ? "warning" : "fatal");
      expect([...severities], rule).toEqual([flag]);
    }
  });

  // A PEPPOL_REF trial run of scripts/build-peppol.mjs rewrites
  // src/codelists/peppol.ts and only warns, so this is what stops such a file
  // being committed: the lists this build ships must come from the file the
  // pins name, and the generated header says which file that was.
  it("ships the Peppol code lists generated from the pinned schematron", () => {
    const script = readFileSync(new URL("../scripts/build-peppol.mjs", import.meta.url), "utf8");
    const pin = (re: RegExp): string => {
      const match = re.exec(script);
      if (!match) throw new Error(`scripts/build-peppol.mjs no longer declares ${re.source}`);
      return match[1]!;
    };
    const generated = readFileSync(new URL("./codelists/peppol.ts", import.meta.url), "utf8");
    expect(generated).toContain(` * Release: Peppol BIS Billing ${pin(/const VERSION = "([^"]+)"/)}\n`);
    expect(generated).toContain(` * Ref:     ${pin(/const REF = process\.env\.PEPPOL_REF \?\? "([^"]+)"/)}\n`);
    expect(generated).toContain(` * SHA-256: ${pin(/const SCH_SHA256 = "([0-9a-f]{64})"/)}\n`);
  });

  // Rules that ALSO guard the library's own computed breakdown and totals.
  // Mutation testing on 2026-09-23 showed each could be deleted, or downgraded
  // to a warning, with the suite green. Here they are handed deliberately
  // corrupted totals through the rule context, and each must fire, fatal.
  //
  // This used to iterate ARITHMETIC_INVARIANTS. That list is about
  // reachability, and as rules left it for being reachable from a document
  // they silently left this test too, until with the list empty it asserted
  // nothing and all six last members could be downgraded unnoticed (review,
  // 2026-09-23). Guarding the arithmetic is a second job these rules keep
  // whether or not a caller can also reach them, so the list is its own.
  const COMPUTED_ARITHMETIC_GUARDS = [
    ...Object.values(CATEGORY_RULE_INFIX).flatMap((infix) => [`BR-${infix}-01`, `BR-${infix}-08`, `BR-${infix}-09`]),
    "BR-CO-17",
    "BR-CO-18",
    "BR-45",
    "BR-46",
    "BR-47",
    "BR-48",
    "BR-DEC-19",
    "BR-DEC-20",
    "BR-DEC-23",
  ];
  it("fires every rule that guards the computed arithmetic, fatal, on corrupted totals", () => {
    const rateFor: Record<string, number | undefined> = { S: 19, L: 7, M: 10, O: undefined };
    const corruptions: [string, (t: InvoiceTotals) => InvoiceTotals][] = [
      ["no breakdown", (t) => ({ ...t, subtotals: [] })],
      ["taxable +5", (t) => ({ ...t, subtotals: t.subtotals.map((g) => ({ ...g, taxableAmount: g.taxableAmount + 5 })) })],
      ["tax +5", (t) => ({ ...t, subtotals: t.subtotals.map((g) => ({ ...g, taxAmount: g.taxAmount + 5 })) })],
      ["group fields missing", (t) => ({
        ...t,
        subtotals: t.subtotals.map((g) => ({ ...g, taxableAmount: undefined, taxAmount: undefined, rate: undefined }) as never),
      })],
      ["group category missing", (t) => ({
        ...t,
        subtotals: t.subtotals.map((g) => ({ ...g, category: undefined }) as never),
      })],
      ["three-decimal breakdown", (t) => ({
        ...t,
        subtotals: t.subtotals.map((g) => ({ ...g, taxableAmount: g.taxableAmount + 0.001, taxAmount: g.taxAmount + 0.001 })),
      })],
      ["three decimals", (t) => ({
        ...t,
        lineNetAmounts: t.lineNetAmounts.map((a) => a + 0.001),
        lineExtensionAmount: t.lineExtensionAmount + 0.001,
        taxExclusiveAmount: t.taxExclusiveAmount + 0.001,
        payableAmount: t.payableAmount + 0.001,
      })],
    ];
    const fired = new Map<string, Set<string>>();
    for (const category of ["S", ...Object.keys(CATEGORY_RULE_INFIX)] as VatCategory[]) {
      const inv = withInvoice({
        lines: [cleanLine({ vatCategory: category, vatRate: rateFor[category] ?? 0 })],
        vatExemptionReasons: category === "E" ? { E: "Exempt under Article 135" } : undefined,
        buyer: category === "G" ? { ...clean.buyer, address: { ...clean.buyer.address, countryCode: "US" } } : clean.buyer,
      });
      const base = makeRuleContext(inv);
      if (!base.totals.totals) continue;
      for (const [, corrupt] of corruptions) {
        const ctx: RuleContext = { ...base, totals: { totals: corrupt(base.totals.totals) } };
        for (const rule of inputRules) {
          let result;
          try {
            result = rule(inv, ctx);
          } catch (error) {
            // A rule other than the one under test may trip over a group with
            // no amounts (real totals always carry them); runInputRules turns
            // that into ATW-INPUT-TYPE, and here it is simply skipped (as is a
            // RangeError from rounding the missing amount).
            if (error instanceof TypeError || error instanceof RangeError) continue;
            throw error;
          }
          for (const f of [result].flat()) {
            if (!f) continue;
            if (!fired.has(f.rule)) fired.set(f.rule, new Set());
            fired.get(f.rule)!.add(f.severity);
          }
        }
      }
    }
    expect(COMPUTED_ARITHMETIC_GUARDS.length).toBeGreaterThan(0);
    const notFatal = [...new Set([...COMPUTED_ARITHMETIC_GUARDS, ...Object.keys(ARITHMETIC_INVARIANTS)])]
      .filter((id) => !fired.get(id)?.has("fatal"));
    expect(notFatal, "arithmetic guards that no corruption made fire as fatal").toEqual([]);
  });

  // The test above proves each rule id fires somewhere. This one ties each
  // corruption to the branch it must trip, because a rule id can survive with
  // one of its branches dead: the -01 duplicate-group and extra-group checks,
  // computed -08, BR-47 and BR-CO-17 all survived a downgrade to warning
  // (review, 2026-09-23).
  it("trips the specific branch each corruption targets", () => {
    const fatalRules = (inv: InvoiceInput, corrupt: (t: InvoiceTotals) => InvoiceTotals) => {
      const base = makeRuleContext(inv);
      const ctx: RuleContext = { ...base, totals: { totals: corrupt(base.totals.totals!) } };
      const fired = new Set<string>();
      for (const rule of inputRules) {
        let result;
        try {
          result = rule(inv, ctx);
        } catch (error) {
          if (error instanceof TypeError || error instanceof RangeError) continue;
          throw error;
        }
        for (const f of [result].flat()) if (f && f.severity === "fatal") fired.add(f.rule);
      }
      return fired;
    };
    const standard = withInvoice({ lines: [cleanLine({ vatCategory: "S", vatRate: 19 })] });
    const exempt = withInvoice({
      lines: [cleanLine({ vatCategory: "E", vatRate: 0 })],
      vatExemptionReasons: { E: "Exempt under Article 135" },
    });
    const cases: [string, InvoiceInput, (t: InvoiceTotals) => InvoiceTotals, string][] = [
      ["a second group for a unique category", exempt, (t) => ({ ...t, subtotals: [...t.subtotals, { ...t.subtotals[0]! }] }), "BR-E-01"],
      ["a group no line uses", standard, (t) => ({ ...t, subtotals: [...t.subtotals, { category: "Z", rate: 0, taxableAmount: 0, taxAmount: 0 }] }), "BR-Z-01"],
      ["a taxable amount the lines do not add up to", standard, (t) => ({ ...t, subtotals: t.subtotals.map((g) => ({ ...g, taxableAmount: g.taxableAmount + 5 })) }), "BR-S-08"],
      ["a VAT amount that is not taxable times rate", standard, (t) => ({ ...t, subtotals: t.subtotals.map((g) => ({ ...g, taxAmount: g.taxAmount + 5 })) }), "BR-CO-17"],
      ["a group with no category", standard, (t) => ({ ...t, subtotals: t.subtotals.map((g) => ({ ...g, category: undefined }) as never) }), "BR-47"],
    ];
    for (const [what, inv, corrupt, rule] of cases) {
      expect(fatalRules(inv, corrupt), `${what}: ${rule} did not fire as fatal`).toContain(rule);
    }
  });

  it("fires every rule a caller can reach, and none that they cannot", () => {
    const unaccounted = ALL_RULE_IDS.filter(
      (id) =>
        !firedIds.includes(id) &&
        !(id in ARITHMETIC_INVARIANTS) &&
        !NOT_IMPLEMENTED.includes(id),
    );
    expect(
      unaccounted,
      "each of these rule ids exists in src/ but no fixture fires it. Add a " +
        "fixture to BATTERY, or — only if no caller input can reach it — add " +
        "it to ARITHMETIC_INVARIANTS with the reason.",
    ).toEqual([]);

    // The other direction, and the one that produced the eight wrong pages: an
    // id called an invariant that a caller can in fact trip. Documenting a
    // reachable rule as unreachable is the more dangerous error, because it
    // tells a reader their own input cannot have caused a finding their own
    // input just caused.
    const reachableAfterAll = Object.keys(ARITHMETIC_INVARIANTS).filter((id) =>
      firedIds.includes(id),
    );
    expect(
      reachableAfterAll,
      "these are listed as invariants of the library's own arithmetic, but " +
        "the battery just fired them from caller input. Remove them from " +
        "ARITHMETIC_INVARIANTS.",
    ).toEqual([]);
  });

  it("keeps the invariant list from rotting", () => {
    // An entry naming a rule this build no longer has is a claim about
    // nothing. Every id in the list must still exist in the source.
    const gone = Object.keys(ARITHMETIC_INVARIANTS).filter(
      (id) => !ALL_RULE_IDS.includes(id),
    );
    expect(gone, "no such rule id in src/ any more").toEqual([]);
    for (const [id, reason] of Object.entries(ARITHMETIC_INVARIANTS)) {
      expect(reason.length, id).toBeGreaterThan(30);
    }
    const stillUnfired = NOT_IMPLEMENTED.filter((id) => firedIds.includes(id));
    expect(stillUnfired, "NOT_IMPLEMENTED names a rule that fires").toEqual([]);
  });

  it("passes a clean invoice with no findings at all", () => {
    const result = validateInput(clean);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe("every emitted TeachingError", () => {
  it("carries a rule id, a business term, a severity, a message, a fix and a docsUrl", () => {
    for (const { fixture, error } of harvested) {
      const where = `${fixture} / ${error.rule}`;
      expect(typeof error.rule, where).toBe("string");
      expect(error.rule.trim(), where).not.toBe("");
      expect(error.field, where).toBeDefined();
      for (const term of Array.isArray(error.field) ? error.field : [error.field]) {
        expect(term, where).toMatch(/^B[TG]-\d+$/);
      }
      expect(["fatal", "warning", "information"], where).toContain(error.severity);
      expect(typeof error.message, where).toBe("string");
      expect(typeof error.fix, where).toBe("string");
      expect(typeof error.docsUrl, where).toBe("string");
    }
  });

  it("says enough to teach: a real message and a real fix", () => {
    for (const { fixture, error } of harvested) {
      const where = `${fixture} / ${error.rule}`;
      // A message that only restates the rule id is not an explanation.
      expect(error.message.length, where).toBeGreaterThan(80);
      expect(error.fix.length, where).toBeGreaterThan(20);
      expect(error.message, where).not.toBe(error.fix);
      // Sentence case and terminal punctuation: these are read in a console.
      expect(error.message.trim(), where).toMatch(/[.!?)"']$/);
      expect(error.fix.trim(), where).toMatch(/[.!?)"']$/);
    }
  });

  it("points at a docs URL built from the same pattern", () => {
    for (const { fixture, error } of harvested) {
      const where = `${fixture} / ${error.rule}`;
      if (error.rule.startsWith("ATW-")) {
        // Library limitations are ours, not the regulator's, and are documented
        // in the README rather than on a rule page.
        expect(error.docsUrl, where).toBe(
          ("https://github.com/attestwire/en16931#" + (error.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" ? "date-errors-in-forms" :
            ["ATW-LARGE-ROUNDING", "ATW-NEGATIVE-PREPAYMENT", "ATW-DUPLICATE-CHARGE", "ATW-EARLY-DUE-DATE", "ATW-DE-VAT-RATE", "ATW-VAT-SIGN", "ATW-OVERPAYMENT", "ATW-CURRENCY-MISMATCH", "ATW-DUPLICATE-DISCOUNT"].includes(error.rule) ? "financial-checks" :
            ["ATW-CONVERTED-VAT-SIGN", "ATW-DUPLICATE-VAT-CURRENCY", "ATW-SEPA-SETTLEMENT-CURRENCY"].includes(error.rule) ? "erpnext" : "not-implemented-yet")),
        );
        continue;
      }
      expect(error.docsUrl, where).toBe(`https://attestwire.com/rules/${error.rule}`);
    }
  });

  it("supplies an example in the syntax the finding is about, when it supplies one", () => {
    // Almost every example is a fragment of the JSON input model, because
    // almost every finding is about something the caller wrote there. The
    // exception arrived with `declaredTotals.defects` in 0.6.0: a finding about
    // a total the *document* states unreadably is aimed at someone holding an
    // XML file, and handing them `"payableAmount": 1891.79` would be advice for
    // a model they are not using. An XML element fragment is allowed for that
    // case and only for that case — an example still has to be something the
    // reader can paste somewhere.
    for (const { fixture, error } of harvested) {
      if (error.example === undefined) continue;
      const where = `${fixture} / ${error.rule}`;
      expect(typeof error.example, where).toBe("string");
      expect(error.example.length, where).toBeGreaterThan(4);
      const json = error.example.includes('"');
      const xml = /^<[A-Za-z][\w:.-]*>[\s\S]*<\/[A-Za-z][\w:.-]*>$/.test(
        error.example.trim(),
      );
      expect(json || xml, `${where}: ${error.example}`).toBe(true);
    }
  });

  it("supplies an absolute XPath, when it supplies one", () => {
    // Two roots since 0.5.0: `/ubl:CreditNote` is a different document from
    // `/ubl:Invoice`, and an XPath naming the wrong one resolves to nothing in
    // the file the reader has open. A finding that can only arise on a credit
    // note must say so.
    //
    // Three roots since 0.7.0. `PEPPOL-EN16931-R002` is a constraint the
    // official artefacts state only in `PEPPOL-EN16931-CII.sch`, on an element
    // (`ram:SubjectCode`) that has no counterpart in UBL at all — the UBL
    // binding folds BT-21 into the note text. Pointing its XPath at
    // `/ubl:Invoice` would name a path that cannot exist in either document the
    // reader might have open. The list is closed on purpose: a *new* CII XPath
    // has to be argued for here rather than added by a regex that shrugs.
    const CII_ROOTED = new Set(["PEPPOL-EN16931-R002"]);
    for (const { fixture, error } of harvested) {
      if (error.xpath === undefined) continue;
      const where = `${fixture} / ${error.rule}`;
      expect(error.xpath, where).toMatch(
        CII_ROOTED.has(error.rule)
          ? /^\/rsm:CrossIndustryInvoice/
          : /^\/ubl:(Invoice|CreditNote)/,
      );
      expect(error.xpath, where).not.toMatch(/\s/);
    }
  });

  it("keeps one docs page per rule id", () => {
    // Two rules must not share an id, and one rule must not point at two
    // different pages depending on which fixture tripped it — a docs page is
    // generated per id, and it can only describe one rule.
    //
    // Severity is deliberately *not* asserted stable: the Peppol endpoint rules
    // are fatal under peppol-bis-3 and advisory under XRechnung, where the
    // requirement comes from cardinality rather than from a BR-DE rule.
    const byId = new Map<string, TeachingError>();
    for (const { error } of harvested) {
      const first = byId.get(error.rule);
      if (!first) {
        byId.set(error.rule, error);
        continue;
      }
      expect(first.docsUrl, error.rule).toBe(error.docsUrl);
    }
  });
});

describe("rule coverage", () => {
  it("fires every rule family added in 0.2.0", () => {
    const expected = [
      // core
      "BR-04", "BR-24", "BR-49", "BR-57", "BR-CO-04", "BR-47",
      // code lists
      "BR-CL-01", "BR-CL-03", "BR-CL-04", "BR-CL-14", "BR-CL-16",
      "BR-CL-17", "BR-CL-18", "BR-CL-23", "BR-CL-25",
      // decimals
      "BR-DEC-09", "BR-DEC-12", "BR-DEC-13", "BR-DEC-14", "BR-DEC-18",
      "ATW-DECLARED-TOTAL-NOT-FINITE",
      // VAT breakdown
      "BR-S-10", "BR-Z-10", "BR-AE-10", "BR-IC-10", "BR-G-10", "BR-O-10",
      "BR-O-11", "BR-O-12",
      // XRechnung CIUS
      "BR-DE-14", "BR-DE-18", "BR-DE-19", "BR-DE-23-a", "BR-DE-24-a",
      "BR-DE-25-a", "BR-DE-26",
    ];
    for (const rule of expected) expect(firedIds, rule).toContain(rule);
  });

  it("fires every family the wave-B model unlocked", () => {
    const expected = [
      // document allowances and charges (BG-20 / BG-21)
      "BR-31", "BR-32", "BR-33", "BR-36", "BR-37", "BR-38",
      "BR-CO-11", "BR-CO-12", "BR-CO-21", "BR-CO-22",
      "BR-DEC-01", "BR-DEC-02", "BR-DEC-05", "BR-DEC-06",
      "BR-DEC-10", "BR-DEC-11",
      // line allowances and charges (BG-27 / BG-28)
      "BR-41", "BR-42", "BR-43", "BR-44", "BR-CO-23", "BR-CO-24",
      "BR-DEC-24", "BR-DEC-25", "BR-DEC-27", "BR-DEC-28",
      // the per-category allowance/charge branches
      "BR-S-03", "BR-S-04", "BR-S-06", "BR-S-07",
      "BR-Z-03", "BR-Z-04", "BR-Z-06", "BR-Z-07",
      "BR-E-03", "BR-E-04", "BR-E-06", "BR-E-07",
      "BR-AE-03", "BR-AE-04", "BR-AE-06", "BR-AE-07",
      "BR-IC-03", "BR-IC-04", "BR-IC-06", "BR-IC-07",
      "BR-G-03", "BR-G-04", "BR-G-06", "BR-G-07",
      "BR-O-03", "BR-O-04", "BR-O-06", "BR-O-07", "BR-O-13", "BR-O-14",
      // parties and references
      "BR-17", "BR-18", "BR-19", "BR-20", "BR-51", "BR-52", "BR-53",
      "BR-54", "BR-55", "BR-56", "BR-64", "BR-65",
      // periods and tax point
      "BR-29", "BR-30", "BR-CO-03", "BR-CO-19", "BR-CO-20",
      // amounts unlocked by BT-111 / BT-113 / BT-114
      "BR-DEC-15", "BR-DEC-16", "BR-DEC-17",
      // code lists the new fields unlocked
      "BR-CL-05", "BR-CL-06", "BR-CL-07", "BR-CL-08", "BR-CL-10",
      "BR-CL-11", "BR-CL-13", "BR-CL-15", "BR-CL-19", "BR-CL-20",
      "BR-CL-21", "BR-CL-22", "BR-CL-24", "BR-CL-26",
      // XRechnung CIUS
      "BR-DE-20", "BR-DE-22", "BR-DE-23-b", "BR-DE-24-b", "BR-DE-25-b",
      "BR-DE-30", "BR-DE-31", "BR-DE-TMP-32",
      // core rules the new price and payment fields unlocked
      "BR-28", "BR-50",
    ];
    for (const rule of expected) expect(firedIds, rule).toContain(rule);
  });

  it("reports BR-DE-17 as a warning, not an error — the 0.1.x over-rejection", () => {
    const result = validateInput(withInvoice({ invoiceTypeCode: "999" }));
    expect(result.errors.map((e) => e.rule)).not.toContain("BR-DE-17");
    expect(result.warnings.map((e) => e.rule)).toContain("BR-DE-17");
  });

  it("keeps advisory findings out of errors and warnings alike", () => {
    // `information` is KoSIT's third flag. A caller that fails a build on a
    // non-empty `warnings` array must not be stopped by a finding the official
    // validator raises and then accepts.
    const result = validateInput(withInvoice({ deliveryDate: undefined }));
    expect(result.information.length).toBeGreaterThan(0);
    for (const finding of result.information) {
      expect(finding.severity).toBe("information");
      expect(result.errors).not.toContain(finding);
      expect(result.warnings).not.toContain(finding);
    }
    expect(result.valid).toBe(true);
  });

  it("still fires every rule the 0.1.x set covered", () => {
    const expected = [
      "BR-02", "BR-03", "BR-05", "BR-06", "BR-07", "BR-08", "BR-09", "BR-10",
      "BR-11", "BR-16", "BR-21", "BR-22", "BR-23", "BR-25", "BR-26", "BR-27",
      "BR-61", "BR-62", "BR-63",
      "BR-CO-09", "BR-CO-10", "BR-CO-13", "BR-CO-14", "BR-CO-15", "BR-CO-16",
      "BR-CO-26",
      "BR-S-02", "BR-S-05", "BR-Z-02", "BR-Z-05", "BR-E-02", "BR-E-05",
      "BR-E-10", "BR-AE-02", "BR-AE-05", "BR-IC-02", "BR-IC-05", "BR-IC-11",
      "BR-IC-12", "BR-G-02", "BR-G-05", "BR-O-02", "BR-O-05",
      "BR-DE-1", "BR-DE-2", "BR-DE-3", "BR-DE-4", "BR-DE-5", "BR-DE-6",
      "BR-DE-7", "BR-DE-8", "BR-DE-9", "BR-DE-10", "BR-DE-11", "BR-DE-15",
      "BR-DE-16", "BR-DE-17", "BR-DE-27", "BR-DE-28",
      "PEPPOL-EN16931-R010", "PEPPOL-EN16931-R020",
      // ATW-CREDIT-NOTE-UNSUPPORTED stood here until 2026-08-13. It was a
      // library limitation, not a regulation rule, and 0.5.0 removed the
      // limitation: a credit note generates, parses and validates. A rule id
      // that no longer exists cannot be fired, and leaving it in this list
      // would assert that the gap is still open.
    ];
    for (const rule of expected) expect(firedIds, rule).toContain(rule);
  });

  it("fires every rule wave C added", () => {
    const expected = [
      // the Peppol tail
      "PEPPOL-EN16931-R003", "PEPPOL-EN16931-R005", "PEPPOL-EN16931-R040",
      "PEPPOL-EN16931-R041", "PEPPOL-EN16931-R042", "PEPPOL-EN16931-R046",
      "PEPPOL-EN16931-R055", "PEPPOL-EN16931-R061", "PEPPOL-EN16931-R110",
      "PEPPOL-EN16931-R111", "PEPPOL-EN16931-R121",
      "PEPPOL-EN16931-CL007", "PEPPOL-EN16931-CL008",
      "PEPPOL-EN16931-P0100", "PEPPOL-EN16931-P0112",
      "PEPPOL-EN16931-P0104",
      // Added 2026-08-14 by the Peppol conformance run: P0101 was unimplemented
      // and P0100 was answering for it, R002 was assumed unreachable.
      "PEPPOL-EN16931-P0101", "PEPPOL-EN16931-R002",
      "PEPPOL-COMMON-R040", "PEPPOL-COMMON-R041", "PEPPOL-COMMON-R042",
      "PEPPOL-COMMON-R043", "PEPPOL-COMMON-R044", "PEPPOL-COMMON-R045",
      "PEPPOL-COMMON-R046", "PEPPOL-COMMON-R047",
      "PEPPOL-COMMON-R049", "PEPPOL-COMMON-R050", "PEPPOL-COMMON-R052",
      "PEPPOL-COMMON-R053",
      // PEPPOL-COMMON-R048 stood here until 2026-09-25. Peppol commented it out
      // of the schematron in BIS 3.0.14 and this build stopped emitting it, so
      // listing it would assert a rule the reference validator no longer runs.
      // The battery keeps its 9906 endpoint, which now reaches CL008 only.
      // the regional Spanish categories
      "BR-AF-02", "BR-AF-03", "BR-AF-05", "BR-AF-06", "BR-AF-10",
      "BR-AG-02", "BR-AG-04", "BR-AG-05", "BR-AG-07", "BR-AG-10",
      // Italian split payment
      "BR-B-01", "BR-B-02",
    ];
    for (const rule of expected) expect(firedIds, rule).toContain(rule);
  });

  it("fires no Peppol rule on any profile but peppol-bis-3, with one documented exception", () => {
    // The battery is mostly xrechnung-ubl, so anything PEPPOL- in it must have
    // come from a case that opted into the profile — with one exception that
    // predates wave C and is deliberate. `PEPPOL-EN16931-R010` and `R020`
    // (the seller and buyer electronic addresses) are reported on XRechnung
    // too, because XRechnung requires both by cardinality rather than through
    // a BR-DE rule of its own, and borrowing the Peppol id was judged better
    // than inventing one. There they are *warnings*; only on Peppol are they
    // fatal. That distinction is the thing this test pins down: a borrowed id
    // must never carry borrowed severity.
    const BORROWED = new Set(["PEPPOL-EN16931-R010", "PEPPOL-EN16931-R020"]);
    // A second, different exception, added 2026-08-12. KoSIT's XRechnung 3.0.2
    // schematron *embeds* a handful of PEPPOL-EN16931-* assertions, so these
    // are not borrowed ids — they are rules the German validator actually runs
    // on an XRechnung document, at fatal severity. Verified, not assumed: an
    // XRechnung invoice with a line total contradicting its own arithmetic came
    // back from KoSIT carrying `PEPPOL-EN16931-R120` in both syntaxes.
    //
    // The set is deliberately narrow. Most of this build's Peppol rules are
    // still gated on `profile: "peppol-bis-3"` even where KoSIT runs them for
    // XRechnung — that gap is recorded in the README and in
    // scripts/kosit-check.md, and it is a gap, not a decision.
    const EMBEDDED_IN_XRECHNUNG = new Set(["PEPPOL-EN16931-R120"]);
    const profileOf = new Map(BATTERY.map(([name, inv]) => [name, inv.profile]));
    for (const { fixture, error } of harvested) {
      if (!error.rule.startsWith("PEPPOL-")) continue;
      if (profileOf.get(fixture) === "peppol-bis-3") continue;
      if (EMBEDDED_IN_XRECHNUNG.has(error.rule)) {
        expect(error.severity, `${error.rule} in ${fixture}`).toBe("fatal");
        continue;
      }
      expect(BORROWED.has(error.rule), `${error.rule} in ${fixture}`).toBe(true);
      expect(error.severity, `${error.rule} in ${fixture}`).toBe("warning");
    }
  });

  it("exposes the rule functions as an array, which the docs harvester needs", () => {
    expect(Array.isArray(inputRules)).toBe(true);
    expect(inputRules.length).toBeGreaterThan(60);
    for (const fn of inputRules) expect(typeof fn).toBe("function");
  });
});

// A deliberate escape hatch for tooling: `ATW_DUMP_RULE_IDS=1 npx vitest run
// src/rules-invariants.test.ts` prints every rule id the battery reaches, plus
// the totals. This is where the counts in the README and the CHANGELOG come
// from — read them off a run, do not retype them from memory.
if (process.env.ATW_DUMP_RULE_IDS) {
  /* eslint-disable no-console */
  console.log(`ATW_FIRED_IDS=${firedIds.join(",")}`);
  console.log(`ATW_REACHABLE_COUNT=${firedIds.length}`);
  console.log(`ATW_INVARIANT_COUNT=${Object.keys(ARITHMETIC_INVARIANTS).length}`);
  console.log(`ATW_TOTAL_RULE_IDS=${ALL_RULE_IDS.length}`);
  /* eslint-enable no-console */
}

it("detects Peppol from the specification even when the process is wrong", () => {
  for (const source of [ubl,cii]) {
    const xml=source.replace("urn:xeinkauf.de:kosit:xrechnung_3.0","urn:fdc:peppol.eu:2017:poacc:billing:3.0");
    const process="urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";
    for (const value of ["unknown","",process,"urn:peppol:bis:billing_with_response","urn:peppol:france:billing:regulated","urn:peppol:france:billing:non-regulated"]) {
      const r=validate(xml.replace(process,value));
      expect(r.profile).toBe("peppol-bis-3");
      expect(validate(xml,{profile:"peppol-bis-3"}).warnings.some(w=>w.rule==="AW-PROFILE-SYNTAX")).toBe(false);
      expect(r.errors.some(e=>e.rule==="PEPPOL-EN16931-R007")).toBe(!value || value==="unknown" || (source===cii && value.includes("france")));
    }
    expect(ids(xml.replace(/<ram:URIUniversalCommunication>[\s\S]*?<\/ram:URIUniversalCommunication>|<cbc:EndpointID.*?<\/cbc:EndpointID>/g,"")))
      .toEqual(expect.arrayContaining(["PEPPOL-EN16931-R010","PEPPOL-EN16931-R020"]));
  }
});
