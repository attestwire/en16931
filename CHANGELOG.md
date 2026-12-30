# Changelog

All notable changes to `@attestwire/en16931`.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.28.0] — 2026-12-30

- **Check for unexpected charges before paying.** Review possible duplicate charges and discounts, reversed VAT, unusual rounding, early due dates, prepayments, currencies and German VAT rates. These warnings leave the compliance verdict unchanged.
- Compare a type 380 invoice with approved order quantities, net prices, previous prices or trusted IBANs using `compareFinancialRecords` or `en16931 --check-records invoice.xml records.json`. Keep both files on your computer. A match cannot authorize payment.
- Preserve cents in large XML amounts and check decimal arithmetic more precisely. Recheck your examples before upgrading. Rounding and precision fixes can change verdicts.

## [1.27.0] — 2026-12-30

- **Check the invoice total against the order before sending.** Use `compareSourceFacts` with `orderTotal` for the gross price and `amountDue` for the balance after deposits and rounding. Both checks stay on your device.
- Check Dutch Peppol addresses, original invoice references, buyer registration and payment details. Catch missing allowance, charge and line totals. These checks can change results. Recheck your existing examples before upgrading.
- Read an invoice sooner. The checker now loads translated messages when you need them.

## [1.26.1] — 2026-12-27

- Try the German and French examples in the README to find a missing buyer reference or check the XML inside a Factur-X PDF. Validation rules are unchanged.

## [1.26.0] — 2026-12-27

- Get a message and a next step for all 454 catalog rules in all 24 official EU languages. Use the English details to check exact values. Also read guidance for 12 file and profile issues.
- Clarify payment and buyer references. A warning cannot tell you whether a buyer will accept the invoice.

## [1.25.0] — 2026-12-27

- Read explanations and next steps for 54 rules in all 24 official EU languages. Pass `locale` to `validate` for files or `validateInput` for invoice data. Untranslated findings stay in English.
- The CLI uses your system language for text. Use `--lang en` to override it. JSON keeps English by default so automated checks keep working.

## [1.24.0] — 2026-12-26

- **Explain common invoice errors in six more languages.** Pass a finding and a language code to `localizeFinding` to show the issue and the next step. Rule IDs and verdicts stay the same. Original English details remain available.
- Deployment owners can opt in separately to sharing package versions on advisory requests and managed checks. Both options are off by default.

## [1.23.3] — 2026-12-23

- **Security update for file imports.** A specially crafted XML file can stall invoice checks in versions 0.10.0 through 1.23.2. Upgrade to 1.23.3, rebuild and restart any service that checks files or byte arrays. The file reader now scans leading XML comments in linear time. Invoice rules are unchanged. Thanks to F1Security Team HLML (@HLMLSAMDO) for reporting this privately.

## [1.23.2] — 2026-12-19

- **Check your first invoice before sending it.** The README and command help show how to check a file locally, read the result and decide what to fix. The validation rules are unchanged.

## [1.23.1] — 2026-12-19

- **Check the buyer before you resend a UBL invoice.** Try the three examples in the README to spot a missing or incorrect address even if the format looks right. The command now explains how to handle a missing, mismatched or matching address. The validation rules are unchanged.

## [1.23.0] — 2026-12-18

- **Recheck your exports before upgrading production.** Earlier versions could miss missing seller phone numbers on German Peppol invoices. This release also checks VAT group precision, XML structure and identifiers more closely. Some verdicts change. Compare representative exports against your installed version and review any new failures with the issuer.
- Use `--review` for grouped findings and conditional amount previews. Use `--facts` to check a single XML draft against selected verified records. A match cannot confirm payment or buyer acceptance.
- Review warning changes separately from blocking errors in matched correction sessions. [See the benchmark and its limits](https://attestwire.com/accuracy).

## [1.22.0] — 2026-12-18

- Recheck your XML before sending. A missing contact email (DE-R-007), buyer postcode (DE-R-009) or delivery city (DE-R-010) can block a German Peppol invoice. We also check for repeated payment references (UBL-SR-26) and lowercase currency codes on amounts (BR-CL-03). [Compare results and rerun the benchmark](https://attestwire.com/accuracy).

## [1.21.0] — 2026-12-18

- Recheck recent Peppol XML before sending. Earlier versions could miss an incorrect VAT scheme or a missing delivery postcode on a UBL invoice between German businesses. Check the tax in the source invoice before changing its code. [Compare results and rerun the benchmark](https://attestwire.com/accuracy).

## [1.20.0] — 2026-12-18

- Recheck recent Peppol and XRechnung exports before sending. Older checks could miss inconsistent currencies and incomplete attachment details. A file that passed may now fail. For a discount or charge that does not add up, the location now points to the affected XML group.

## [1.19.0] — 2026-12-18

- Recheck XRechnung 3.0 and Peppol BIS Billing 3 UBL files before resending. Earlier versions could miss duplicated or empty fields, missing attributes and inconsistent charges. An invoice that used to pass may now fail. Check a sample of your exports before upgrading production. For a reference verdict, use KoSIT.

## [1.18.0] — 2026-12-18

- Check an XML export and see which errors return on the next attempt. Use createValidationSession() locally. Existing validate() calls stay unchanged.
- Compare managed checks in a hosted session. Sharing grouped results is a separate owner choice.

## [1.17.0] — 2026-12-18

- Compare two exports with `compareInvoices()`. Use `createInvoiceTracker()` for a local report on recurring errors.
- Connect verified events to distinguish buyer replies from payment status. Local checks send nothing. Read the sharing conditions before enabling optional group reports.

## [1.16.0] — 2026-12-18

- Recheck Peppol CII files for missing electronic addresses and both CII and UBL files for unsupported billing processes. Earlier versions could miss PEPPOL-EN16931-R001, PEPPOL-EN16931-R007, PEPPOL-EN16931-R010 and PEPPOL-EN16931-R020.
- Use `invoiceHelp()` to get links for a free check, human review and optional feedback. Creating the links sends nothing.

## [1.15.0] — 2026-12-18

- Check your current plan and remaining allowance with `getUsage()` from `@attestwire/en16931/hosted`. It sends no invoice and uses no document allowance.
- Read `AttestwireError.nextStep` when the API suggests a correction. The library never follows it automatically. Existing offline checks stay offline.

## [1.14.0] — 2026-12-17

**Check Shopify orders against individual Xero sales invoices before repeating a sync.**

- Choose whole-document or tax-inclusive line amounts and optionally supply a separate credit-note CSV. Summary postings, unclear repeated lines and exports at the 500-document boundary need review.
- Existing CSV callers can inspect `ambiguous` and `liveLinked`. Repeated document numbers in generic registers can be line items. These ambiguous comparisons no longer qualify for a paid report. Check the original file before acting on a warning.

## [1.13.0] — 2026-12-17

**Compare a Shopify order list with issued invoices and credit notes.**

- Call `reconcileShopifyOrders` with the order records your app already fetched and one invoice register CSV. See which order numbers need review before you repeat an import.
- Use `shopifyOrdersCsv` to prepare the order side of a local comparison. Keep the full order list for the period. Refunds reflect the time you fetched the orders.
- Existing validation, CSV comparison and regression APIs are unchanged. No network access or Shopify credentials are required by these functions.

## [1.12.0] — 2026-12-17

**Find missing invoices, compare Shopify orders and test invoice exports before release.**

- Use `compareShopifyOrder` to spot differences between one invoice and a Shopify order. Review the fields the library could not compare before you send the invoice.
- Use `reconcileShopifyCsv` to find orders that may need an invoice or credit note. Export the findings with `recoveryCsv`. Run the check again and use `compareRecoveryReports` to see what changed.
- Use `runInvoiceRegression` to catch new findings or missing test cases after an update. All three checks run locally.

## [1.11.0] — 2026-12-16

**Check Stripe invoice details before export.**

Review a draft locally or read recent invoices from Stripe with a restricted key. The hosted client also accepts Stripe, Shopware and embedded integration labels.

## [1.10.0] — 2026-12-16

### Added

- Check supported Odoo, InvoiceShelf and Dolibarr sales locally before exporting XRechnung XML. Each adapter includes a fictional example.
- Hosted generation and JSON validation can identify the accounting adapter used for a mapped invoice. Local checks stay offline.

## [1.9.0] — 2026-12-16

### Added

- Map supported ERPNext v15 sales and linked returns locally with `@attestwire/en16931/erpnext`. Try the offline example before sending invoice data.
- Check for duplicate VAT totals before generating XML. Review the payment currency when a non-euro invoice specifies SEPA. This advisory leaves your payment instructions unchanged.

## [1.8.0] — 2026-12-16

### Added

- Show concise date corrections with `dateFieldErrors(result)`. Existing detailed findings remain available.
- Generate XML and receive validation warnings in one call with `generateXmlWithDetails`. ERPNext field checks are optional.
- Use `--local` for an offline first check or `--use-key` to use your own allowance. The default still uses fictional data and the shared demo key.

### Fixed

- The first-check example explains when to retry after a limit and keeps credentials out of error output.
- An incompatible PDF profile now explains how to correct the request before upload.

## [1.7.2] — 2026-12-16

### Changed

- Run your first managed check with sample data using the command in the README.
- Each n8n template includes its name in requests so Attestwire can measure usage by workflow.

## [1.7.1] — 2026-12-16

### Fixed

- Preserve fractional unit prices beyond eight decimal places in UBL and CII so large quantities agree with the invoice line total.
- Start each n8n workflow from a direct free key link. Copy the complete authorization value in one step. Existing API keys continue to work.

## [1.7.0] — 2026-12-16

- Add recoverVat to the hosted entry point for background VIES checks and dated evidence. Existing local and hosted calls are unchanged.

## [1.6.0] — 2026-12-15

Added the offline starter kit in examples/native/starter, six n8n workflow templates, Stripe and pdf-lib examples, agent instructions and a reproducible validator comparison. No change to local validation or telemetry.

## [1.5.0] — 2026-12-15

Added readiness, regression, impact and migrate commands, optional verification receipts and explicit bonus credit use. Local validation remains offline.

## [1.4.0] — 2026-12-15

Check account options from Node with productionOptions(). Use evaluation
units explicitly on supported hosted methods after verifying eligibility.
Local checks stay offline. Existing plans and prepaid balances are unchanged.

## [1.3.1] — 2026-12-15

Compare local and managed verdicts with the new optional one-file example.
Try an invoice locally in the browser or run a managed check from signup.
Existing validation APIs and offline defaults are unchanged.

## [1.3.0] — 2026-12-15

Use the optional pdf-lib and E-Invoice-EU adapters with your existing application.
See examples/native for runnable examples. Check French invoice data offline
with 24 BR-FR rule IDs or use the optional local French XML verifier with
the pinned FNFE v1.4.0.04 files. The reference verifier needs a separate
JDK and Saxon setup. It checks embedded XML in hybrid invoices.
Neither a preflight nor a reference pass certifies regulatory compliance.

## [1.2.0] — 2026-12-15

Compare strict validation with a KoSIT acceptance estimate for XRechnung
3.0 XML. Pass `{ mode: "strict" }` or `{ mode: "kosit" }` to `validate` for
both verdicts and a plain-language explanation. Omitting mode preserves
the existing strict response. No change to generation or offline privacy.

## [1.1.0] — 2026-12-15

Accuracy advisory AW-2026-003. Revalidate documents containing duplicate buyer
references, issue dates, document types or XRechnung CII line tax groups, and
CII documents missing BT-3. These malformed files could previously pass.
Adds opt-in Node helpers for comparing validation, preserving and verifying
existing PDFs, sequential batches and French domestic B2B preflight.
Existing local imports remain offline.

## [1.0.2] — 2026-12-15

Hosted validation and generatePdfWithDetails expose an optional quotaNotice
with a message and upgrade URL at 80% and 100% of the free allowance.
No changes to offline validation, logging, retries or billing.

## [1.0.1] — 2026-12-15

Documentation only. The quickstart shows how to upgrade from 0.x and try
[managed validation](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=managed_validation#managed-validation) with 100 free documents per month.
No engine, SDK, CLI or verdict changes from 1.0.0.

## [1.0.0] — 2026-12-15

**Stable local API, optional managed validation and accuracy alerts.**

### Added

- The main exports, invoice rules and default CLI behavior match 0.15.1.
  No invoice migrations are required from 0.15.1. Earlier users should review
  the 0.14.1 rounding and 0.15.0 XML and VAT changes below.
- Server applications can import async validateInput and validate from
  @attestwire/en16931/hosted. Each successful validation uses one document.
- The optional --check-updates command retrieves public accuracy notices.
  The offline --compare command compares a trusted installed package against
  this release using your own fixtures.

## [0.15.1] — 2026-12-15

**Use Attestwire to preserve invoice layouts and run independent checks.**

### Documentation

- The README shows PDF generation, layout preservation and verification with the hosted API. It explains plan limits, opt-in processing and when to use the offline tools. No library code changed.

## [0.15.0] — 2026-12-15

**Italian split payment, more precise XML checks and an optional hosted PDF client.**

### Added

- Import `generatePdf` from `@attestwire/en16931/hosted` on a server to send an invoice to the hosted API. The main entry point remains offline. Demo and free previews carry a watermark.
- Optional `@attestwire/en16931/proof` runs independent checks locally and attaches CII to a matching trusted PDF/A-3b. Requires external tools.
- Category B in EN 16931 UBL and CII, with BR-B-01 and BR-B-02. This replaces ATW-VAT-CATEGORY-UNSUPPORTED. Domestic filing and payment settlement remain outside the library.
- Check selected D16B sequences, UBL structure, profile-specific XRechnung Extension and CVD rules before XML details are lost. See the README for rule IDs.

### Changed

- XML that passed earlier versions may now fail. Schema-related diagnostics use the ATW-XSD- prefix for the structural checks implemented here. This is partial schema coverage. XRechnung R120 uses warning severity. Review any allowlists of diagnostic IDs before upgrading.

## [0.14.1] — 2026-10-04

**A stated VAT amount (`BT-117`) at the edge of its whole-unit tolerance is
judged as the official schematrons judge it. `BR-S-09`, `BR-AF-09` and
`BR-AG-09` round a half cent up on a UBL document, an amount exactly 1.00 off
is outside the tolerance in both syntaxes, and on a CII document `BR-CO-17`
includes its bound and is never applied to a group of category L, M or O.**

**Upgrading:** only a stated VAT breakdown group, a document's or a JSON
input's `declaredTotals.subtotals`, is judged differently, and only in three
cases. A group whose VAT amount is exactly 1.00 from its taxable amount times
its rate can now fail where it passed, in either syntax. On a UBL document or
a JSON input, a group whose product ends in exactly half a cent is held to the
amount rounded up. On a CII document, a group exactly 1.00 off passes
`BR-CO-17` where it failed, and a group in category L, M or O no longer draws
`BR-CO-17` at all, so a document can now be valid where it was not. Rule ids
are unchanged.

### Fixed

- **The stated VAT breakdown's `-09` check rounded like the CII schematron in
  both syntaxes.** It computed `Math.round(|BT-116| × BT-119) / 100` in binary
  floating point, which is the CII binding's own expression:
  `CEN-EN16931-CII.sch` leaves `ram:RateApplicablePercent` uncast, so XPath
  multiplies in `xs:double`. `CEN-EN16931-UBL.sch` casts both operands to
  `xs:decimal`, where a half cent is exactly half and rounds up, which is what
  `BR-CO-17` already did here. 1,034.10 at 25% is 258.525: 258.53 in UBL,
  258.52 in CII. A UBL document stating 259.52 drew `BR-S-09` although KoSIT
  accepts it, and one stating 257.53 drew `BR-CO-17` without the `BR-S-09`
  KoSIT reports beside it. CII keeps the double; JSON input, which has no
  syntax, takes the decimal value, the one the library computes. Checked
  against KoSIT 1.6.3 with the XRechnung 3.0.2 configuration on 2026-10-03.
- **A VAT amount exactly 1.00 from the value it is checked against could pass
  the `-09` rules and `BR-CO-17`.** The tolerance was computed as
  `|BT-117| - 1 < expected` in binary floating point, where 32.01 - 1 is
  31.009999999999998, below 31.01. Both schematrons compute
  `abs(xs:decimal(BT-117)) - 1`, which is exact. With expected values from
  0.00 to 20,000.00 and stated amounts 0.99, 1.00 and 1.01 either side, 544 of
  12,000,006 pairs passed that should not have, all of them exactly 1.00 off. A
  VAT amount of 32.01 on 163.20 at 19%, which is 31.01, was valid here; KoSIT
  reports `BR-CO-17` and `BR-S-09` on the UBL document and `BR-S-09` on the
  CII one. The comparison is now made in whole hundredths. The `-08`
  tolerance keeps binary floating point, because that is what the CII
  binding computes: `BR-Z-08`, `BR-E-08`, `BR-AE-08`, `BR-IC-08` and
  `BR-G-08` subtract and compare in `xs:double`, and KoSIT accepts a CII
  taxable amount of 32.01 on a line of 31.01.
- **`BR-CO-17` on a CII document was judged by the UBL binding.**
  `CEN-EN16931-CII.sch` writes its tolerance with `<=` and `>=`, where the UBL
  binding and every `-09` rule write `<` and `>`. And it never applies the
  rule to a group of category L, M or O: `BR-CO-17` sits in the rule for every
  header `ram:ApplicableTradeTax`, the rules for those three categories match
  the same element earlier in the same pattern, and Schematron gives an
  element to the first rule that matches it. On a CII document, 257.53 on
  1,034.10 at 25% drew `BR-CO-17`, though it is exactly 1.00 from `BR-CO-17`'s
  258.53 and 0.99 from `BR-S-09`'s 258.52, and KoSIT accepts it. So did an L
  group at 7% stating 106.01 on 1,500.00, and an M group at 4% stating 62.50,
  where KoSIT reports nothing at all: `BR-AF-09` and `BR-AG-09` are `true()` in
  CII. The finding's message now names the inclusive CII tolerance. Checked
  against KoSIT 1.6.3 with the XRechnung 3.0.2 configuration on 2026-10-03.

## [0.14.0] — 2026-09-26

**Say what happened instead of the VAT code: `vatScenario` fills in the VAT
category, the exemption code and its text, a missing payment means code is
inferred from the account, and `createCreditNote` builds a credit note from the
invoice it corrects. `validate()` now reports what a Factur-X or ZUGFeRD PDF
says about its invoice XML and in its XMP metadata (six `AW-PDF-*` findings,
none fatal), five new warnings catch a Leitweg-ID, IBAN, BIC, SIREN or SIRET
with the wrong form or check digits, and `recipientClass` sorts every finding
the way the German BMF letter of October 2025 does.**

**KoSIT, the German government's validator, accepts every document shape the
new inputs produce, as XRechnung UBL and CII: 18 of 18, with no message of any
level (`scripts/kosit-check.md`).**

**Upgrading:** an input with an IBAN and no payment means code now gets `58`
(SEPA credit transfer) or `30`, with an information note, where it used to
fail `BR-49`; a stated code, even an empty one, is never replaced, and a file
read by `validate()` is judged exactly as before. The identifier checks are
warnings, so `valid` does not move, but a gate on warnings can now stop an
input with a mistyped Leitweg-ID, IBAN, BIC, SIREN or SIRET. For files, `valid`
does not move either: every container finding is a
warning or information. But `validate()` on a PDF now returns warnings and
information it did not, so a gate on warnings (`--fail-on warning`,
`warningsAsFailures` in `toJunitXml`, a check that `warnings` is empty) can
fail on a PDF that used to pass. FeRD's own BASIC and EN 16931 sample files
(`fixtures/facturx`) are two: their XMP metadata carries none of the Factur-X
properties (one `AW-PDF-XMP` warning each, where Mustang's validator reports
four errors), and they attach the XML as Data (one `AW-PDF-RELATIONSHIP`
information each). The MINIMUM sample, and every PDF the hosted API writes,
draw none. `extractFacturX(...).warnings` is unchanged, word for word; the new
checks are in `findings` only.

### Added

- **The container's findings reach `validate()`, the command line, `--json`,
  SARIF and JUnit.** `extractFacturX` noticed a house name for the attachment,
  several XML attachments, the name tree and `/AF` pointing at different files,
  a missing or unexpected `/AFRelationship`, a media type that is not XML,
  ASCII under another encoding declaration and an attachment that is not CII,
  and said so in `warnings`, which `validate()` dropped: only the browser
  checker showed them. Each is now a finding with a message that says why it
  matters and a fix, under `AW-PDF-ATTACHMENT`, `AW-PDF-AF`,
  `AW-PDF-RELATIONSHIP` or `AW-PDF-MIME`. They come after the `AW-PROFILE-*`
  findings and before the rule findings, and also with a result whose XML
  could not be read, where one of them may be the reason (an attachment that
  is not CII). Like every `AW-` finding they carry no `location`, `xpath` or
  `docsUrl`: a PDF key has no line, so the message names it. New beside the
  old observations: the XML missing from `/AF` or from the EmbeddedFiles name
  tree, both of which Factur-X asks for, and no `/Subtype` at all. A second XML
  attachment beside one under a standard name is information; several with
  none, or two, under a standard name is a warning.
- **The XMP metadata is read.** The catalog's `/Metadata` stream, stored or
  `FlateDecode`d, is parsed as XMP with this package's own XML reader:
  properties as elements or as attributes, with or without the `x:xmpmeta`
  wrapper, matched by namespace URI in the three the formats defined (Factur-X,
  which ZUGFeRD uses from 2.1 on, ZUGFeRD 2.0 and ZUGFeRD 1.0). `AW-PDF-XMP`
  reports no metadata; metadata that cannot be read (never an exception); no
  PDF/A identification; a PDF/A part other than 3; a PDF/A-3 claim without a
  conformance level PDF/A-3 has; none, or only some, of the four Factur-X
  properties (DocumentType, DocumentFileName, Version, ConformanceLevel);
  properties in a namespace no format defines; a DocumentType other than
  INVOICE; and a DocumentFileName that is not the attachment's name.
  `AW-PDF-XMP-PROFILE` reports a ConformanceLevel the schema does not define,
  with the spelling it probably meant, and one that contradicts the XML's own
  BT-24 (on field `BT-24`). These read the claims a file makes about itself;
  they are not a PDF/A verdict, which stays a PDF/A validator's such as
  veraPDF.
- **`/AFRelationship` Data or Source where Germany asks Alternative is
  information.** When BT-24 declares BASIC, EN 16931, EXTENDED or XRECHNUNG,
  `AW-PDF-RELATIONSHIP` says Factur-X and France accept it and that, for
  invoices in Germany, the ZUGFeRD specification requires Alternative.
  MINIMUM and BASIC WL, which are Data by the same specification, are left
  alone.
- **`extractFacturX` returns `findings`, `relationship` and `xmp`** beside
  `xml`, `attachmentName` and `warnings`. `findings` holds every observation
  the PDF alone decides, with a stable `id` (the README lists them all), the
  `AW-PDF-*` rule it is reported under, a severity and a fix. The two that need
  the XML's BT-24 come from the new `facturXProfileFindings(extraction,
  customizationId)`, which `validate()` calls with the BT-24 it has already
  read, so the XML is still parsed once. `facturXLevel(customizationId)` names
  the profile a BT-24 declares, as the metadata spells it. Also exported:
  `FACTURX_RULES`, `FACTURX_OBSERVATIONS`, and the types `FacturXFinding`,
  `FacturXRule`, `FacturXObservation`, `FacturXLevel`, `FacturXXmp` and
  `FacturXXmpSchema`.

- **Business facts in place of VAT codes: `vatScenario`.** A line, a document
  level allowance or charge, or the whole invoice can say `"domestic"`,
  `"intra-eu-goods"`, `"intra-eu-services"`, `"export"` or
  `"small-business-exemption"` instead of a VAT category. The engine writes
  the category, the rate (0, or for `"domestic"` the caller's own, which is
  never guessed), the VATEX code and the exemption text, in German for a
  seller in DE or AT, in French for FR and in English otherwise.
  `validateInput`, `generateXRechnungUBL` and `generateCii` apply it first, so
  the XML is byte for byte the explicit invoice's; the tests prove it for
  every scenario in both syntaxes. `applyVatScenarios(input)` returns that
  explicit invoice and an `information` note, `ATW-VAT-SCENARIO-APPLIED`, of
  everything it filled in. The new `InvoiceFacts` type lets a typed caller
  leave the codes out; `InvoiceInput` itself only gains optional fields.
- **The small-business exemption, settled from the authorities' own texts.**
  Germany (§ 19 UStG): category E, rate 0, no VATEX code (the CEF list has
  none), and the text "Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG".
  The category is KoSIT's (XRechnung change request 32) and matches § 19 Abs.
  1 UStG as in force since 2025, which makes the turnover exempt; the wording
  follows § 34a Satz 1 Nr. 5 UStDV and the BMF letter of 18 March 2025 rather
  than the common "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.", which
  describes the regime before 2025. France (franchise en base): E,
  `VATEX-FR-FRANCHISE` and "TVA non applicable, article 293 B du CGI" (BOFiP
  BOI-TVA-DECLA-40-10-20 § 50). A seller anywhere else is refused. The README
  section "Say what happened, not the code" gives the sources and the
  reasoning.
- **Four fatal findings about the facts themselves.**
  `ATW-VAT-SCENARIO-UNKNOWN`: not one of the five, with the one the value most
  likely meant. `ATW-VAT-SCENARIO-CONFLICT`: an item's own scenario and its
  own `vatCategory` disagree. `ATW-VAT-SCENARIO-FACT-MISSING`: a fact the
  scenario's treatment needs, named with the scenario and the field; both
  VAT identifiers for intra-EU supplies (even where `BR-AE-02` would accept a
  tax or legal registration number, because Article 226(3) and (4) of the VAT
  Directive require them), the deliver-to country and a delivery date or
  period for goods, the seller's VAT identifier for an export, a tax
  identifier for a small business, and a rate on every domestic item.
  `ATW-VAT-SCENARIO-UNSUPPORTED`: a small-business exemption for a seller
  outside Germany and France.
- **The payment means code, inferred when it is left out: `applyDefaults`.**
  With `payment.meansCode` absent, a direct-debit mandate reference gives
  `"59"` (SEPA direct debit) on a euro invoice and `"49"` otherwise, and an
  IBAN gives `"58"` (SEPA credit transfer) when the invoice is in euro and the
  IBAN's country is in the SEPA scheme (EPC409-09 version 8.0, 42 prefixes),
  and `"30"` otherwise. Each inference is an `information` note,
  `ATW-PAYMENT-MEANS-INFERRED`. `applyDefaults(input)` is the VAT scenarios
  and this inference in one pass, and it is the pass `validateInput` and both
  generators apply. A stated code, even an empty one, is never replaced, and a
  file read by `validate()` always states one, so files are judged as before.
- **`createCreditNote(original, options)`: a credit note from the invoice it
  credits.** BT-3 381, a preceding-invoice reference to the original (BT-25,
  BT-26), the same profile, parties, currency, payment instructions and
  terms, references and delivery details, and the lines named in
  `options.lines` (all by default) with their positive quantities and
  amounts; `options.reason` becomes the note. The due date, the VAT point
  date, the paid and rounding amounts, declared totals and attachments stay
  behind, and document level allowances and charges and BT-111 travel only
  with a full credit. An unknown line id throws a `RangeError`. Tested under
  all five profiles: `validateInput` passes, UBL comes out as a `CreditNote`
  with its `BillingReference`, CII with `TypeCode` 381.
- **Upgrading:** nothing changes for an input that states its codes; the
  same object goes through, and every committed fixture is byte for byte
  unchanged. A JavaScript or JSON caller that sent payment instructions with
  an IBAN and no `meansCode` got `BR-49`; it now gets `"58"` or `"30"` and a
  note. `validateInput`, `runInputRules` and both generators now accept
  `InvoiceInput | InvoiceFacts`, a wider parameter type. Counts: 294
  regulation rules, unchanged, and 316 rule ids, all reachable from caller
  input; the six new ids are the library's own (`ATW-`).
- **Identifier checks, as warnings: `ATW-LEITWEG-ID-INVALID`,
  `ATW-IBAN-INVALID`, `ATW-BIC-INVALID`, `ATW-SIREN-INVALID` and
  `ATW-SIRET-INVALID`.** EN 16931 asks for these identifiers and does not
  recompute their check digits, so a mistyped one validated clean and failed
  where it was used: at the portal, the bank or the platform. The Leitweg-ID
  is checked against the Leitweg-ID format specification 2.0.2 (form, and
  ISO/IEC 7064 MOD 97-10 check digits) wherever an identifier declares scheme
  0204, and in the buyer reference (BT-10) only when that has the complete
  form of a Leitweg-ID on an invoice to a German buyer, so an arbitrary buyer
  reference is never reported. The IBAN (BT-84) gets its country's length and
  its check digits, under a SEPA credit transfer or whenever the value starts
  like an IBAN; on an XRechnung SEPA transfer `BR-DE-19` keeps the form and
  the check digits, and this adds the length. The BIC (BT-86) gets its form,
  a SIREN (scheme 0002) and a SIRET (scheme 0009) their Luhn checks, with
  INSEE's exception for La Poste. No check for GLNs, which
  `PEPPOL-COMMON-R040` already makes on Peppol, or for VAT numbers. They are
  warnings, so `valid` does not change, but a build that fails on warnings
  (`--fail-on warning`) fails on them. Counts: 294 regulation rules and 315
  rule ids, all reachable from caller input.
- **`isValidLeitwegId`, `isValidIban`, `isValidBic`, `isValidSiren`,
  `isValidSiret` and `IBAN_LENGTHS` are exported**, the same checks as yes/no
  answers.
- **`resolveUnitCode(text)`, and a `BR-CL-23` that names the code.** Most
  refused units are a word where the Rec 20 code belongs ("Stk", "Stunden",
  "hours", "pièces"). `resolveUnitCode` returns the code and its Rec 20 name
  for the common English, German and French unit words, ignoring case,
  surrounding punctuation and a plural in brackets, and `BR-CL-23` now puts
  that code in its `fix` and `example` instead of a list to search. "Stück" and
  "piece" are `H87`, a generic "Einheit" or "unit" is `C62`; every code it
  returns is in the shipped list. The general advice in `BR-CL-23` and
  `BR-23` names `H87` as well, and no fix calls `C62` "one/piece" any more.
- **`recipientClass(ruleId)`: what a finding means for the business that
  received the invoice.** The German BMF letter of 15 October 2025 on
  mandatory e-invoicing sorts validation findings into format errors (Rn. 6a:
  the file is not an e-invoice at all), business-rule errors about content
  §§ 14 Abs. 4 and 14a UStG require (Rn. 35a) and business-rule errors about
  anything else, which it calls irrelevant for VAT; its example is the buyer
  reference. `recipientClass` returns `"format"`, `"vat-relevant"` or
  `"formal"` for every rule id, `AW-` and `ATW-` finding this build reports,
  from a table a test holds complete, and `"vat-relevant"` for an id it does
  not know. It is Attestwire's reading of the letter, not tax advice, and as
  the letter says, validation supports the recipient's own check of the
  invoice and does not replace it.

### Changed

- **`toSarif` and `toJunitXml` take `validate()`'s findings without a cast**,
  the engine's own `AW-` ones included (field `"document"`, no `docsUrl`). The
  exported `Findings` type is unchanged.
- **`AW-PROFILE-SUBSET` reads BT-24 through `facturXLevel`**, by the same
  patterns as before, so it and the metadata checks cannot disagree about what
  a BT-24 declares. No file's result changes.
- **The command line's `--help`** says a PDF's attachment and metadata are
  checked, and that this is not a PDF/A verdict.

## [0.13.0] — 2026-09-26

**Peppol BIS Billing 3.0.21, which the Peppol network has required since 17
August 2026: a malformed Danish P-number or SE number now makes a Peppol
invoice invalid, five Dutch identifier checks are new, and the participant
scheme and currency lists follow the release.**

**OpenPEPPOL's own 3.0.21 artefacts accept all ten sample documents in both
syntaxes, and nine probe documents draw the same rule ids at the same severity
from those artefacts as from this build.**

**Upgrading:** on `profile: "peppol-bis-3"` only. `PEPPOL-COMMON-R052` (scheme
0096) and `PEPPOL-COMMON-R053` (scheme 0198) are errors now, so an invoice that
came back `valid: true` with one of them as a warning comes back
`valid: false`, as it does from an access point on 3.0.21. An electronic
address under one of the fourteen schemes 3.0.21 removed (0037, 0147, 0154,
0170, 0177, 0193, 0194, 0202, 0203, 0205, 0212, 0213, 0215, 0217) now draws the
fatal `PEPPOL-EN16931-CL008`, and a currency of ANG, BGN or STD the fatal
`PEPPOL-EN16931-CL007`. The five Dutch checks are warnings, so `valid` does not
change for them, but a build that fails on warnings (`--fail-on warning`) fails
on them. If you override `GenerateOptions.customizationId` or `profileId` for
Peppol, check the values against 3.0.21's tighter `PEPPOL-EN16931-R004` and
`R007`: no version suffix (`::`) in the CustomizationID, and one of the
ProfileIDs it lists (four in UBL, including two temporary French ones; in CII
only billing 01 and `urn:peppol:bis:billing_with_response`). The identifiers
this library writes by default pass both. And identifiers are now read as
written, as Peppol reads them: a value or scheme identifier padded with spaces,
typically by a fixed-width database column, can fail where it used to pass.

### Changed

- **Peppol BIS Billing 3.0.21 replaces v3.0.20 as the release this build
  implements.** OpenPEPPOL published it on docs.peppol.eu on 2026-05-20,
  mandatory from 2026-08-17, and has not tagged it on GitHub, which is why
  nothing here noticed it until five weeks after it became mandatory. So
  `scripts/build-peppol.mjs` pins a
  commit instead of a tag (`806866b`, on the branch `2026-Q2-QA2`): the one
  whose `PEPPOL-EN16931-UBL.sch` and `CEN-EN16931-UBL.sch` are byte for byte
  the files docs.peppol.eu serves. The script records both files' SHA-256 and
  refuses a commit whose files hash differently.
- **`PEPPOL-COMMON-R052` and `PEPPOL-COMMON-R053` are fatal.** 3.0.21 made the
  Danish P-number check (scheme 0096, ten digits) and the SE-number check
  (scheme 0198, `DK` and eight digits) errors for every profile. This build
  kept reporting them as warnings, and nothing failed, because the build
  script compared rule ids and never flags.
- **`PEPPOL-EN16931-CL008` follows 3.0.21's participant scheme list: 83
  schemes, was 94.** The fourteen above are gone, and against v3.0.20's file
  0242, 0246 and 0248 are new. The release notes' table lists none added; the
  schematron is what an access point enforces, and the list is read from it.
- **`PEPPOL-EN16931-CL007` follows 3.0.21's currency list: 178 codes, was
  179.** ANG and BGN are gone and XCG is in, which ends the divergence from the
  CEN list (`BR-CL-04`) that 0.2.0 described. The file also swaps STD for STN,
  the São Tomé and Príncipe dobra since 2018, which the release notes do not
  mention and the CEN list has not done: an invoice in STD now fails `CL007`
  and passes `BR-CL-04`, and one in STN does the reverse.

### Added

- **Five Dutch identifier checks, as warnings.** `PEPPOL-COMMON-R054` (KVK
  number, scheme 0106, eight digits), `PEPPOL-COMMON-R055` (OIN, 0190, twenty
  digits), `PEPPOL-COMMON-R056-1` (VAT number as an electronic address, 9944,
  `NL123456789B01`), `PEPPOL-COMMON-R056-2` (any VAT identifier starting with
  `NL`, in the same form: BT-31, BT-48, BT-63) and `PEPPOL-COMMON-R057`
  (establishment number, 0217, twelve digits). 3.0.21 added them as warnings
  and says they become fatal in a later release; each message says so too.
- **`scripts/build-peppol.mjs` checks each rule's flag as well as its id.** It
  fails when the schematron flags a known rule differently from its
  `WARNING_R_IDS`, and `src/rules-invariants.test.ts` fails when this build
  reports a Peppol id at a severity that list does not give it. It also reads
  every id in the two families whatever follows the number (`R056-1` did not
  match before), fails if it cannot read every `<assert>` in the file, and
  `src/rules-invariants.test.ts` refuses a generated code list whose header
  does not name the pinned file.

### Fixed

- **Peppol's identifier rules read each value the way the official
  assertion does.** This build trimmed identifiers before checking them. But
  `PEPPOL-COMMON-R042`, `PEPPOL-COMMON-R052` and `PEPPOL-COMMON-R053` test the
  value as written, and the generator writes it as given, so a P-number padded
  to `"1234567890 "` passed here and is refused upstream, now fatally. Those
  three now measure the value with its padding, and name it when the padding
  is the only fault. The other identifier rules read `normalize-space()`, which
  trims only the four XML whitespace characters, so a trailing no-break space
  now fails them here too. Scheme identifiers are compared exactly, as
  Peppol's `@schemeID = '…'` contexts do: `" 0088"` on an electronic address is
  on no list, and `PEPPOL-EN16931-CL008` now refuses it and says why.
- **`scripts/peppol-check.sh` could judge documents with the previous
  release's rules.** It compiles the schematrons into its scratch directory
  and reused whatever it found there, so after the pin moved, a warm cache
  kept running the old release without saying so. The compiled files now
  carry a stamp naming the commit they came from, and a different commit
  recompiles. The script also prints the SHA-256 of the four schematrons it
  judges with.

### Verified against OpenPEPPOL's own artefacts

- **Third run of `scripts/peppol-check.sh`, 2026-09-25, against 3.0.21: 10
  documents, 10 accepted, 0 findings,** five UBL and five CII. Nine probe
  documents (the Danish rules; the five Dutch rules, broken and well formed;
  STD and STN; scheme 0037; a padded P-number, a padded scheme identifier and a
  VAT number ending in a no-break space) drew the same rule ids at the same
  flags from the official artefacts as from this build, in both syntaxes. The record, with
  the fired-rule counts and why each moved, is in `scripts/peppol-check.md`.
  Counts: 294 regulation rules and 310 rule ids, all reachable from caller
  input.

## [0.12.1] — 2026-09-25

**`PEPPOL-COMMON-R048` is no longer reported. Peppol retired it in BIS Billing
3.0.14, in November 2022, and this library had reported it since 0.2.0.**

**Upgrading:** nothing to change. A Peppol invoice whose electronic address
uses scheme 9906 loses one warning and keeps its fatal `PEPPOL-EN16931-CL008`,
so `valid` is unchanged for every input. Code that matches on the id
`PEPPOL-COMMON-R048` will not see it again.

### Removed

- **`PEPPOL-COMMON-R048`, the Italian VAT number check on endpoint scheme
  9906.** Peppol BIS 3.0.14 removed schemes 9906 and 9907 from the participant
  identifier scheme list and commented R048 out of `PEPPOL-EN16931-UBL.sch`.
  It is still commented out in v3.0.20, the release this build is pinned to,
  and in the 3.0.21 schematron on docs.peppol.eu. So the reference validator
  never raises it, and this build did, as a warning on any 9906 endpoint with
  a bad check digit: a false positive against current Peppol. That document
  was already refused by `PEPPOL-EN16931-CL008`, because 9906 is not a scheme
  the network routes on, and that finding stays. An Italian VAT number belongs
  under scheme 0211, where `PEPPOL-COMMON-R047` runs the same check.
  `PEPPOL-COMMON-R046` (scheme 9907) stays too: 9907 left the list in the same
  release, but its assertion is still active. Counts: 289 regulation rules and
  305 rule ids, all reachable from caller input.

### Fixed

- **`scripts/build-peppol.mjs` read commented-out Peppol rules as live.** Its
  inventory check scanned the raw schematron, so R048's id inside an XML
  comment counted as present and the rule family was written against a rule
  Peppol had already retired. The script now removes comments before it reads
  rule ids or code lists, and it fails in three cases: a live id this build
  has not triaged, an id this build implements that the schematron no longer
  runs, and a retired id that comes back.

## [0.12.0] — 2026-09-25

**A Factur-X or ZUGFeRD PDF whose attached XML is not UTF-8, and a file
converted to UTF-8 whose declaration still names a single-byte encoding, are
now refused by name instead of judged on garbled text.**

**Upgrading:** `extractFacturX` throws `FacturXEncodingError` for an
attachment it used to return with replacement characters in it. It extends
`PdfError`, so code that catches `PdfError` already handles it. `validate`
answers a file whose bytes are UTF-8 under a single-byte declaration with a
fatal `AW-PARSE` finding; it used to read such a file as mojibake, and it could
pass. Correct the declaration, or pass the text you decoded yourself as a
string. The FeRD sample files are UTF-8 and read exactly as before.

### Fixed

- **A Factur-X or ZUGFeRD PDF whose XML is not UTF-8 is refused by name, not
  judged with replacement characters.** `extractFacturX` decoded the
  attachment as UTF-8 and replaced whatever did not decode, whatever the
  attachment declared. So an ISO-8859-1 `factur-x.xml` came back with U+FFFD,
  the replacement character, in place of every "ß", and no warning, and
  `validate` judged that text `valid: true`. The attachment now goes through
  the decoder `validate` uses for a file (the byte-order mark, then the
  declaration, strictly), and it must turn out to be UTF-8. That is what
  Factur-X and ZUGFeRD attachments are: ZUGFeRD 1.0 says so (§6.1), FeRD's
  samples are UTF-8, and Mustang, the open-source ZUGFeRD library and
  validator, reads the attachment as UTF-8 whatever it declares, so a receiver
  that follows the format sees a Latin-1 file's "ß" corrupted too. An
  attachment in another encoding, one whose bytes are not valid in the
  encoding it names, or UTF-8 under a stale single-byte declaration throws the
  new `FacturXEncodingError` (code `facturx_xml_encoding`, exported, with
  `attachmentName` and `encoding`). `validate` reports it as one fatal
  `AW-PARSE` finding, with `container` naming the attachment. Plain ASCII
  under another declaration reads the same either way, and is returned with a
  warning.
- **A file converted to UTF-8 whose declaration still names a single-byte
  encoding is refused by name.** Bytes that are valid multi-byte UTF-8 under
  `encoding="ISO-8859-1"`, windows-1252 or any other single-byte encoding were
  read as declared, so "Hauptstraße" became "HauptstraÃŸe", and the document
  could pass. A genuine single-byte file is practically never valid UTF-8, so
  `validate` now answers with a fatal `AW-PARSE` finding that says to correct
  the declaration. A string is still taken as already decoded.

## [0.11.0] — 2026-09-24

**A VAT rate passed as a fraction (0.19 for 19%) is now a warning instead of a
clean pass, input that is not an invoice object gets one finding instead of a
TypeError, and every input field is documented where an editor shows it.**

**KoSIT, the German government's validator, still accepts all eleven sample
invoices under its newest validator and XRechnung configuration.**

**Upgrading:** a category S or L rate between 0 and 1 now draws a warning, so a
build that fails on warnings (`--fail-on warning`) fails on it. `validateInput`
no longer throws for input that is not an object; code that caught that
`TypeError` now gets `valid: false` with one `ATW-INPUT-TYPE` finding.

### Added

- **`ATW-VAT-RATE-FRACTION`: a category S or L rate between 0 and 1.** Every
  rate term is a percentage, so a system that keeps 19% as 0.19 and passes
  it through states 0.19%. No rule of the regulation forbids that (BR-S-05
  asks only for more than zero), so a 150.00 line at `vatRate: 0.19` returned
  `valid: true` with no finding, and the generators wrote 0.29 of VAT where
  28.50 was meant. It is now one warning per category and rate, naming every
  line, allowance and charge that carries it and the VAT it costs in the
  caller's own figures, with the XML location when the rate was read from a
  file. A warning, not an error: KoSIT accepts the value, so `valid` does not
  change. IPSI (`M`) is not checked, because its rates go down to 0.5%.
- **`validate()` returns `profileId` (BT-23) beside `customizationId`
  (BT-24),** exactly as the document states it, as `parseUbl` and
  `parseCiiInvoice` already did. Neither is part of the input model, so a
  caller who read a file with `validate` had no way to see BT-23. The hosted
  API now reads uploaded files through `validate`, and needs it for the
  `profileId` it has always returned.

### Fixed

- **`validateInput` given something that is not an invoice object** —
  `undefined` (an Express route with no body parser), `null`, an array, text,
  or a file's bytes — threw a `TypeError` from inside a rule, or, for the XML
  text of a file, returned nine findings about fields a string was never going
  to have. It now returns one fatal `ATW-INPUT-TYPE` finding saying what
  arrived, and for a document it names `validate()`.
- **BR-03's fix no longer suggests `new Date(x).toISOString().slice(0, 10)`**,
  which converts to UTC first and so moves a date built at local midnight east
  of Greenwich back a day. It now says to build the date from its own calendar
  fields.

### Changed

- **BR-CO-17 on a sub-0.5% rate no longer tells a standard-rated caller that
  nothing in their data is wrong.** For S and L it now says what the rate is
  as a percentage and what the group's VAT would be at that percentage,
  before it explains the reference schematron's integer rounding for a rate
  that is meant. BR-CO-17 on the breakdown a document states leads the same
  way.
- **`validate()` handed an invoice object or a browser `File`** throws the same
  `TypeError` as before, with a message that names `validateInput`, or says to
  read the file's bytes first.
- **The input model's field notes are doc comments**, so an editor shows them
  on hover. 29 fields, among them `issueDate`, `currency`, `unitCode` and
  `vatRate` (a percentage, not a fraction), were documented only in `//`
  comments that the published types drop, and `profile`, `seller`, `buyer` and
  `lines` had no note at all.
- **Documentation.** The generators' doc comments and the README say that they
  do not validate, and the README's generate recipe checks first. The README
  checks files with `validate` wherever it used to parse and then call
  `validateInput`, and no longer documents an `options.large` that `validate`
  does not have (the option is `options.limits`).
- **Re-verified against KoSIT validator 1.6.3 and XRechnung configuration
  3.0.2 (build 2026-08-31).** All eleven sample invoices are accepted, and none
  draws an error. Recorded 2026-09-24 against 0.10.0: `Acceptable: 11
  Rejected: 0`. One draws a warning from a European rule that KoSIT itself has
  marked as broken and replaced: `CII-SR-475` on `xrechnung-cii-extended.xml`,
  new in the CEN CII schematron 1.3.16. The report carries it at
  `level="warning"` in the EN 16931 step; KoSIT's configuration adjusts it to
  information and checks `BR-TMP-4` (XRechnung CII schematron 2.6.0) instead,
  which passes. `scripts/lib/validator-setup.sh` pins the new versions for the
  check scripts and the benchmark; `scripts/kosit-check.md` records the report
  element by element.

## [0.10.0] — 2026-09-23

**Check a file in one call and see the line each finding is about; every rule
is now reachable, and the library's own findings about a file have distinct ids.** A
document read from XML is judged on four more parts of the VAT breakdown it
states, and the rule count the README states is corrected.

**Upgrading:** a UBL or CII document whose VAT breakdown group omits its
taxable amount, VAT amount, category code or rate now fails BR-45, BR-46,
BR-47 or BR-48; KoSIT rejects the same documents (for UBL partly at its schema
step, which requires `cac:TaxCategory` and `cbc:TaxAmount`). JSON input without
`declaredTotals.syntax` is judged as before, except that eight more fields are
type-checked and a line with no category no longer also draws BR-47. If you
read the command line's `--json` output, `AW-PROFILE` is now
`AW-PROFILE-SUBSET` or `AW-PROFILE-SYNTAX`. Nothing is removed by the new
`validate(document)`: findings keep their ids and severities, and gain a
`location` and a syntax-specific `xpath` (CII documents now get CII paths
instead of UBL ones); `XmlElement` gains `line` and `column`.

### Added

- **`validate(document, options?)`.** UBL or CII XML (a string, or bytes whose
  declared encoding is honoured) or a Factur-X / ZUGFeRD PDF in; the same
  findings `validateInput` gives out, plus `syntax`, `container`, the invoice as
  read and the unmapped elements. It never throws for anything about the file:
  one that cannot be read is a single fatal `AW-` finding saying what it is (a
  ZIP, JSON, an HTML page, a PDF with no invoice), with the reader's exception
  in `error`. This is the logic the command line had, moved into the library;
  the command line now calls it.
- **Locations.** Every finding from `validate` carries `location: { line,
  column, path, exact }` in the caller's file, and an `xpath` in the file's own
  syntax. CII documents get CII paths (they used to get UBL paths, which the
  command line dropped). A document's allowances and charges are matched in
  the order the rules count them, whatever order the file uses. A missing
  element, or one the file holds several candidates for, is located at the
  nearest enclosing element with `exact: false`. From a PDF, `location.attachment`
  names the embedded file the line is in.
- `XmlElement` has `line` and `column` (1-based, of the start tag).
- `toSarif` writes a `region` with the line and column when a finding has a
  location in the file the log names.
- The command line prints the line: `at:  line 76  /rsm:…/ram:CategoryCode`, or
  where a missing element belongs and the nearest element that is there.

### Fixed

- **BR-45, BR-46, BR-47 and BR-48 are checked on the breakdown a document
  states.** A group with no `cbc:TaxableAmount` (or `ram:BasisAmount`), no
  category code or no rate validated with no finding at all. Category O still
  needs no rate. A figure that is present but unreadable (`12,34`) is reported
  here too, and the message says missing, empty or not a plain decimal.
- **The readers keep a breakdown group with nothing readable in it.** Every
  child of `ram:ApplicableTradeTax` is optional in the CII schema, so a group
  holding only a `ram:TypeCode` is schema-valid; it was dropped, so no rule saw
  it, while KoSIT rejects it under BR-45 to BR-48. A UBL `cac:TaxSubtotal`
  without its `cac:TaxCategory` is kept as well (the UBL schema already
  rejects that one).
- **UBL category codes are read as the UBL schematron reads them**, with
  `normalize-space`, on lines, document allowances and charges and breakdown
  groups alike: `<cbc:ID> O </cbc:ID>` is category O, and no longer draws
  BR-48 for its missing rate. CII codes are not trimmed, because the CII
  schematron compares `ram:CategoryCode` literally.
- **A line with no category is reported once.** It drew BR-CO-04 and then
  BR-47 again on the computed breakdown group it produced, which KoSIT does not
  report and which duplicated the stated group's BR-47 on a read document.
- **Eight more fields are type-checked**: `deliverToName`, `schemeVersion`,
  `mandateReference`, `creditorIdentifier`, `debitedAccount`, `holderName`,
  `primaryAccountNumber` and `declaredTotals.syntax`. An object in one of the
  first seven passed validation and then made the generator throw; it is
  `ATW-INPUT-TYPE` now. A test compares the list with the input types.
- **A finding about a document's own breakdown no longer carries a JSON input
  example.** `-01`, BR-CO-18 and BR-CL-17 showed one when the fix is in the
  document's breakdown.
- **BR-DE-14 no longer names a category the group does not have.** For a
  stated group with no category it borrowed the computed group's.
- **No rule is described as impossible to trip any more.** The 0.9.0 README
  said 296 rule ids, 271 reachable and 25 that no input can trip; the test
  that keeps that list held twenty. None of the twenty is unreachable. On a
  document read from XML, `-01` (a category the lines use with no breakdown
  group for it) and `-09` (a group whose VAT is not its taxable amount times
  its rate) fire for every category, and BR-DEC-19, BR-DEC-20 and BR-DEC-23 (a
  taxable amount, VAT amount or line amount written with three decimals) fire
  too; all of these already did in 0.9.0, and the battery simply had no
  fixture for them. BR-45, BR-46 and BR-48 became reachable with the fix
  above. All twenty also still guard the library's own computed breakdown, and
  a test hands them corrupted totals to prove each fires as fatal. 305
  distinct rule ids, all 305 reachable.
- **`ATW-INPUT-TYPE` no longer quotes the runtime's exception text.** The
  finding still says a field has the wrong type and how to fix it; the
  JavaScript error message it used to include is the runtime's wording, not
  ours, and services that return findings to their callers do not echo it.
  Its per-field message also says "an object" where it said "a object".

### Changed

- **`AW-PROFILE` is two ids, from `validate()` and the command line.** `AW-PROFILE-SUBSET` (fatal)
  is a Factur-X MINIMUM or BASIC WL file, which carries too little to be an
  EN 16931 invoice. `AW-PROFILE-SYNTAX` (a warning) is a `--profile` or `options.profile` for the
  other syntax than the document's. One id for a fatal finding and a warning
  was ambiguous, and it read too much like `ATW-PROFILE-UNKNOWN`. The README
  now lists all of the `AW-` findings, which are about the file
  rather than the invoice and are not counted as rules.
- **README.** Rewritten to lead with what the package does; the package
  description says "290 official rules".

### Corrected

- The 0.9.0 notes said "On 163 official documents". 163 documents were
  compared, 132 of them official test and example files from KoSIT, CEN and
  OpenPeppol; the other 31 were this package's own fixtures, generated output
  and adversarial documents. The 96% is agreement on the 51 rule and document
  pairs where either side fired a rule this package implements.

## [0.9.0] — 2026-09-23

**A command line, and a validator that agrees with KoSIT on more of what a real
document says.** `npx @attestwire/en16931 invoice.xml` validates files with no
code. Documents read from XML are now judged on the figures they state, with the
tolerances each official binding uses, which catches invoices that passed here
and failed KoSIT. On 163 official documents: 96% agreement on the rules this
package implements, no unexplained differences, none missed.

**Upgrading:** validation is stricter on documents read from XML. An invoice
that passed 0.8.0 may now fail a rule KoSIT already failed it on (BR-01, BR-08,
BR-10, the `-01`, `-08` and `-09` families, BR-CO-15, BR-CO-18, BR-CL-17/18,
BR-22, BR-26). JSON input is judged as before, except for the new ATW input
checks.

### Added

- **A command line.** `npx @attestwire/en16931 invoice.xml` validates UBL, CII
  and Factur-X / ZUGFeRD PDFs, or a whole directory, with no code and no
  account. It exits 1 when any document fails and 2 on a usage error. A file it
  cannot read is a fatal finding, never a skip, and a file that is not an
  invoice is named for what it is (a ZIP, JSON, an HTML page, a PDF with no
  invoice inside). Options: `--short` (one line per finding), `--quiet`,
  `--json`, `--fail-on warning`, `--profile` (any case, with aliases and
  "did you mean"), and `--large` for invoices past the default size limits.
  It honours the declared encoding, explains Factur-X MINIMUM and BASIC WL
  files, and shows a rule's location only when it is in the document's own
  syntax. The CLI is a `bin` entry only:
  it is not exported, and importing the package never loads it. The library is
  still compiled without Node's types, so the browser guarantee is enforced by
  the build.
- **A Stripe recipe** in `examples/stripe/`: a finalized Stripe invoice to a
  validated XRechnung or Factur-X XML, as one file to copy. It lives in the
  repository only and is not part of the npm package. Its tests run in this
  suite.

- **New findings for input the generators cannot write faithfully**, so that
  anything `validateInput` passes can be generated: `ATW-TEXT-NOT-XML` (text
  with control characters or unpaired surrogates, fatal when nothing else is
  left), `ATW-VAT-RATE-OUT-OF-RANGE` (over 100%), `ATW-NUMBER-NOT-FINITE` and
  `ATW-NUMBER-TOO-LARGE` (allowance percentages and base amounts, gross prices,
  quantities), and `ATW-INPUT-TYPE` (a field of the wrong type from a
  JavaScript or JSON caller, once, instead of a TypeError).

### Changed

- **VAT in a currency with no minor unit is whole units.** For JPY, KRW and
  the other ISO 4217 exponent-0 currencies, each VAT breakdown group's amount
  (BT-117) is rounded half up to whole units: 1,234 JPY at 19% is 234 JPY of
  VAT, not 234.46. Amounts are still written with two decimals (234.00).
  `ZERO_DECIMAL_CURRENCIES` is exported.

### Fixed

Found by fuzzing, mutation testing and parameter sweeps on 2026-09-23.

- **Quantities keep their decimals.** BT-129 and BT-149 were written with
  exactly four decimals while the totals used the full value, so
  `quantity: 3.3333333333` validated clean and generated a document whose own
  lines no longer multiplied out (PEPPOL-EN16931-R120) and whose amount due
  had drifted. Up to twelve decimals are now kept; four remain the minimum,
  so existing output is unchanged.
- **Credit notes no longer throw** on a non-finite quantity, price or VAT
  rate. They report BR-22 / BR-24 / BR-S-05, as an invoice always did.
- **BR-S-05 judges the rate as written.** A standard rate such as 0.001 or
  1e-300 passed, then went out as `0.00` and failed the rule in the document.
- **BR-S-10, BR-Z-10, BR-AF-10 and BR-AG-10 are fatal on a document that
  states an exemption reason**, as in the official schematron. They were
  warnings everywhere, so a file KoSIT rejects passed. On JSON input, where
  the generator drops the value, they stay warnings.
- **The `-08` tolerance follows each syntax's schematron.** The two bindings
  disagree: UBL compares the stated taxable amount exactly for Z, E, AE, K, G
  and O and within ±1 for S, L and M; CII is the other way round, and O is
  exact in both. The readers now record `declaredTotals.syntax`.
- **The `-09` rules are checked on a document's stated breakdown.** The VAT
  amount of a Z, E, AE, K, G or O group must be exactly 0 (0.01 passed), and
  an S, L or M group's amount is judged as BR-S-09 / BR-AF-09 / BR-AG-09, the
  ids the official validators report (BR-CO-17 alone was raised).
- **BR-01, BR-CO-18, the `-01` family, BR-08 and BR-10 are reachable from a
  document.** A document without BT-24, with no VAT breakdown, with a
  breakdown missing a category it uses, or without a seller or buyer postal
  address passed, or was reported under another id: the readers filled in a
  blank address, and the breakdown checks only saw the one computed from the
  lines. A stated category O group now matches whatever rate it states.
- **BR-CO-15 needs exactly one VAT total in the invoice currency.** The
  readers took the first VAT total as BT-110 whatever its `currencyID`, so a
  document whose only VAT total was in another currency passed. They now
  record `declaredTotals.taxTotalsInInvoiceCurrency`.
- **BR-CL-17 checks the breakdown the document states**, not only the one
  computed from its lines: a bad code there was missed, and a bad line code
  was reported twice. In CII the breakdown code is BR-CL-18, as in the CEN
  CII binding.
- **BR-24** no longer fires for a line whose amount is over
  `MAX_MONETARY_AMOUNT`. Since 0.8.0 such a line was reported as
  `ATW-AMOUNT-OUT-OF-RANGE` and also as BR-24, which blamed an "undefined" base
  quantity (BT-149) and gave the wrong fix. Now only `ATW-AMOUNT-OUT-OF-RANGE`
  fires. For a product that is not finite (1e200 × 1e200) it now names the
  arithmetic instead of BT-149.

### Tests

- Every rule's severity is pinned in a snapshot. Mutation testing found 13
  rules that could be downgraded from fatal to warning with every test green.
- A speed budget (`npm run speed`, run in CI) fails on a large slowdown, or on
  validation time that stops growing linearly with invoice length.

## [0.8.0] — 2026-09-22

**Totals are summed in exact cents.** Every monetary sum — the line total, the
document allowances and charges, each VAT breakdown group, the tax total and the
amount due — now adds already-rounded amounts as integer cents instead of
floating-point numbers, and the VAT per group is one exact ratio rather than a
multiplication and a rounding. Checked against an independent rational oracle
over invoices of up to 10,000 lines on the prices that break float rounding
(1.005, 2.675, 999999.995). If you ever saw a one-cent disagreement on a very
long invoice, this is the fix.

### Added

- `MAX_MONETARY_AMOUNT` (999,999,999,999.99) and `AmountRangeError`. Exact cents
  need a ceiling: past it a JavaScript number cannot hold every cent. No amount
  or computed total may exceed it in absolute value. EN 16931 sets no such limit;
  it is this library's.
- `ATW-AMOUNT-OUT-OF-RANGE`, a fatal finding from `validateInput` for an invoice
  over the ceiling. Before it, the totals-based rules swallowed the arithmetic
  failure like any other and such an invoice came back `valid: true`.

### Changed

- `computeTotals`, `lineNetAmount` and the generators throw `AmountRangeError`
  (a `RangeError`) for an amount or total over the ceiling. They threw nothing,
  and returned cent-imprecise figures, before. `validateInput` does **not**
  throw for it; it returns the finding.
- Built with TypeScript 7. The emitted JavaScript and type declarations are
  checked by the same suite; nothing in the public API changed shape.

## [0.7.3] — 2026-08-16

**Nine defects, found by running our verdicts against the regulator's own
validators on 169 documents.** The new private conformance harness compares
`@attestwire/en16931` against KoSIT with the XRechnung 3.0.2 configuration, the
CEN EN 16931 schematrons and Peppol BIS 3.0.20, per rule id, on the official
test suites. Its first run disagreed on 139 rule cells and put scoped agreement
— agreement over the rules we actually claim to implement — at 18.59%. It is
now 96.08%, with **zero** rules the official validators raise and we miss, and
every one of the twelve remaining differences named and classified.

The headline defect was one idea, wrong in one place, showing up 74 times.
BR-CO-13, BR-CO-15 and BR-CO-16 are chained identities between figures the
document *states* — BT-109 = BT-106 − BT-107 + BT-108, BT-112 = BT-109 + BT-110,
BT-115 = BT-112 − BT-113 + BT-114 — and we were comparing each declared total
against our own recomputation of the invoice lines instead. One line whose
quantity × price rounds a cent away from its stated BT-131 moved the recomputed
BT-106, and the shift propagated through all three: a single cent produced three
fatal findings on 26 documents that every official validator accepts. If you
have been getting one-cent BR-CO-15 rejections from this library on documents
nobody else objects to, this release is why they stop.

Everything else in this release is the same shape of mistake in smaller places:
a rule about what the document says, asked of what we computed, or a CII binding
assumed to be the UBL one. Two are the other direction — documents we passed and
a portal would have rejected.

⚠ **Verdicts change in both directions.** Documents that failed here and passed
everywhere else now pass. Documents that passed here and would have been
rejected by a portal now fail: a seller identified only by a trading name
(BR-06), a line net amount serialised at six decimal places (BR-DEC-23), a
seller identified only by a national tax number (BR-CO-26).

### Fixed

- **BR-CO-13 / BR-CO-15 / BR-CO-16** are checked against the document's own
  stated chain rather than against a recomputation of the lines. BR-CO-10 and
  BR-CO-14 already had this reading; these three did not. Line-versus-stated is
  still checked — by BR-CO-10 on BT-106, BR-CO-14 on BT-110 and
  `PEPPOL-EN16931-R120` per line — so nothing is lost except three findings that
  counted the same cent three times. 74 false positives over 26 documents; also
  closes a **BR-CO-13** silent miss, which is the same defect seen from the
  other side.
- **BR-DEC-09 / -10 / -11 / -12 / -13 / -14 / -18 / -19 / -20 / -23** are now
  measured on the *serialised* decimal, which is what the rules are written
  against (`string-length(substring-after(., '.')) <= 2`). Both readers threw
  the text away, and `1500.000000` is the same double as `1500.00` — so a line
  amount written at six decimal places balanced every total, fired no arithmetic
  rule, and we reported nothing while the CEN schematron rejected it under
  BR-DEC-23. Trailing zeros count, because the regulator counts them.
- **BR-06 / BR-07**: BT-27 and BT-44 are read only from
  `cac:PartyLegalEntity/cbc:RegistrationName`. `cac:PartyName/cbc:Name` is
  BT-28/BT-45, the trading name — a different term with a different meaning —
  and the reader fell back from one to the other, so a seller name appeared
  where the document stated none and BR-06 could not fire. The trading name
  still lands in `tradingName`; a parse → generate round trip is unchanged.
- **BR-CO-26** reads BT-29, BT-30 and BT-31, the three terms the rule names. It
  accepted BT-32, which the rule does not list, and ignored BT-29, which it
  does: wrong in both directions at once.
- **BR-DE-14** checks the stated VAT breakdown. It is a presence check on
  `cbc:Percent`, and we asked it of our computed breakdown, which never carries
  a rate for category O by construction — so a document stating
  `<cbc:Percent>0</cbc:Percent>` on its category-O group satisfied KoSIT and
  failed here.
- **BR-61 / BR-50 / BR-DE-23-a**: BT-84 is read from `ram:ProprietaryID` as well
  as `ram:IBANID`. The CII binding uses one element for an IBAN and the other
  for any other account; reading only the first left a document with no payment
  account identifier at all.
- **BR-CL-06**: BT-8's code list is syntax-specific — UNTDID 2005 (`3`, `35`,
  `432`) in UBL, UNTDID 2475 (`5`, `29`, `72`) in CII, one rule id checking two
  disjoint sets. We applied the UBL list to both. Translated at the syntax
  boundary so the model keeps one value; a code in neither list is still
  reported.
- **BR-DE-5**: BT-41 is read from `ram:DepartmentName` as well as
  `ram:PersonName`. Either satisfies the rule; we read only the first, so a
  document naming a department had no seller contact point.
- **BR-53** is satisfied when the VAT accounting currency (BT-6) equals the
  invoice currency (BT-5): the document's own BT-110 is then the amount the rule
  looks for, and no second VAT total is needed. Peppol forbids the
  equal-currency case outright (`PEPPOL-EN16931-R005`), so nothing there is
  loosened.
- A **UBL root element over content that is not UBL** — the commonest real case
  being a CII payload whose root was renamed — is refused as
  `unsupported_syntax` instead of being read as an invoice missing thirteen
  mandatory terms. An empty `<Invoice/>` is still read and reported term by
  term.

### Changed

- The default XML size cap (`maxCharacters`) rises from 400,000 to **8,000,000**
  characters. The old value refused five documents the official validators
  accept, including a 3.29 MB CEN example whose bulk is a single base64
  attachment — twelve milliseconds to parse and 0.4 MB retained. `maxElements`
  is what actually bounds tree retention and is unchanged at 50,000; measured
  worst case at the new default is 35 ms and 16.3 MB. Callers who set the limit
  explicitly are unaffected.

### Added

- `TreeReader.numberAt` and `countLexicalDecimals`, which keep an amount's
  serialised form beside its value, and `DeclaredTotals.overPrecise`, where the
  readers record it. Written by the parsers only; a caller building an
  `InvoiceInput` by hand has no lexical form to over-serialise.

## [0.7.2] — 2026-08-15

**`<cbc:TaxAmount>12,34</cbc:TaxAmount>` validated clean. It should not have.**
An unreadable declared tax total left `taxAmount` unset, BR-CO-14 — the rule
that checks the invoice total VAT against the sum of the breakdown — never ran,
and the document came back `valid: true` while KoSIT rejects it at the schema
step. That is the worst direction for an error to point, and it is the same gap
0.6.0 closed for the other six declared totals; BT-110 and BT-111 had been left
out of the defect model. They are in it now: absent, empty and unreadable states
are recorded, and an unreadable or empty tax total produces an
`ATW-DECLARED-TOTAL-NOT-A-NUMBER` finding instead of silence (or, for an empty
element, a fabricated `0` out of `Number("")`).

Underneath that fix sits a stricter boundary. JavaScript's `Number()` accepts
things `xs:decimal` forbids — `1e2` is 100 to JavaScript, `0x1F` is 31 — so a
document carrying an exponent-form amount had its arithmetic validated clean
here and its schema rejected by every official validator. Every numeric read
now goes through a parser that implements the exact `xs:decimal` lexical space;
what the schema would reject is reported as unreadable, with the rejection
reason spelled out. Values the schema accepts (`12.`, `.5`, `+5`) are read
exactly as before — no previously-valid document changes verdict in this
release; only lexically-invalid input moves, and it moves from silence to a
finding.

### Fixed

- BT-110 (invoice total VAT amount) and BT-111 (VAT amount in accounting
  currency) now flow through the declared-total defect machinery in both
  syntaxes. Unreadable and empty values produce findings; BR-CO-14 and BR-53
  report on what is actually in the document instead of standing down.
- Numeric reads reject lexical forms outside `xs:decimal` (`1e2`, `0x1F`,
  `0b101`, `Infinity`) and surface the reason, closing a family of
  false-valid paths.
- CII: an unreadable first `ram:TaxTotalAmount` no longer causes a readable
  second one to be filed under the wrong term — the BT-110/BT-111 assignment
  is decided before the value is read.

### Changed

- Validation is roughly 3.5x faster (10.4ms → 2.9ms on a 1000-line invoice,
  83µs → 22µs on a typical one). `computeTotals` ran up to ten times per
  validation, once per rule family that needed it; a run-scoped cache built
  at the start of each `validateInput` call now computes it once. The cache
  lives and dies inside the run — validating, fixing a line, and validating
  the same object again can never see stale totals — and the `BR-*-08`
  stated-amounts family keeps its deliberately independent arithmetic,
  uncached, because a check that reuses the code it is checking catches
  nothing. A 2,272-case differential harness confirmed byte-identical
  findings before and after.

## [0.7.1] — 2026-08-15

**Metadata only. No code changed.** `dist` is byte-for-byte what 0.7.0 shipped;
the rule set, the exports and the behaviour are identical. If you are on 0.7.0
there is nothing here to upgrade for.

What changed is how the package describes itself on npm. Every e-invoicing
package with real download numbers is a *generator*; this one's distinguishing
work is validation, 295 rule ids with errors that cite the regulation, and the
old `description` opened with "Generate", which buried that. The new one leads
with validation, names the formats a searcher actually types (XRechnung,
ZUGFeRD, Factur-X, Peppol) and states the three constraints people are usually
looking for: zero dependencies, runs in a browser, no JVM.

### Changed

- `description` rewritten validator-first, with the verbs scoped so the format
  list cannot be misread: **validation** covers all four named formats,
  including reading the XML out of a ZUGFeRD or Factur-X PDF; **generation** is
  named separately and only ever promises "the UBL/CII XML". The old string put
  "Generate" first with the formats trailing it, which is the reading that hands
  someone a bare XML file believing it is a Factur-X document.
- `keywords` broadened from 18 to 25: `e-invoice`, `validation`, `validator`,
  `zugferd`, `factur-x`, `xml` and `schematron` added. `schematron` is a search
  term, not a claim: this package implements the rules the EN 16931 schematron
  artefacts express, it does not execute `.sch` files or embed a schematron
  processor.

## [0.7.0] — 2026-08-14

**We were rejecting credit notes Peppol accepts.** `PEPPOL-EN16931-P0100` was
written against `inv.invoiceTypeCode` without asking which document the code
would land on, so a credit note carrying `381`, the ordinary credit-note code,
came back `valid: false` under `profile: "peppol-bis-3"`. The official rule has
context `cbc:InvoiceTypeCode`, an element a UBL credit note does not have; the
rule that judges credit notes is `P0101`, and its list admits `381`. That is a
false positive on a document the authority accepts, which is the error class
this package works hardest to avoid.

### Migration notes

Everything here that changes behaviour changes it for `peppol-bis-3` users.

- **`PEPPOL-EN16931-P0100` no longer fires on credit notes.** If you suppressed
  it to ship credit notes over Peppol, delete the suppression. Documents that
  were `valid: false` for this reason alone are now `valid: true`.

- **`PEPPOL-EN16931-P0101` is new, and fatal.** It is the rule that *should*
  have been judging your credit notes: BT-3 must be one of `381`, `396`, `81`,
  `83` or `532`. A credit note carrying anything else was wrongly accepted
  before and is refused now.

- **`PEPPOL-EN16931-R002` is new, and a warning.** It fires on
  `noteSubjectCode` (BT-21) under `peppol-bis-3`. Warning and not fatal on
  purpose: the assertion under that id differs between the two syntaxes (UBL's
  is pure cardinality, CII's additionally forbids `ram:SubjectCode`), and
  `profile` names a CIUS, not a syntax. Making it fatal would reject a caller
  targeting UBL, which is the syntax every Peppol receiver must accept.

- **`generateCii` now accepts `peppol-bis-3`, and drops BT-21 when it does.**
  See below. If you were catching `UnsupportedCiiProfileError` for this profile,
  that path is now unreachable.

- **Three GLNs in the shipped fixtures changed value.** If you assert on fixture
  literals: `4098765000004` → `4098765000003`, `4098765000011` → `4098765000010`,
  `4011111000005` → `4011111000007`.

### Peppol BIS Billing 3.0 does have a CII binding, and we said it did not

`generateCii` refused `peppol-bis-3` with the reason "Peppol BIS Billing 3.0 is
a UBL-only CIUS". That reason was false. OpenPEPPOL ships
`rules/sch/PEPPOL-EN16931-CII.sch` (602 lines, 87 assertions) and a
`peppolbis-en16931-01-3.0-cii` build configuration, and the BIS guide describes
CII **D16B**, the version this package already emits, as *optional*: UBL is
mandatory for every receiver, CII is accepted by receivers who register for it
in the SMP. Optional is not absent, and the restriction was this library making
a commercial decision on the caller's behalf under cover of a technical claim.

- **Added:** `peppol-bis-3` to `CII_GENERATABLE_PROFILES`. The refusal message
  for `xrechnung-ubl`, the one genuinely UBL-bound profile name, was rewritten
  to stop repeating the false claim.

- **Changed:** under `peppol-bis-3` only, the CII generator omits BT-21
  (`ram:SubjectCode`). `PEPPOL-EN16931-R002` forbids the element outright, which
  its title ("No more than one note is allowed on document level") does not say
  and its test does; three committed fixtures were tripping a *cardinality*
  rule while carrying exactly one note. Dropping a business term the caller
  supplied is data loss, so it is paired with the `R002` finding above:
  `validateInput` tells you the rule before you ever generate, and the generator
  drops the element so the document is conformant. Every other CII profile keeps
  BT-21 untouched.

- **Fixed:** three of the four GLNs in the fixture data failed their GS1 mod-10
  check digit, and `PEPPOL-COMMON-R040` caught them. Eleven clean KoSIT runs
  never could: `R040` is one of the Peppol rules the XRechnung schematron does
  not carry. The new guard in `fixtures-gln.test.ts` deliberately does not assert
  the corrected literals (a transcription is what was wrong in the first place)
  but recomputes the check digit over every scheme-`0088` identifier reachable
  from the exported fixtures and from the generated XML.

### Verified against OpenPEPPOL's own artefacts

Peppol BIS Billing 3.0.20, ISO Schematron reference implementation, Saxon-HE
12.5, from a clean scratch directory. Full record and method in
`scripts/peppol-check.md`; the original findings are left intact and the rerun
is an appended addendum.

| | Before | After |
| --- | --- | --- |
| UBL documents accepted | 3 of 5 | **5 of 5** |
| CII documents accepted | not generatable | **5 of 5** |
| Total findings across all reports | 3 | **0** |

Rules fired: CEN 66–128 and Peppol 33–86 per UBL document, CEN 96–189 and Peppol
16–35 per CII document. The counts are quoted because a schematron that finds
nothing and one that never ran produce the same empty report. The negative
control is in the record too: the six `xrechnung-cii` fixtures through the same
compiled artefact in the same run produce 9 findings, so the empty report is a
verdict and not a silence.

Two things that run did **not** settle, both in the addendum. There is no XSD
leg for CII, because OpenPEPPOL ships no schemas and UN/CEFACT publishes no
pinnable D16B URL, so nothing in this repo XSD-validates a `peppol-bis-3` CII
document. And `PEPPOL-EN16931-CII.sch` @ v3.0.20 gives `P0100` the context
`ram:ExchangedDocument/ram:TypeCode`, an element that does not exist (it is
`rsm:ExchangedDocument`), so the rule never fires in the CII artefact: the clean
CII rows are not evidence that our type codes are right for Peppol CII, because
the authority did not look. This build is stricter than the artefact there, and
that was left alone rather than loosened to match a typo.

### The PDF/A-3 container is now read. It is still never built.

Every previous release said the container was neither read nor built. Half of
that changes here, deliberately, and the prose has been updated everywhere it
appeared.

- **Added:** `extractFacturX(bytes, limits?)` → `{ xml, attachmentName,
  warnings }`. It reads the embedded-file name tree and the `/AF` array,
  preferring `factur-x.xml`, `zugferd-invoice.xml` and `xrechnung.xml` in that
  order and accepting any other `.xml` attachment with a warning. `warnings`
  carries what was survivable but worth knowing: a non-standard attachment name,
  a missing or non-`Alternative` `/AFRelationship`, more than one XML
  attachment, an attachment that is not a `CrossIndustryInvoice`.

- **Zero dependencies still holds, including the decompressor.** Classic
  cross-reference tables, cross-reference streams, object streams, `/Prev`
  chains and `FlateDecode` with PNG predictors are all parsed here, and RFC 1951
  DEFLATE is implemented in this package instead of delegated to
  `DecompressionStream`. That API exists in Node 18+ and every modern browser
  and is asynchronous; using it would have made the one PDF entry point `async`
  and pushed a promise through every caller for what is pure CPU over a buffer
  already in memory. The hand-written inflater has no feature-detection hole and
  keeps the package callable from synchronous code.

- **Not implemented, and not planned: writing one.** The two directions are not
  symmetrical. Extraction either returns the attachment or throws; a
  half-conformant PDF/A-3 writer (fonts, colour profile, XMP metadata, a
  conformance claim a validator checks, `/AFRelationship`) would produce files
  that look like Factur-X and are not.

- **Hostile input is bounded and named.** Output size, compression ratio, object
  count, cross-reference chain length, name-tree depth and object nesting all
  have caps in `DEFAULT_PDF_LIMITS`, and object streams may not contain object
  streams. Failures are `PdfParseError`, `PdfSecurityError`,
  `PdfUnsupportedFilterError` or `FacturXNotFoundError`, each with a stable
  `code` and a byte offset where one is known; never a bare `TypeError` out of
  the parser. Tested against truncated files, garbage xrefs, a self-referential
  `/Prev`, a cyclic name tree, an 8 MiB flate bomb, a dangling embedded-file
  reference, unsupported and encrypting filters, random bytes, and every
  truncation of a valid file at 37-byte intervals.

The fixtures are real: three PDFs from FeRD's own ZUGFeRD 2.5.2 example package,
covering both cross-reference styles, with source URL, in-zip path and sha256
recorded in `fixtures/facturx/README.md`. FNFE-MPE's example package could not
be obtained, because the public pages link schemas and annexes but no example
archive, and that is recorded there rather than papered over with an unofficial
mirror.

### CI reports: SARIF 2.1.0 and JUnit XML

- **Added:** `toSarif(findings, provenance)` returns a SARIF 2.1.0 log object,
  and `toJunitXml(findings, provenance, options?)` returns a JUnit XML string.
  Rule id → `ruleId`, severity → `level`, XPath → a SARIF *logical* location
  (never a fabricated line number a UI would then underline), `docsUrl` →
  `helpUri`, engine and ruleset versions → `tool.driver` metadata.

- Both are **pure**. Every varying value, including the timestamp, arrives in
  `provenance`, so the same inputs produce byte-identical output and two reports
  can be diffed without a clock making every line change.

- The SARIF is validated in the test suite against the **normative OASIS
  schema**, checked in with its sha256, and the check is proved to have teeth by
  a negative control: five deliberately corrupted logs must be rejected. A
  schema test without one is indistinguishable from a validator that returns
  `true`.

- JUnit maps `fatal` → `<failure>`, and leaves `warning` and `information` as
  passing test cases with `<system-out>` unless you pass
  `{ warningsAsFailures: true }`. The default therefore agrees exactly with
  `ValidationResult.valid`: a warning is something the official validator raises
  and then accepts the document anyway, and turning a build red for one would
  misreport the regulator. **There is no official JUnit schema** — JUnit never
  specified the format — so the output is checked against the Jenkins xUnit
  plugin's `junit-10.xsd`, labelled as the de-facto artefact it is and not as a
  standard.

Tests: 1,282 → **1,356**.

## [0.6.0] — 2026-08-14

**A document total that is not there is now a finding.** Both readers populated
`declaredTotals` only for values that parsed as a number, and the input model
had nowhere to record the difference between "the caller did not supply this"
and "the document does not contain it". So a `PayableAmount` that was absent, an
empty `<cbc:TaxExclusiveAmount/>`, or a total written `12,34` was dropped, and
the rules that compare a declared total against the computed one (BR-CO-15,
BR-CO-16 and family) had nothing to compare. `validateInput` returned
`valid: true` with zero findings on a file KoSIT rejects.

**This is 0.6.0 and not 0.5.1 because it rejects documents 0.5.0 accepted.** Not
new strictness: the regulator rejected all of them all along, and we were the
ones being lenient about a figure nobody may omit.

### The gap, and what closes it

- **Added:** `DeclaredTotals.defects`, written by `parseUbl` and
  `parseCiiInvoice`, one entry per document total the file failed to state
  readably: which term it was (`BT-106`, `BT-109`, `BT-112`, `BT-115`, and
  `BT-107`/`BT-108` when present and unreadable), whether it was `absent`,
  `empty` or `unreadable`, the exact text where there was any, and the XPath it
  was read from or should have been at. Nothing else in the model changed.

- **Changed: `BR-12`, `BR-13`, `BR-14` and `BR-15` are real rules now.**
  They were documented as arithmetic invariants ("this library computes the
  totals, so the field cannot be absent"), which is true of an invoice you
  *build* and false of one you *read*. A parsed document missing the sum of line
  net amounts (BT-106), the total without VAT (BT-109), the total with VAT
  (BT-112) or the amount due for payment (BT-115) now fails the matching
  presence rule. Reachable rule ids: 265 → 270.

- **Added:** `ATW-DECLARED-TOTAL-NOT-A-NUMBER` (fatal) for a total that is
  *present* and unreadable: an empty element, `12,34`, `notanumber`. It carries
  the text it saw, and for a decimal comma it says why the XML cannot have one.
  It is an `ATW-` id and not a `BR-` id on purpose: KoSIT rejects these at
  XML Schema validation (`cvc-datatype-valid.1.2.1`), before a single business
  rule runs, so there is no official rule id to quote and inventing one would
  misrepresent the regulator. 294 → 295 distinct rule ids.

- **Changed:** an empty element where an amount belongs is also reported in
  `unmapped` now. `TreeReader.number` noted unreadable text and returned early
  on empty text, so an empty total appeared in neither the model nor the
  unmapped list, the one case where "nothing is dropped silently" was not
  true.

### KoSIT agreement, verified rather than assumed

Validator 1.6.2 with the XRechnung 3.0.2 configuration (2026-01-31), run on
2026-08-14 over twelve probe documents built from the committed fixtures, both
syntaxes. All twelve REJECT, and the citations are recorded in
`scripts/kosit-check.md`:

| Case | KoSIT | This release |
| --- | --- | --- |
| BT-106 absent (UBL and CII) | `[BR-12]` (+ BR-CO-10, BR-CO-13) | `BR-12` |
| BT-115 absent (CII) | `[BR-15]` (+ BR-CO-16) | `BR-15` |
| BT-115 absent (UBL) | XSD: `cac:LegalMonetaryTotal` incomplete | `BR-15` |
| Whole totals block absent (UBL) | XSD: invalid content | `BR-12`/`13`/`14`/`15` |
| Whole totals block absent (CII) | `[BR-CO-15]` only | `BR-12`/`13`/`14`/`15` |
| Empty element, `12,34`, `notanumber` (both) | XSD: `cvc-datatype-valid.1.2.1` | `ATW-DECLARED-TOTAL-NOT-A-NUMBER` |

Two cells where the citation differs and the verdict does not, both worth
knowing. UBL's XSD makes `cac:LegalMonetaryTotal` and `cbc:PayableAmount`
mandatory, so KoSIT stops at the schema and never reaches the rule. And the CII
schematron writes BR-12..15 with `//ram:SpecifiedTradeSettlementHeaderMonetary`
`Summation` as their context, so deleting that group deletes the context node
and the four assertions never evaluate; BR-CO-15 catches the document instead.
This build is not a schema validator, so where KoSIT's schema speaks, we cite
the EN 16931 rule the document actually breaks.

The eleven committed fixtures were re-run in the same session:
`Acceptable: 11  Rejected: 0`, unchanged.

### Hardening, from the review of this release

- **Fixed before shipping:** a hand-written `declaredTotals.defects` could
  throw a `TypeError` out of `validateInput` instead of producing findings:
  `[null]` reading `.state` off nothing, a non-array `{length: 2}` failing to
  iterate, an entry with no `xpath` failing on `.split("/")`. `InvoiceInput` is
  a public type and `POST /v1/validate` with a JSON body passes on what the
  caller posted, so that was a 500 from a validation endpoint. Both rules now
  read the array through one checked accessor. Malformed entries are **ignored**
  and not reported, because an unrecognised `state` has nothing true to say
  about it, and one policy for the whole field beats a rule id for a mistake no
  invoice can make. `field` is not trusted either: the business term comes from
  the key, so a hand-written `BT-999` cannot reach a message. A term listed
  twice is reported once, and quoted text is truncated at the rule as well as at
  the reader.
- **Fixed:** a CII document missing `ram:ApplicableHeaderTradeSettlement`
  entirely now reports the same four presence rules as one missing only the
  summation group inside it. The heavier omission must not be the quieter one.

### What did NOT change

- **The JSON input path.** Omitting `declaredTotals.payableAmount` on a
  hand-built `InvoiceInput` still means "compute it for me", still computes it,
  and still fires nothing. No defect is produced for a field a caller merely did
  not supply. BR-12..15 remain unreachable from any hand-built invoice; only a
  reader that has seen a document can tell the two cases apart.
- **Comparison of totals that ARE numbers.** A readable declared total is
  compared exactly as before: BR-CO-16 on a mismatch, silence on a match.
- **Prepaid (BT-113) and rounding (BT-114) amounts**, which live in the same
  block and are optional in both syntaxes: an unreadable one is still only an
  `unmapped` note. That is a narrower version of the same gap and it is named
  here rather than quietly widened.

### API-visible

The hosted API's XML path (`POST /v1/validate` with an XML content-type) and
the MCP tool `validate_invoice_xml` go through this engine and nothing else, so
a document in any of the states above changes from `valid: true` with no
findings to `valid: false` with the finding named here. `/docs` says so at the
XML section, and the "one thing a passing verdict does not prove" caveat on
attestwire.com/playground came off in the same change; the tests that pinned
it now assert the opposite.

## [0.5.0] — 2026-08-13

**Credit notes.** The package's largest functional gap is closed: UBL
`CreditNote` and CII type-code-381 documents are now generated, parsed and
validated end to end. Also in this release: two well-formedness holes in the
XML reader, both named by an external review and reproduced against the
published 0.4.0 build before being fixed.

**This is 0.5.0 and not 0.4.1 for the same reason 0.4.0 was not 0.3.1: it
rejects input 0.4.0 accepted** (the two reader fixes below), and it accepts
input 0.4.0 refused (credit notes, which previously raised
`ATW-CREDIT-NOTE-UNSUPPORTED`).

### Credit notes

- **Added: `invoiceTypeCode` is the whole API.** Set `"381"` on the same
  input you already build and `generateXRechnungUBL` emits a `ubl:CreditNote`
  (root, namespace, `cac:CreditNoteLine`/`cbc:CreditedQuantity`,
  `cbc:CreditNoteTypeCode`), while the CII generator emits `ram:TypeCode` 381
  into the unchanged `CrossIndustryInvoice` shape. That asymmetry is the two
  standards', not ours. No new entry points for the ordinary case; BT-3 is the
  discriminant in the regulation, so it is the discriminant here. Parsers
  detect the document from the root element (`parseUbl` is the new canonical
  name; `parseUblInvoice` remains as a permanent alias) and `validateInput`
  runs the full rule surface: EN 16931 binds the same rule ids to both
  document types, and the whole BR-*/BR-CO-*/BR-DE-* surface runs unchanged on
  the semantic model. Helpers: `isCreditNote(input)`, `documentKindOf(code)`.

- **Verified against KoSIT, not claimed.** Four new committed fixtures
  (`xrechnung-{ubl,cii}-credit-note{,-discount}.xml`) put the total at eleven,
  and the validator (1.6.2, XRechnung 3.0.2 configuration) reports
  `Acceptable: 11  Rejected: 0`, with the UBL credit notes routed by the
  validator's own scenario matching to its dedicated UBL-CreditNote schema.
  Probe documents recorded in `scripts/kosit-check.md` settled the contested
  bindings, including two deliberate rejections (`cbc:DueDate` is not in the
  CreditNote schema; `CreditNoteTypeCode` 380 fails BR-CL-01).

- **Changed:** `BR-CL-01` accepts the union of the invoice and credit-note
  halves of UNTDID 1001, matching the CII schematron literally; `BR-DE-17`'s
  message and XPath are document-aware. New advisories, none fatal:
  `ATW-CREDIT-NOTE-NEGATIVE-AMOUNTS` (warning: a credit note stating negative
  amounts mixes two legal idioms; KoSIT accepts both, so we advise and do not
  reject), `ATW-CREDIT-NOTE-DUE-DATE-UNBOUND` and
  `ATW-CREDIT-NOTE-PROJECT-REFERENCE-UNBOUND` (fields with no UBL CreditNote
  element to land in), and `ATW-CREDIT-NOTE-NO-PRECEDING-INVOICE`
  (information: BG-3 is how a credit note names the invoice it corrects, but
  no XRechnung rule requires it; BR-DE-26 fires on type 384 only, verified
  against schematron 2.5.0 before deciding not to invent the requirement).
  Removed: `ATW-CREDIT-NOTE-UNSUPPORTED`. Counts: 265 reachable, 294 total.

- **Out of scope, stated plainly:** self-billing workflows and the
  `SelfBilledInvoice`/`SelfBilledCreditNote` roots, `ubl:DebitNote`, and BT-11
  on a UBL credit note (the schema has no element for it). Most
  `TeachingError.xpath` values still read `/ubl:Invoice/…` on credit notes;
  the credit-note-specific rules name `/ubl:CreditNote`. Both limitations are
  in the README.

### Reading

Both reader fixes below came from an external review
(`STRATEGIC_ASSESSMENT.md` §2.4) and were knowingly left out of 0.4.0 as
lower-priority than the security and arithmetic defects that release carried.
Both documents are ill-formed under XML 1.0 and were parsed anyway, so nothing
that was *correct* stops working. But if you generate documents with a tool of
your own, a comment or an attribute list it emits may now be refused where it
previously went through. Both refusals are `XmlSyntaxError`, which the API
surfaces as HTTP 400 `xml_malformed`.

- **Fixed: an element could carry the same attribute twice.**
  `<r a="1" a="2"/>` parsed, both attributes landed in `attributes`, and `attr()`
  returned the first, so a document stating two different `@currencyID` or
  `@schemeID` values on one element was read by position and the losing value
  vanished from the invoice with nothing raised. XML 1.0 forbids it, and the
  duplicate is now detected by **expanded name** (namespace URI plus local name)
  rather than by the text as written: `p:x` and `q:x` with both prefixes bound to
  one URI are the same attribute written twice and are refused, while the same
  local name under two genuinely different namespaces is legal and still parses.
  The check runs after prefix resolution, which is the only point at which the
  element's namespace context is known. New code: `xml_duplicate_attribute`.

- **Fixed: a comment could contain `--`.** `<r><!-- bad -- comment --></r>`
  was accepted. `-->` is the only comment terminator there is, so a comment
  holding `--` has no single reading: a writer who meant it as text and a reader
  who takes it as the start of the terminator disagree about where the comment
  ends, and therefore about how much of the document is markup. A comment ending
  in a hyphen (`--->`) is refused on the same grounds. Single hyphens separated
  by other characters are ordinary text and are unaffected: `<!-- a- -b -->` and
  `<!-- BT-1 is the invoice number -->` both still parse. New code:
  `xml_bad_comment`.

## [0.4.0] — 2026-08-12

Security, correctness and rule-coverage fixes from a four-lens adversarial
review. Every defect below was reproduced before it was fixed, and most were put
to the KoSIT validator (1.6.2, XRechnung 3.0.2 configuration 2026-01-31) in both
syntaxes, comparing the rule ids it returns against the ones this build returns.

### ⚠ Migrating from 0.3.0 — read this first

**This is 0.4.0 and not 0.3.1 because it rejects input 0.3.0 accepted, and
because the default parser caps are 25× lower.** It was written up as a patch
and that was wrong: two of the three things below will change the answer your
code gets from an input it is already sending. Neither is a bug fix you can take
without looking.

**1. A document that parsed in 0.3.0 can now fail with `xml_too_large`.**
`maxCharacters` is 10,000,000 → **400,000**, `maxElements` 200,000 → **50,000**,
and there is a new `maxAttributes` of **256** per element. The case that will
find you is a base64-embedded attachment: base64 costs four characters per three
bytes, so an invoice carrying a PDF of about **300 kB** lands on 400,000
characters on its own and is refused. A thousand-line invoice with no attachment
is around 300 kB of XML and is unaffected; the largest fixture in this package is
under 10 kB.

All four caps are still overridable per call, but **do not raise
`maxCharacters` on Cloudflare Workers without measuring**. That is what the old
default was hiding: measured on Node 22, a *legal* document at the old 10M cap
retained about **81 MB of heap and about 306 MB of RSS**, against the **128 MB**
an isolate is allowed. A request like that was not rejected, it was **killed**:
no status code, no finding, no charge, nothing to catch. A 785 kB body already
retained about 47 MB. On a long-lived Node process with room to spare, raise it
deliberately and know the arithmetic; on Workers, the safer shape is to strip the
attachment before parsing.

**2. 0.3.0 emitted documents that are silently wrong, and no version of the
library will tell you which.** If you have priced anything per unit at more than
two decimals (per kilo, per kWh, per thousand impressions), **regenerate those
documents**. Nothing rejects them. They are simply wrong, in your customers'
hands. The second defect is worse than a plain rejection because it is
intermittent: the same 0.3.0 document shape passes at one invoice size and is
rejected at another. Both are detailed below.

**3. Input that validated before may now fail.** Every new finding is `fatal`,
so it lands in `result.errors` and turns `result.valid` to `false`. That
direction is the point. A validator that says yes where the portal says no is
worse than useless: it spends the caller's trust and then loses them the
invoice. Nobody is newly harmed by a new finding. Every input that starts failing
was already going to be rejected downstream, and now it is rejected a great deal
earlier and with a rule id and a fix attached.

**⚠ 0.3.0 is affected.** Three of these shipped in it and none is visible from
inside the library:

- **The unit price was rounded to two decimals** (BT-146, and BT-147/BT-148 with
  it). `quantity: 10000, unitPrice: 0.0345` emitted a price of `0.03` beside a
  correct line total of `345.00`, so the document read 10000 × 0.03 = 345.00 and
  the price a human reads was wrong by 71%. KoSIT *accepts* that document, since
  no EN 16931 rule ties BT-146 to BT-131, so it is silent corruption and not a
  rejection. Anyone on 0.3.0 with per-unit pricing carrying more than two
  decimals (per-kilo, per-kWh, per-thousand-impressions) has documents with a
  wrong price in them. Regenerate them.
- **The VAT rate was truncated while the VAT amount was computed from the full
  rate.** A rate of 16.665 emitted `RateApplicablePercent 16.66` (`toFixed`
  truncates, and half-up is 16.67, so it was wrong twice) against a
  `CalculatedAmount` computed at 16.665%. **KoSIT REJECTS: `[BR-CO-17,
  BR-S-09]`, both syntaxes** — but only once the base clears the rule's ±1
  tolerance, which happens above roughly 20,000, so a 0.3.0 document can be fine
  at one size and rejected at another.
- **A corrupt VAT breakdown or line total validated as `valid: true`.** A
  document stating a line net amount of 77.77 where its own lines compute 99.99,
  a VAT basis of 55.55 and a VAT amount of 11.11 (three fatal schematron
  violations) parsed and validated with **zero errors**. KoSIT REJECTS it with
  `[BR-CO-10, BR-CO-14, BR-S-08, PEPPOL-EN16931-R120]` in both syntaxes.

### Security

- **Fixed: an entity reference could resolve to an `Object.prototype`
  member and be substituted into the document.** `PREDEFINED[name]` was a lookup
  on an object literal, so `&constructor;` resolved to the `Object` constructor
  and was written into the invoice as the string
  `"function Object() { [native code] }"`. End to end: a minimal XRechnung UBL
  fixture with its invoice number replaced by `&constructor;` returned HTTP 200,
  `valid: true`, zero findings and a charged quota, carrying that text as BT-1.
  `&toString;`, `&valueOf;` and `&__proto__;` did the same, on both readers, and
  all four are short enough to pass the reference-length guard. The table is now
  null-prototype and the lookup is an own-property check, two independent
  guards. Any name that is not one of the five and not a numeric character
  reference reaches `xml_entity_forbidden`.

- **Fixed: parsing was quadratic in the number of sibling elements.** The
  `[n]` path index was computed by rescanning every preceding sibling. Measured:
  10k elements 177 ms, 20k 799 ms, 40k 3,777 ms, and
  `'<r>' + '<x/>'.repeat(199999) + '</r>'` (800 kB, under every cap then in
  force) took **125,600 ms** in `parseXml`. `maxElements` did not bound it,
  because the cap is checked inside the loop, so *refusing* a 200,001-element
  document cost 224 seconds. It is now a per-frame tally, O(1) per element, with
  byte-identical paths.

- **Fixed: the namespace map was copied per element that declared a
  prefix**, a second and independent amplifier. 20,000 `xmlns:` declarations on
  the root plus 6,000 children each declaring one, 536 kB, took **21,779 ms**,
  of which the path index accounted for about 50. The map is now chained with
  `Object.create` instead of copied, and the chain bottoms out at a
  null-prototype map, which also fixes `nsMap[prefix]` resolving `constructor`
  to a function instead of raising `xml_unbound_prefix`.

- **Changed: the default XML limits are much lower, and there is a new
  one.** `maxCharacters` 10,000,000 → **400,000**; `maxElements` 200,000 →
  **50,000**; new `maxAttributes`, **256** per element. Measured on Node 22, a
  legal document at the old size cap retained about 81 MB of heap and about
  306 MB of RSS, over the 128 MB a Cloudflare Workers isolate is allowed, so
  such a request was killed rather than rejected. A 785 kB body already retained
  about 47 MB. The docstring that claimed 10M characters was "far below anything
  that threatens a Node or Workers heap" said the opposite of the measurement and
  has been replaced with the bytes-per-element arithmetic. All four remain
  overridable per call. The largest fixture here is under 10 kB and a
  thousand-line invoice lands around 300 kB; raise `maxCharacters` deliberately
  if you parse documents carrying base64 attachments.

### Correctness of emitted documents

- **Fixed: BT-146, BT-147 and BT-148 are written at their own precision.**
  A new `formatPrice()` replaces `formatAmount()` on the three price terms, with
  two decimals as a floor and not a cap, up to eight. EN 16931 sets no
  BR-DEC rule on BT-146, as `rules-decimals.ts` says explicitly, because
  per-unit pricing legitimately needs more. Every committed fixture is
  byte-identical.

- **Fixed: BT-119 and BT-117 now come from one number.** The VAT rate is
  normalised to two decimals before `computeTotals` groups on it, and
  `formatNumber` rounds half-up through the same `toPrecision(15)`
  normalisation `round2` uses instead of calling `toFixed`, the exact trap
  `round2`'s own docblock warns about six lines above the function that fell
  into it. `16.665` now emits `Percent 16.67` against `TaxAmount 16670.00`, and
  KoSIT accepts it.

- **Fixed: a document-level allowance or charge no longer carries a rate
  the breakdown does not.** The line path zero-normalised the rate for
  categories Z/E/AE/K/G and the document path did not, so an allowance written
  `{ vatCategory: "E", vatRate: 19 }` emitted `19.00` against an `E @ 0.00`
  breakdown: one document contradicting itself, and a BR-E-06 violation. Both
  syntaxes.

### Rule coverage

- **Fixed: BR-CO-09 now matches the schematron, per syntax.** It folded
  case and stripped whitespace before the code-list lookup; the schematron does
  neither, in either syntax, and the two syntaxes do not agree with each other.
  `"de123456789"` was reported valid here and is rejected by KoSIT in **both**
  syntaxes. In the other direction, `"Q 123456789"` was reported fatal here and
  is *accepted* by KoSIT in UBL, whose `contains` needle is not space-wrapped
  and finds `"Q "` inside `"AQ "`. The two literal lists are not even the same
  list: UBL carries `SS` and not `AN`, CII carries `AN` and not `SS`. The rules
  are now implemented separately, and the `en16931` profile, emittable as
  either syntax, must satisfy both. Thirteen BT-31 values put to KoSIT in both
  syntaxes, twenty-six probes, all agreeing on the rule ids returned; the
  table is in `scripts/kosit-check.md`
  and mirrored in the README. Greece is unaffected: `EL` on BT-31 with `GR` on
  BT-40 is still accepted by both.

- **Fixed: declared line net amounts and declared VAT breakdowns are
  compared instead of discarded.** `DeclaredTotals` gains `lineNetAmounts`
  (BT-131 per line) and `subtotals` (BT-116, BT-117, BT-118, BT-119 per group),
  and both parsers populate them. They were recorded as `unmapped` "recomputed"
  notes and thrown away, so nothing ever compared them, which is why the
  corrupt document described above validated clean. `BR-CO-10`, `BR-CO-14`,
  `BR-{S,Z,E,AE,IC,G,O,AF,AG}-08`, `BR-CO-17` and `PEPPOL-EN16931-R120` now run
  against the stated figures, each with the schematron's own tolerance: a whole
  unit of currency for the `-08` family and BR-CO-17, 0.02 for R120, exact for
  BR-CO-10 and BR-CO-14. A first draft used ±0.02 for BR-CO-17 and reported a
  finding on a document KoSIT accepts; the probe caught it.

  Two consequences of running against the stated figures, both settled in this
  release. First, each rule id now yields **one finding per document**: the
  stated-versus-stated checks own `BR-CO-10` and `BR-CO-14`, and the older
  derived-value twins stand down when the document states its summands. A
  first cut reported `['BR-CO-14', 'BR-CO-14']` on a single corrupt BT-110,
  same id, two deltas. Second, a document whose stated line amounts agree with
  its stated BT-106 but whose per-line arithmetic is wrong no longer gets
  `BR-CO-10` under the plain `en16931` profile. That matches the schematron,
  which sums what the lines *state*: the per-line arithmetic is
  `PEPPOL-EN16931-R120`, a Peppol rule, and it still fires under
  `peppol-bis-3` and the XRechnung profiles. The `BR-{…}-08` family compares
  stated against stated for the same reason: a document whose lines each
  drift +0.02 inside R120's own slack is accepted by KoSIT, and now here too.

- **Fixed: BR-AE-02's seller half is enforced on every profile.** Only the
  buyer half was, so an `en16931` or `peppol-bis-3` invoice with reverse-charge
  lines and no seller tax identifier at all returned `valid: true` with zero
  errors. Only XRechnung caught it, via `BR-DE-16`, which is a different rule
  about a different thing. The seller half is in the EN 16931 schematron, not a
  CIUS, so it applies everywhere; it takes any seller `PartyTaxScheme`, so BT-32
  satisfies it, as does a tax representative's BT-63. KoSIT REJECTS the
  XRechnung form with `[BR-AE-02, BR-DE-16]` in both syntaxes, which is now
  exactly what this build returns.

- **Fixed: BT-110 no longer escapes validation when BT-6 equals BT-5.**
  BT-110 and BT-111 are one CII element twice over, told apart only by
  `@currencyID`. With the two currencies equal (legal, and not rare) the first
  one was claimed as BT-111, so `declared.taxAmount` was never set and BR-CO-14
  silently did not run. Position now decides the ambiguous case: the first
  `TaxTotalAmount` is BT-110, and only a later one can be BT-111. `@currencyID`
  still decides when the currencies genuinely differ. The same tiebreak was
  added to the UBL reader, which had a partial guard.

### Reading

- **Fixed: content nested inside a consumed leaf is no longer lost
  silently.** `leaf()` marked an element read and took its text, which is `""`
  for any element with children, and `sweep()` then skipped it, so
  `<ram:ID><x:real xmlns:x="urn:x">2026-000142</x:real></ram:ID>` produced
  `invoiceNumber === ""` with `x:real` reported nowhere. That is the one thing
  `xml-reader.ts` exists to prevent. Both the emptied container and its contents
  are now reported in `unmapped`.

  As a consequence, a clean fixture now leaves **nothing** unmapped, where it
  previously reported three "recomputed" entries. Code that asserted those
  entries exist will need updating.

### Documentation

- **Fixed: the reachable-rule count is 262, and is now derived rather than
  typed.** Of the 291 rule ids, 262 can be tripped by caller input and 29
  constrain the library's own computed arithmetic. The figure was published as
  254 for a few hours on the day of this release, because it was taken from the
  size of the battery in `src/rules-invariants.test.ts`, which fired only one
  member of the nine-member per-category `-08` family. Reachability is a
  property of the rule, not of the battery that happens to exercise it: all
  nine members were fired from caller input, one fixture each, when this was
  checked. Read the wrong way round, the number put "You cannot trip this rule"
  on eight rule pages describing rules a caller can trip.

  The number itself is no longer the guard. The battery now proves
  completeness: every rule id present in `src/` must be either fired by a
  fixture or named in `ARITHMETIC_INVARIANTS` with the reason no input reaches
  it, and a rule that is neither fails the suite by name. A literal that has
  been wrong twice (it read 248, then 251, then 254) is not a guard.

- **Changed:** the README no longer claims the build implements "every"
  expressible rule, or that the limitations list is complete. Four coverage gaps
  were found in two days and none of them had a row in that list beforehand.
  Nothing in this repository measures coverage against the schematron, so an
  absent row means "not yet noticed", not "does not exist".

### Also in this release

The three rule-coverage fixes below were made earlier on the same day.

- **Fixed: BR-CO-09 now checks the seller tax representative VAT
  identifier (BT-63).** The rule names three identifiers, BT-31, BT-63 and
  BT-48, and this build checked two. A representative VAT identifier with no
  ISO 3166-1 country prefix, such as `123456789`, was accepted. The schematron
  context is every `cac:PartyTaxScheme` whose tax scheme is `VAT`, wherever it
  sits in the document, and the generator writes one under
  `cac:TaxRepresentativeParty`.

  The gap was excused by a belief that the input model had no BG-11 group.
  That stopped being true in 0.2.0: `taxRepresentative` is in `types.ts`, and
  the BR-\*-02 family in `rules-allowance.ts` already read `BT-63` from it.

- **Fixed: BR-CL-14 now checks the seller tax representative country code
  (BT-69).** Found by sweeping for the same kind of mistake. The rule applies
  to every `cac:Country/cbc:IdentificationCode` in the document; the code
  checked the seller (BT-40), the buyer (BT-55) and the deliver-to address
  (BT-80), and a comment listed those three as if the list were complete. The
  representative's address is the fourth. `taxRepresentative.address.countryCode`
  has been in the model since 0.2.0, and BR-20 already reads it.

  `cac:OriginCountry/cbc:IdentificationCode` (BT-159) is still deliberately not
  here. The schematron gives it a template of its own at a higher priority, and
  that is BR-CL-15.

- **Fixed, and this is the one to read twice: BR-CO-09 now checks the VAT
  prefix against the country code list, instead of checking that it is two
  letters.** The test was `/^(EL|[A-Z]{2})/`. Any two capitals satisfied it, so
  `"ZZ123456789"` was reported as valid and is rejected by KoSIT under this
  same rule id.

  **This affects every caller, not only those using a tax representative.** It
  applies to all three identifiers: BT-31, BT-48 and BT-63. If a VAT
  identifier in your data carries a prefix that is not a real country code, you
  will now get a fatal `BR-CO-09` where you previously got `valid: true`. A
  common case is `"UK123456789"`: the United Kingdom is `GB` in ISO 3166-1 and
  `UK` is reserved and never assigned, so the message names that specifically.

  **Greece still works, in both directions.** BR-CO-09 and BR-CL-14 use
  deliberately different lists: BR-CO-09 admits `EL`, BR-CL-14 does not. So a
  Greek seller is correct with `vatId: "EL123456789"` and
  `address.countryCode: "GR"` at the same time, and stays correct, verified
  against KoSIT, which accepts that invoice in both syntaxes. The two lists are
  built separately on purpose and must not be merged.

- **Verified against the regulator, not against our own reasoning.** An invoice
  carrying an unprefixed BT-63 and an invalid BT-69 was put through the KoSIT
  validator (1.6.2, XRechnung 3.0.2 configuration 2026-01-31) in **both**
  syntaxes. It is rejected in each, under exactly these two rule ids and no
  others, which is now what `validateInput` reports for the same input.

  The same was done for the prefix change: a `ZZ`-prefixed invoice is rejected
  in both syntaxes under exactly `BR-CO-09`, and a Greek `EL`/`GR` invoice is
  accepted in both with zero findings, matching this build exactly, in all
  four cases. The two literal code lists in the schematron were also compared
  element by element against ours: BR-CL-14's is `COUNTRY_CODES` exactly (251
  codes) and BR-CO-09's is that set plus `EL` and nothing else (252).

- **Unchanged:** the seven committed fixtures. None carries a bad
  representative or a made-up VAT prefix, so the conformance record stands:
  re-run 2026-08-12, `Acceptable: 7  Rejected: 0`. This release changes which
  inputs `validateInput` rejects and does not change a byte of what the
  generators emit.

## [0.3.0] — 2026-08-11

Adds **CII**, in both directions, and with it the German and French markets
this library could not serve. ZUGFeRD and Factur-X are CII by construction, and
a real share of German senders use XRechnung CII rather than XRechnung UBL.
Until now `xrechnung-cii` and `facturx-en16931` threw on generation and a CII
file was refused on parse.

- **Added:** `generateCii(inv, options?)`. Emits a UN/CEFACT
  `rsm:CrossIndustryInvoice` (D16B) from the same `InvoiceInput` the UBL
  generator takes, for `xrechnung-cii`, `facturx-en16931` and `en16931`. The
  core profile is syntax-neutral, so you choose the syntax by choosing the
  function. Totals are computed by the same `computeTotals`, never echoed from
  caller input. `xrechnung-ubl` and `peppol-bis-3` throw
  `UnsupportedCiiProfileError`: Peppol BIS Billing 3.0 has no CII binding.

- **Added:** `parseCiiInvoice(xml, options?)`. Reads a `CrossIndustryInvoice`
  back into an `InvoiceInput`, returning the same
  `{ invoice, unmapped, customizationId, profileId }` shape as
  `parseUblInvoice`. It shares the one hardened XML reader in the package, and
  every one of its security limits, and resolves everything by namespace URI
  rather than by prefix.

- **Added:** four CII fixtures, and **the KoSIT run that judges them**. KoSIT's
  XRechnung 3.0.2 configuration has its own CII scenario (D16B XSD, EN 16931 CII
  schematron, XRechnung CII schematron), selected by BT-24. Run 2026-08-11 over
  all seven fixtures: `Acceptable: 7  Rejected: 0`, zero findings at any
  severity. `xrechnung-cii-extended.xml` exists specifically to put the payee,
  tax representative, direct debit, deliver-to, attachment, BT-111, tax point
  date and gross-price paths in front of the validator.

- **Fixed** before shipping: `CII-SR-461`, "only one TaxPointDate shall be
  present". BT-7 and BT-8 have no document-level element in CII, so the binding
  hangs them off a VAT breakdown group; the generator hung them off *every*
  group, which is invisible on a single-rate invoice and rejected on a two-rate
  one. Caught by KoSIT, not by the round trip. A round trip cannot catch it,
  because the parser reads back exactly what the generator wrote.

- **Known gap, found by the same run:** KoSIT's XRechnung schematron (UBL and
  CII alike) includes some `PEPPOL-EN16931-*` assertions, `R040` among them.
  This build gates its Peppol rules on `profile: "peppol-bis-3"`, so they do not
  run for an XRechnung input here. Not new, not CII-specific, now named; see
  `scripts/kosit-check.md`.

- **Unchanged: there is still no PDF.** Factur-X and ZUGFeRD are CII XML inside
  a PDF/A-3 container. `generateCii({ profile: "facturx-en16931" })` produces
  the **CII XML payload**. It does not build the container, does not attach the
  XML under the required name (`factur-x.xml`, or `xrechnung.xml` for the
  XRECHNUNG reference profile) and does not set `/AFRelationship = Alternative`,
  which Germany requires. Do not describe the output as a Factur-X or ZUGFeRD
  file.

- **Note:** Factur-X's EN 16931 profile and plain core EN 16931 state the same
  BT-24 (`urn:cen.eu:en16931:2017`), so `parseCiiInvoice` reads a
  `facturx-en16931` document back as `profile: "en16931"`. The rule set is
  identical and regeneration is byte-identical; if you need the distinction,
  keep it yourself.

- **Changed:** `UnsupportedProfileError` and the CII branch of
  `UnsupportedSyntaxError` no longer say a CII generator or reader "has not
  shipped yet". They now name `generateCii` and `parseCiiInvoice`.

- **Internal:** the `unmapped` bookkeeping shared by both readers moved to
  `src/xml-reader.ts`. No behaviour change; `UnmappedElement` is still exported
  from the package root.

- **Credit notes are still refused** in both syntaxes, by root element, by BT-3,
  and by `ATW-CREDIT-NOTE-UNSUPPORTED`.

Adds XML ingestion. Until now the library could only look at its own JSON input
model, so it could not answer the question most people arrive with: *my
customer's platform rejected this file — why?* It also could not serve the
French, Belgian and Dutch mandates at all, because those are **receiving**
mandates, and receiving means reading someone else's document.

- **Added:** `parseUblInvoice(xml, options?)`. Reads a UBL 2.1 `Invoice`
  document into an `InvoiceInput`, so the existing rules can run against a real
  file:

  ```ts
  const { invoice, unmapped } = parseUblInvoice(xmlString);
  const findings = validateInput(invoice);
  ```

  Returns `{ invoice, unmapped, customizationId, profileId }`. Namespaces are
  resolved by URI, not by prefix, and element order does not matter. The
  document's declared totals go into `declaredTotals`, so the `BR-CO-*` rules
  check the document's own arithmetic against ours.

- **Added:** `unmapped`, so nothing is dropped in silence. Every element that
  did not reach the invoice object is reported with its path, name, namespace
  and text. `kind: "unknown"` means there is no field for it and the content is
  gone from the model; `kind: "recomputed"` means the model derives the value
  from the lines (BT-131, BT-116, BT-117). For a document this package
  generated, `unmapped` holds nothing but `"recomputed"` entries, asserted per
  fixture.

- **Added:** round-trip tests over every committed fixture.
  `generateXRechnungUBL(parseUblInvoice(xml).invoice)` returns the identical
  document, and validates identically. This is the strongest correctness signal
  available for a mapper, and it costs one assertion per fixture.

- **Added:** `parseXml`, a hardened XML reader written for the UBL subset, with
  `attr`, `firstChild` and `childrenNamed` for walking the tree. It exists
  because this package has zero runtime dependencies and intends to keep them.
  Four defences, each tested:
  - any `<!DOCTYPE` or `<!ENTITY` in the document is refused, which is what
    stops **XXE** (external entities reading local files or making network
    requests) and the declaration half of **billion laughs**;
  - only the five predefined entities and numeric character references are
    decoded; an unknown entity is refused, never silently dropped;
  - a **depth cap** of 100 elements, against deeply nested documents;
  - a **size cap** of 10,000,000 characters and an **element cap** of 200,000,
    against memory exhaustion. All are in `DEFAULT_XML_LIMITS` and can be
    raised per call.

  It also refuses mixed content, unbound namespace prefixes and control
  characters XML 1.0 forbids, and it never acts on a processing instruction.

- **Added:** explicit refusals instead of a half-read invoice.
  `UnsupportedSyntaxError` for a CII document or a UBL `CreditNote`,
  `UnsupportedCreditNoteError` for a credit-note BT-3, `XmlSecurityError` for a
  limit, `XmlSyntaxError` for anything malformed. All extend `ParseError` and
  carry a stable `code`, matching the way generation already refuses.

- **Unchanged:** no rule was added, removed or altered; no generated document
  changed; `dependencies` is still empty. `parseUblInvoice` is a reader, **not**
  a schematron and **not** an authority: a file it parses, and that then passes
  `validateInput`, can still be rejected by KoSIT or by a receiving platform.
  The scope is UBL `Invoice` only: no CII, no Factur-X, no PDF, no credit
  notes. The package README lists what a real German portal file will hit that
  this does not yet handle.

## [0.2.1] — 2026-08-11

Documentation correctness only. No code, no rule, no output changes.

0.2.0 was published on 2026-08-10. The KoSIT conformance run happened on
2026-08-11, one day later, so the README inside the published 0.2.0 tarball
states, in bold, that the run "has not been performed". That was true when
written and could not be edited without republishing, while attestwire.com
correctly reported the fixtures passing. Two of our own artefacts contradicted
each other on the one claim we invite people to verify.

- **Fixed:** the README now records the actual result: validator 1.6.2,
  XRechnung configuration 3.0.2, three committed fixtures, `Acceptable: 3
  Rejected: 0`, zero findings at any severity. The scope caveat is unchanged:
  this is a conformance check on three documents, not a schematron parity suite.
- **Fixed:** removed the `zugferd` keyword from `package.json`. The only
  ZUGFeRD code in this package is a test asserting that a `zugferd-2.3` profile
  *throws*. Advertising a format the library refuses to emit is an overclaim,
  and npm keyword search is a discovery surface.
- **Added:** `src/readme-kosit-claim.test.ts`, a release gate that fails the
  build whenever `README.md` and `scripts/kosit-check.md` disagree about whether
  the KoSIT run happened, in either direction. A published tarball cannot be
  edited; this makes the contradiction impossible to ship again.

## [0.2.0] — 2026-08-10

Closes the gap between what the input model can say and what EN 16931 lets an
invoice say. 0.1.x could describe a simple invoice: lines, one or two VAT rates,
a payment instruction. It could not describe a discount, a surcharge, a
prepayment, a period, a payee, a corrected invoice that names what it corrects,
or an attachment, and every rule governing those groups was deferred because
there was no field to test. This release adds the groups and the rules together,
so nothing is modelled without being checked.

The rule set goes from 128 to **291 distinct rule ids**: 287 rules of the
regulation plus four `ATW-` library findings. Of the 291, 251 are reachable
from caller input; the other 40 constrain the library's own arithmetic (the
per-category `-01`/`-08`/`-09` families, nine categories now, so 27 of them,
`BR-12`..`BR-15`, `BR-45`/`BR-46`/`BR-48`, `BR-CO-17`, `BR-CO-18`,
`BR-DEC-19`/`-20`/`-23` and `PEPPOL-EN16931-R120`) and cannot be tripped by any
input, because totals are computed rather than echoed. That is what they are
for: they are the assertions that would catch a regression in `computeTotals`
before it reached a tax authority.

No breaking changes to the input model. Every group added here is optional, every
0.1.x input validates and generates identically, and both existing fixtures are
byte-identical to 0.1.1 output.

### Added

- **Document and line allowances and charges (BG-20/BG-21, BG-27/BG-28)** —
  `allowances` and `charges` on the invoice, `line.allowances` and
  `line.charges` on a line. Document level entries carry their own VAT category
  and rate and land in the BG-23 breakdown on their own account; line level
  entries have neither, because they modify BT-131 and inherit the VAT treatment
  of the line they sit on. Rules: `BR-31`, `BR-32`, `BR-33`, `BR-36`, `BR-37`,
  `BR-38`, `BR-CO-11`, `BR-CO-12`, `BR-CO-21`, `BR-CO-22`, `BR-DEC-01`,
  `BR-DEC-02`, `BR-DEC-05`, `BR-DEC-06`, `BR-DEC-10`, `BR-DEC-11` at document
  level; `BR-41`, `BR-42`, `BR-43`, `BR-44`, `BR-CO-23`, `BR-CO-24`,
  `BR-DEC-24`, `BR-DEC-25`, `BR-DEC-27`, `BR-DEC-28` at line level. Plus the
  `-03`/`-04` (seller and buyer identification) and `-06`/`-07` (rate) branches
  of all seven VAT category families, 28 rules, and `BR-O-13` / `BR-O-14`.

- **Parties and references** — `payee` (BG-10, `BR-17`), `taxRepresentative`
  (BG-11, `BR-18`/`BR-19`/`BR-20`/`BR-56`), `precedingInvoices` (BG-3, BT-25 and
  BT-26, `BR-55`), `supportingDocuments` (BG-24, `BR-52`) with either an embedded
  base64 attachment (BT-125) or an external URL (BT-124), `payment.card` (BG-18,
  `BR-51` on the PAN, a warning, because a caller who put a full card number in
  an invoice has a problem the invoice cannot fix by rejecting it) and
  `payment.directDebit` (BG-19, BT-89/BT-90/BT-91), item attributes (BG-32,
  `BR-54`), item identifier schemes (`BR-64`, `BR-65`), and `BR-50`: a credit
  transfer group must identify the account the money goes to.

  The plain reference fields too: BT-11 project, BT-12 contract, BT-14 sales
  order, BT-15 receiving advice, BT-16 despatch advice, BT-17 tender or lot,
  BT-18 invoiced object identifier with its BT-18-1 scheme and BT-128 at line
  level, BT-19 and BT-133 buyer accounting reference, BT-132 order line
  reference, BT-21 note subject code, BT-70/BT-71 deliver-to name and location
  identifier.

- **Periods** — `invoicingPeriod` (BG-14) and `line.period` (BG-26), with
  `BR-29`, `BR-30`, `BR-CO-19`, `BR-CO-20`, and `BR-CO-03`: BT-7 (tax point
  date) and BT-8 (period description code) state the same fact two ways, so an
  invoice may carry one or the other and not both.

- **The second currency and the amounts that were missing** —
  `vatAccountingCurrency` (BT-6) with `taxAmountInAccountingCurrency` (BT-111)
  under `BR-53`, `paidAmount` (BT-113), `roundingAmount` (BT-114), and
  `BR-DEC-15`/`-16`/`-17` over the three. `BR-28` (an item gross price must not
  be negative) joins them.

- **Item and party detail** — BT-29/BT-46 party `identifier` with its ISO 6523
  scheme, BT-30-1/BT-47-1 `legalRegistrationSchemeId`, BT-28/BT-45
  `tradingName`, BT-33 `additionalLegalInformation`; BT-155/BT-156 seller and
  buyer item identifiers, BT-157 `standardItemId`, BT-158 `itemClassifications`,
  BT-159 `originCountryCode`; BT-147/BT-148 `priceDiscount` and
  `grossUnitPrice`; BT-121 `vatExemptionReasonCodes`; a third address line.
  `declaredTotals` gains BT-107 and BT-108.

- **Every `BR-CL-*` rule in the reference schematron is now implemented** —
  `BR-CL-05`, `-06`, `-07`, `-08`, `-10`, `-11`, `-13`, `-15`, `-19`, `-20`,
  `-21`, `-22`, `-24` and `-26` join the nine from 0.2.0's first wave. The
  complete list is 01, 03, 04, 05, 06, 07, 08, 10, 11, 13, 14, 15, 16, 17, 18,
  19, 20, 21, 22, 23, 24, 25, 26, so 23 rules; there is no BR-CL-02, -09 or -12.

- **Nine more generated code lists** under `src/codelists/`: tax point date (3
  codes), object identifier scheme (818, UNTDID 1153), ISO 6523 ICD (243), item
  classification scheme (185, UNTDID 7143), allowance reason (19, UNCL 5189),
  charge reason (178, UNCL 7161), VATEX exemption reason (88, CEF), MIME type
  (6) and note subject (383, UNCL 4451). `scripts/build-codelists.mjs` now also
  fetches `EN16931-UBL-model.sch`, because BR-CL-08's list lives there and not
  in the codes file: UBL has no element for BT-21, so the note subject
  code is asserted inside the model rules. The script asserts that `BR-CL-11`,
  `BR-CL-21` and `BR-CL-26` carry a byte-identical ISO 6523 literal to
  `BR-CL-10` before exporting one shared array for all four; if the schematron
  ever lets them drift, the build fails rather than silently picking one.

- **XRechnung CIUS** — `BR-DE-20`, `BR-DE-22`, `BR-DE-23-b`, `BR-DE-24-b`,
  `BR-DE-25-b`, `BR-DE-30`, `BR-DE-31`, `BR-DE-TMP-32`.

- **`PEPPOL-EN16931-F001` and `PEPPOL-EN16931-P0110`**, both added by the
  adversarial pass over the finished rule set. F001 checks that every date term
  is a real calendar day; P0110 pins `VATEX-EU-I` to category `E`. Both had been
  recorded as deliberately absent, and in both cases the recorded reason was
  wrong; see **Fixed**.

- **`Severity` gains `"information"`**, the third flag KoSIT's schematron uses,
  and `ValidationResult` gains an `information` array to carry it. It is
  deliberately kept out of `warnings`: a caller who fails a build on a non-empty
  `warnings` array should not be stopped by a finding the official validator
  raises and then accepts. `BR-DE-TMP-32` is the first rule to use it.

- **Generation** — `cac:AllowanceCharge` at document and line level with a
  literal `true`/`false` `ChargeIndicator`; `cac:PayeeParty`;
  `cac:TaxRepresentativeParty`; `cac:BillingReference`; `cac:InvoicePeriod` at
  both levels; `cbc:TaxCurrencyCode` and a second `cac:TaxTotal` carrying BT-111;
  `cbc:AccountingCost` at both levels; `cac:ProjectReference`,
  `cac:ContractDocumentReference`, `cac:DespatchDocumentReference`,
  `cac:ReceiptDocumentReference`, `cac:OriginatorDocumentReference`,
  `cac:OrderReference/cbc:SalesOrderID` and `cac:OrderLineReference`;
  `cac:AdditionalDocumentReference` for BT-18 (`DocumentTypeCode` 130) and for
  BG-24, including an embedded base64 attachment with `@mimeCode` and
  `@filename`; item identifiers, `cac:OriginCountry`,
  `cac:CommodityClassification`, `cac:AdditionalItemProperty`; `cac:CardAccount`
  and `cac:PaymentMandate`; a price allowance on `cac:Price` for BT-147/BT-148;
  `cbc:AllowanceTotalAmount`, `cbc:ChargeTotalAmount`, `cbc:PrepaidAmount` and
  `cbc:PayableRoundingAmount`.

  BT-90, the SEPA creditor identifier, is emitted as the *seller's*
  `cac:PartyIdentification/cbc:ID` with `schemeID="SEPA"` and not anywhere
  near the mandate. That is where EN 16931's UBL binding puts it and where
  BR-DE-30 looks for it.

  Element order was taken from `UBL-Invoice-2.1.xsd` and
  `UBL-CommonAggregateComponents-2.1.xsd`, and **all three fixtures validate
  against the UBL 2.1 XSD** (`xmllint --schema`). Sequence order is part of
  schema validity in UBL, and a new element in the wrong slot fails the XSD
  before any schematron sees it.

- **A third fixture — `fixtures/xrechnung-ubl-discount.xml`**, from
  `discountedXRechnung`: a German Schlussrechnung with a line allowance, a
  document allowance and a document charge in the 19% group, two VAT rates, an
  invoicing period instead of a delivery date, a reference to the
  Abschlagsrechnung it settles, a prepayment, and a rounding amount that takes
  the payable figure to a whole euro. This is the case the audit said the model
  could not express. Its arithmetic: BT-106 1 869.80, BT-107 53.10, BT-108
  24.90, BT-109 1 841.60; breakdown S 19% on 1 741.80 → 330.94 and S 7% on 99.80
  → 6.99; BT-110 337.93, BT-112 2 179.53, BT-113 500.00, BT-114 0.47, BT-115
  1 680.00.

- **The Peppol BIS Billing 3.0 rule tail** — `src/rules-peppol.ts`, 36 rule ids,
  every one of them gated on `profile === "peppol-bis-3"` and every message
  saying so. Peppol is a CIUS *and* a network, and the rules divide along that
  line. Half narrow EN 16931 the way XRechnung does: `R003` (a buyer reference
  or an order reference must be present, because the document is being
  delivered straight into an accounts-payable system that has to match it
  against something), `R005` (a VAT accounting currency that equals the invoice
  currency states a situation and then contradicts it), `R041`/`R042` (a
  percentage and a base amount travel together, in both directions, so that
  `R040` can check the multiplication), `R040` itself, `R046` (BT-146 =
  BT-148 − BT-147, with no tolerance at all), `R055` (BT-110 and BT-111 share
  an operational sign: an exchange rate scales a number, it never flips it),
  `R061` (a direct debit names its mandate), `R110`/`R111` (a line period sits
  inside the document period, which is the one rule in the set that catches
  double billing), `R120` and `R121`.

  The other half exist because an access point is about to route on a
  participant identifier. `PEPPOL-EN16931-CL008` is the scheme list, **not the
  same list as `BR-CL-25`**, which is the surprise: `BR-CL-25` is the CEF
  Electronic Address Scheme *register*, `CL008` is the subset the network
  resolves, and a code in the first and not the second gives you a document
  that passes every validator you can run locally and is refused at the edge.
  `PEPPOL-COMMON-R040` .. `R050`, `R052` and `R053` are the thirteen national
  identifier checks behind it: GLN mod-10, the Norwegian modulus-11, the
  Danish CVR and its two secondary spellings, the Belgian modulus-97, the
  Swedish Luhn, the Australian modulus-89, the Italian Codice Fiscale and
  Partita IVA in both their party and endpoint scheme spellings. These catch
  the transposed digit that EN 16931, XRechnung and your own test suite all
  wave through. Severities are the schematron's own, not levelled: the Italian
  and secondary Danish schemes are `warning`, the rest `fatal`.

  Plus the process rules `P0100` (billing process 01 admits 26 of the UNTDID
  1001 codes, a *different* narrowing from `BR-CL-01` and from XRechnung's
  `BR-DE-17`, so passing one says nothing about the others) and `P0112` (type
  codes 326 and 384 are confined to domestic German exchanges), and the seven
  `P0104`..`P0111` pairs, where a VATEX code whose meaning *is* a category
  (`VATEX-EU-AE` means reverse charge) must sit on that category.

- **`PEPPOL-EN16931-CL007`, and the reason it is not a duplicate.** Peppol keeps
  its own copy of ISO 4217, and as of this ref the two lists have drifted: Peppol
  still admits `ANG` and `BGN`, which the CEN list has retired, and does not yet
  admit `XCG`, which the CEN list has added. So a Peppol invoice in `XCG` passes
  `BR-CL-04` and fails `CL007`, and one in `BGN` does the reverse. Both lists
  ship (`PEPPOL_CURRENCY_CODES` alongside `CURRENCY_CODES`) and both rules are
  implemented. `scripts/build-peppol.mjs` found this: it asserts that the five
  Peppol code-list rules this package does *not* re-implement (`CL001`, `CL002`,
  `CL003`, `CL006`, `CL007`) still carry byte-identical literals to the CEN
  lists already generated, and it failed the build on `CL007` instead of
  letting the divergence ship silently. The other four still mirror, and the
  script will fail again the day one of them stops.

- **`scripts/build-peppol.mjs`** — fetches `PEPPOL-EN16931-UBL.sch`, emits
  `src/codelists/peppol.ts` (the 94-code participant scheme list and the
  179-code currency list), verifies the four mirrored lists above, and **fails
  the build if the schematron carries a `PEPPOL-EN16931-R*` or
  `PEPPOL-COMMON-R*` id this package has never triaged**. A new Peppol rule can
  no longer arrive unnoticed; it has to be implemented or explicitly deferred.

- **VAT categories `L` (IGIC, Canary Islands) and `M` (IPSI, Ceuta and
  Melilla)**, with their full `BR-AF-01`..`BR-AF-10` and `BR-AG-01`..`BR-AG-10`
  families, 20 rules. The reference schematron defines both at exactly the
  level it defines `BR-S-*`, so the assessment was straightforward: they are
  real, and the per-category machinery generalised to them with a table entry
  each. Two things about them are not like `S`, and both are traps:

  - **The rule id does not follow the category code.** `L` → `BR-AF-*`,
    `M` → `BR-AG-*`, alongside the `K` → `BR-IC-*` case that was already there.
    `CATEGORY_RULE_INFIX` in `rule-kit.ts` is now the only place a rule id is
    derived from a category, and it says so.
  - **The rate may be exactly zero.** `BR-AF-05` and `BR-AG-05` read "shall be 0
    (zero) or greater than zero", where `BR-S-05` demands strictly greater:
    IGIC has a genuine 0% band. What they do not admit is an *absent* rate: a
    missing rate and a rate of zero are different claims about a tax that is
    actually levied.

  IGIC and IPSI are not VAT. They are separate indirect taxes that apply because
  the Canary Islands, Ceuta and Melilla sit outside the EU VAT area, so an
  invoice using `S` for a Canarian supply claims to have charged a tax that does
  not exist there. `BR-AF-10`/`BR-AG-10` forbid an exemption reason on both, for
  the same reason `BR-S-10` does: nothing is exempt.

- **Tests — 783, up from 605**, in 14 files. Two are new:
  `rules-peppol.test.ts` (134) and `rules-regional.test.ts` (42). Every Peppol
  rule is asserted twice, that it fires on `peppol-bis-3` and that it stays
  silent on `xrechnung-ubl` given byte-identical data, because a Peppol rule
  firing on the wrong profile is an over-rejection that makes the caller
  "correct" a document which was already right for its target. The invariant
  battery grew by 36 cases and now holds all 251 reachable rule ids to the full
  `TeachingError` contract; a new assertion pins down that no `PEPPOL-` id
  appears outside the Peppol profile except `R010`/`R020`, and that where they
  do appear they carry `warning` rather than the `fatal` they carry on Peppol.

### Fixed

The entries below the horizontal rule were found during 0.2.0 development. The
ones above it were found by a fourth, adversarial pass over the finished rule
set, re-reading every family clause-by-clause against the official schematron
(CEF `EN16931-model.sch` + the UBL binding, KoSIT XRechnung 3.0.2, OpenPEPPOL
3.0.20) rather than against the prose of the rules. Every defect in that pass
shares one shape: the code matched a *plausible paraphrase* of the rule and not
its executable test. Three of them let invalid documents through, two rejected
valid ones, and one crashed.

- **`validateInput` threw a `TypeError` instead of returning findings when
  `lines` was missing.** `usesCategory` read `inv.lines.some(...)` unguarded, so
  `validateInput({})`, `lines: null` and `lines: "x"` all crashed out of the
  rule run before a single finding was produced. `lines` is required by the
  type, but `validateInput` exists precisely for payloads a type checker never
  saw: a JSON body off an HTTP request is the likeliest input this package
  gets, and a missing `lines` is the likeliest thing wrong with it. That is the
  one case where the package's whole proposition, a teaching error instead of a
  stack trace, was reversed. All line access now goes through a `linesOf()`
  normaliser, and BR-16 reports the problem as it always should have.

- **Impossible calendar dates validated clean and produced schema-invalid XML.**
  BT-2 was matched against a shape regex, `^\d{4}-\d{2}-\d{2}$`, which
  `"2026-02-30"`, `"2026-13-01"` and `"2025-02-29"` all satisfy. BT-9, BT-7,
  BT-72, BT-26 and the line periods BT-134/BT-135 had no format rule at all, so
  `"not-a-date"` in `dueDate` passed too. UBL types every one of these elements
  `xs:date`: the value was written straight through and the emitted document
  failed XSD validation (confirmed with `xmllint` against UBL-Invoice-2.1.xsd),
  which is the one failure a library promising "JSON in, compliant XML out" must
  never cause. Every date term is now checked against the calendar, reported as
  `PEPPOL-EN16931-F001` on the Peppol profile, where the rule is stated
  explicitly and is fatal, and as `ATW-DATE-NOT-A-CALENDAR-DATE` elsewhere,
  since core EN 16931 delegates it to the schema and there is no `BR-*` to cite.

- **`BR-O-11` and `BR-O-12` missed category O entirely when it arrived on a
  document level allowance or charge.** Both official tests are gated on the
  *breakdown* containing an `O` group — `exists(cac:TaxTotal/cac:TaxSubtotal/
  cac:TaxCategory/cbc:ID = 'O')` — not on a line carrying BT-151 = `O`. Since
  0.2.0 gave BG-20 and BG-21 their own VAT category, an allowance in category O
  beside standard-rated lines produces exactly that breakdown, and the reference
  validator rejects it with two fatals. We returned a completely clean result.
  Both rules now gate on `usesCategoryAnywhere`; BR-O-12 additionally stays
  silent when no invoice line is the offender, since it is a rule about lines.

- **`ATW-VAT-CATEGORY-UNSUPPORTED` had the same hole, reopened by this
  release.** The rule was written to stop an unmodelled `"B"` reaching the XML
  unchecked, but it read BT-151 only. Giving BG-20/BG-21 their own category
  meant a `"B"` allowance validated clean and was emitted as a `B` breakdown
  group, the exact scenario the rule exists to prevent. It now checks BT-95 and
  BT-102 as well as BT-151.

- **`BR-DE-16` rejected invoices sold through a fiscal representative.** The
  official test ends `or (cac:TaxRepresentativeParty, $BT-31orBT-32Path)`: BG-11
  satisfies the rule on its own. A seller trading through a tax representative
  legitimately has neither BT-31 nor BT-32, and we refused the document outright.
  Our own message already said BG-11 was an alternative; the code did not
  implement it. The same rule was also armed by BT-151 only, where the official
  trigger is `$BT-95 or $BT-102 or $BT-151`, so a document whose lines were all
  category O but whose freight charge was standard-rated passed us and was
  rejected by the portal. Both clauses now match.

- **`BR-DE-26` demanded BT-25 where KoSIT asks only for the group.** The official
  test is `cac:BillingReference/cac:InvoiceDocumentReference`, the element and
  not its content, and our generator writes that element for every entry in
  `precedingInvoices`. Requiring a non-blank `invoiceNumber` raised a warning
  against a document the reference validator accepts. The blank number is BR-55's
  business, and BR-55 is fatal, so nothing is let through by the correction.

- **`BR-DE-TMP-32` fired on a document with no lines, and stayed silent on an
  empty period.** The official test is `every $line in (cac:InvoiceLine)
  satisfies $line/cac:InvoicePeriod`, and XPath's `every` over an empty sequence
  is vacuously *true*; a `lines.length > 0 &&` guard turned that into a
  failure, adding a wrong finding on top of the BR-16 that already rejects such
  a document. In the other direction, the rule tested `if (inv.invoicingPeriod)`
  by object identity, so `invoicingPeriod: {}` satisfied it while the generator,
  which builds the element with a helper that drops it when every child is
  empty, wrote no `cac:InvoicePeriod` at all, producing precisely the document
  the rule is about. Both now mirror what is actually emitted.

- **`PEPPOL-EN16931-P0110` was omitted on an inverted premise.** The code
  documented its absence by claiming the rule "appears in the CII binding and
  not the UBL one". It is the other way round: P0110 is in
  `PEPPOL-EN16931-UBL.sch` at `flag="fatal"` and is not in the CII binding at
  all. So `VATEX-EU-I` with a category other than `E` passed us and is rejected
  by the Peppol validator, and the comment was the reason nobody re-checked
  across three waves. Implemented, and the comment now records what actually
  happened.

- **The IBAN MOD-97 upper-cased the whole string; the official expression
  upper-cases only the country code.** KoSIT computes `concat(substring(s,5),
  upper-case(substring(s,1,2)), substring(s,3,2))` and feeds the BBAN to
  `string-to-codepoints` exactly as written, so a lowercase BBAN letter maps to
  42…67 instead of 10…35 and the checksum fails. We accepted
  `"NL91abna0417164300"` and `"GB82wesT12345698765432"`, which the reference
  validator rejects, and the shape regex admits a mixed-case BBAN so the path
  was reachable. ISO 13616 defines the IBAN in upper case: a lowercase one is
  not a formatting preference, it is a different string. Verified against 13
  real IBANs including the 31-character Maltese and Seychelles forms.

- **`BR-DE-28` implemented the rule's German prose rather than its regex.** The
  executable test is `$XR-EMAIL-REGEX` = `^[^@\s]+@([^@.\s]+\.)+[^@.\s]+$`. The
  hand-coded version diverged in both directions: it rejected `"a@b.de"` and
  `"ab.@example.de"` (the "at least two characters either side" and "no trailing
  dot" clauses exist only in the message text) and accepted `"user@localhost"`
  and `"user@example..de"` (the regex requires at least one dot-terminated,
  non-empty domain label). The regex is now transcribed verbatim.

- **A whitespace-only `payment.iban` made the generator and the rules
  disagree.** `BR-DE-24-b`/`BR-DE-25-b` test BG-17's presence with `blank()`,
  but the generator gated on bare truthiness, so `iban: "   "` emitted an empty
  `cac:PayeeFinancialAccount` that the rules could not see, and a card or
  direct-debit invoice we validated clean carried the very group those rules
  forbid. The generator is now blank-aware, matching the definition of "present"
  used everywhere else.

- **The Peppol allowance/charge rules named the wrong business terms.** One
  rule body serves BG-20, BG-21, BG-27 and BG-28, and the four name their
  amount, base amount and percentage with twelve different BT ids. `R040`,
  `R041` and `R042` hard-coded the BG-20 triple for all four, so a finding
  against a line charge was reported against BT-93/BT-94, terms belonging to a
  document level allowance, while its `xpath` correctly pointed at
  `cac:InvoiceLine/cac:AllowanceCharge`. The two fields contradicted each other.
  The triple is now carried per entry.

- **The `-b` payment rules named the wrong business term.** `BR-DE-23-b` is a
  finding about BG-18 or BG-19 being present, and was reported against BG-17,
  the group the payment means code *allows*. The `xpath` correctly pointed at
  the offender, so the two fields contradicted each other. `field` is now
  derived from the groups actually found.

- **`BR-CO-17`'s fix text blamed the library for the caller's VAT rate.** The
  rule's first branch is `round(BT-119) = 0` using XPath's round-to-nearest-
  integer, so any rate below 0.5% demands a tax amount that also rounds to zero,
  which a genuine 0.4% rate on a large base cannot satisfy. This is a defect in
  the reference schematron, faithfully reproduced, but the fix told the user to
  file a bug against us and offered nothing actionable. It now explains the trap
  and gives the caller something to do about it.

- **`BR-DEC-15`'s fix text contradicted the generator.** It said the library
  "does not round it for you" for BT-111, while the generator writes every amount
  through `formatAmount`, which rounds half-up to two decimals. The advice, fix
  the figure at source, because which rounding is correct is a tax question, is
  unchanged and still right; the claim about what the code does is now accurate.

---

- **Nine `fix`/`example` texts gave advice that was wrong, or that this
  library's own rules reject.** No fix text named a non-existent field this
  round; the recurring defect had moved. What a full sweep of all 509 fix and
  example strings found instead was `example:` strings left un-templated beside
  a `fix:` that was templated, so the two contradicted each other:
  `BR-S-10`/`BR-Z-10`/`BR-AF-10`/`BR-AG-10` told the caller to *remove* an
  exemption reason and then demonstrated *adding* one, for the wrong category;
  `BR-CL-07` showed the document-level field name on the line-level path;
  `BR-CL-22` was hardcoded to category `AE`, and for S/Z/L/M told the caller to
  set a VATEX code that `BR-S-10` and its siblings then forbid, two of our own
  rules giving opposite advice on one payload. `BR-AF-05`/`BR-AG-05` described
  the Canary Islands and the IGIC band table for category M, which is IPSI in
  Ceuta and Melilla and uses neither. `BR-DE-24-a`/`BR-DE-24-b` offered 12- and
  16-character card numbers that our own `BR-51` rejects at 10.
  `PEPPOL-EN16931-R046` recommended a negative unit price ("Set
  lines[0].unitPrice to -98") that `BR-27` rejects outright. `BR-DE-17` offered
  `"381"` without the caveat that this build refuses it. `BR-09`/`BR-11` led
  with `"EL"` for Greece, which fails our own `BR-CL-14`. `BR-DE-1` called
  UNTDID 4461 code 57 "standing order" instead of "standing agreement". All
  corrected, and every quoted code literal across the whole rule set was
  machine-checked against the codelist that would validate it.

- **The README Quickstart did not compile.** `as const` made `lines` a readonly
  tuple, which is not assignable to `InvoiceInput["lines"]`, so the package's
  first code sample produced two errors under `tsc --strict`, at both
  `validateInput` and `generateXRechnungUBL`. It now uses `satisfies
  InvoiceInput`, verified against the built `dist/`.

- **`package.json` declared `0.1.1`** while the README and this changelog
  described 0.2.0 throughout.

- **A line with VAT category `"B"` validated completely clean.** `B` (split
  payment, Italy) is on the BR-CL-17/BR-CL-18 code list, so the code-list rules
  passed it; it was absent from the `VatCategory` union, so no per-category
  family claimed it either. Between the two, a JavaScript caller, or any JSON
  payload arriving over HTTP where TypeScript's union is not enforced, could
  set `"B"` and receive an empty `ValidationResult`, then generate a document
  with a `B` breakdown group that nothing in this package had checked and that
  Italy's own rules would have had a great deal to say about. Split payment
  means the buyer pays the VAT directly to the Agenzia delle Entrate, so the
  invoice states VAT the seller will never receive; getting it wrong sends money
  to the wrong party. It is now a fatal `ATW-VAT-CATEGORY-UNSUPPORTED` finding.
  The same shape of gap for `L` and `M` is closed by implementing them.

- **`BR-DE-17` was fatal; KoSIT flags it `warning`.** The German text says
  "sollen", not "müssen", and the reference schematron carries `flag="warning"`.
  0.1.x therefore rejected documents the official validator accepts, an
  over-rejection, which for a compliance engine is as serious as a miss: the
  caller changes a correct invoice to satisfy a rule that was never binding. It
  is a warning now, with a message that explains what the eight listed type
  codes actually buy you. `BR-DE-26` was already correct.
- **`BR-IC-02` and `BR-G-02` accepted the seller tax registration identifier
  (BT-32).** Both rules admit only the seller's VAT identifier (BT-31) or the
  tax representative's (BT-63). BT-32 satisfies `BR-S-02`, `BR-Z-02`, `BR-E-02`
  and `BR-AE-02`, and not those two, because an intra-community supply and an
  export are zero-rated on the strength of a VAT identification number and a
  Steuernummer is not one. A German seller with a Steuernummer and no USt-IdNr.
  passed here and was rejected by the regulator's own validator.
- **Fix texts named paths the model did not have.** `BR-27` told the reader that
  line allowances were not implemented; `BR-DE-26` told them to put the preceding
  invoice number in a free-text note; `BR-DE-24-a` and `BR-DE-25-a` said the
  library could not emit BG-18 or BG-19. All four are implemented in this
  release, and each fix now names the field to set.
- **`posOf` in the generator test suite matched a prefix.** `cbc:TaxExemptionReason`
  and `cbc:TaxExemptionReasonCode` reported the same position, so any ordering
  assertion over such a pair was a tautology that would have passed whatever the
  generator emitted. The match is anchored now; the pre-existing assertions still
  hold.

### Changed

- The `"information"` severity is additive, but a consumer that allow-lists
  severities (`['fatal', 'warning']` in a switch or a filter) needs a third
  entry, or it will drop findings it used never to receive.
- `BT-131` is now quantity × (net price / base quantity) − Σ line allowances +
  Σ line charges, and the BG-23 taxable amount per (category, rate) group nets
  document allowances out and document charges in. `BT-107` = Σ BT-92,
  `BT-108` = Σ BT-99, `BT-109` = BT-106 − BT-107 + BT-108, and
  `BT-115` = BT-112 − BT-113 + BT-114. BT-107 and BT-108 stay separate sums and
  do not net against each other even though the breakdown nets them; that
  asymmetry is the standard's, and it is deliberate. The two totals are
  disclosures, the breakdown is the tax base.
- `InvoiceTotals` gains `allowanceTotalAmount`, `chargeTotalAmount`,
  `paidAmount` and `roundingAmount`; `TaxSubtotal` gains `exemptionReasonCode`.
- **`VatCategory` gains `"L"` and `"M"`.** Additive for anyone passing a value
  in, but a `switch` or `Record<VatCategory, …>` that enumerates the seven old
  codes will now fail to compile until the two new ones are handled, which is
  the point: `ALL_CATEGORIES`, `CATEGORY_NAMES` and `CATEGORY_RULE_INFIX` are
  exhaustive records, so the compiler names every site that has to be updated
  instead of letting one silently fall through to a default branch.
  `REASON_FORBIDDEN_CATEGORIES` is now exported from `totals.ts` and consumed by
  `rules-vat.ts`, so the function that drops an exemption reason and the rule
  that reports it dropped cannot disagree.
- Bundle: `dist` is **121.8 kB gzipped**, 477.4 kB raw (`cat dist/**/*.js`),
  up from 98.7 kB / 387 kB at the end of wave B. The Peppol rule family and its
  two code lists are the whole of the delta. The npm tarball is 171.8 kB across
  77 files. `tsc --removeComments` produces 387.5 kB raw, so roughly 90 kB of
  the shipped source is prose, deliberately, since the rule files are where the
  reasoning lives.

### Not verified in this release

**The KoSIT conformance check has not been run for 0.2.0**: the build machine has
no Java runtime (`java -version` fails), and the validator is a Java program.
The XSD validation that *was* run proves element order and schema validity, and
says nothing about the schematron, which is where every EN 16931 and XRechnung
rule lives. Before publishing, run from `packages/en16931`:

```bash
./scripts/kosit-check.sh          # or JAVA_BIN=/path/to/bin/java ./scripts/kosit-check.sh
```

It validates all three committed fixtures against validator 1.6.2 with the
XRechnung 3.0.2 configuration.

**Nor has the Peppol rule family been run against OpenPEPPOL's own validator**,
for the same reason: it is the same Java program with a different
configuration, and there is no committed `peppol-bis-3` fixture to run it
against. The rule semantics in `src/rules-peppol.ts` were taken from
`PEPPOL-EN16931-UBL.sch` directly, including the four checksum algorithms, which
are transcribed from the XSLT functions `u:gln`, `u:mod11`, `u:mod97-0208`,
`u:checkSEOrgnr`, `u:abn`, `u:checkPIVA`, `u:checkCF` and `u:checkCodiceIPA`
rather than from a description of them. That is verification against the source
of truth, not against the reference implementation running on real documents,
and the difference matters: a transcription can be faithful and still disagree
on an input neither of us thought of. Adding a Peppol fixture and a
`peppol-check.sh` is the obvious next step.

### Deferred

Named here rather than silently skipped, because a rule this package does not
implement is a rule a reader should not assume it implements. With wave C this
list is closed: every remaining entry falls into one of five categories, and
"hard, so skipped" is not among them.

**Generator-controlled, and therefore not falsifiable from the input model.**
These constrain XML that `generateXRechnungUBL` writes from the profile and the
model instead of echoing from the caller, so a rule function for them would
assert `true`. They belong to a future entry point that reads XML.

- `BR-01`, `BR-DE-13`, `BR-DE-21` — BT-24 is derived from `profile`, and the
  only override is `GenerateOptions.customizationId`, which `validateInput`
  never sees.
- `PEPPOL-EN16931-R001`, `R004`, `R007` — the `ProfileID`, its format, and the
  `CustomizationID` prefix, all three emitted from `profile`.
- `PEPPOL-EN16931-R008` (no empty elements — the generator omits rather than
  emits empty), `R043` (the literal `true`/`false` on `ChargeIndicator`),
  `R044` (a price-level allowance is always an allowance here, never a charge),
  `R051` (every `currencyID` comes from BT-5), `R053`/`R054` (the number of
  `cac:TaxTotal` elements), `R101` (the `130` on a line document reference),
  `R130` (the unit code on `cbc:BaseQuantity` is the line's own).
- `PEPPOL-EN16931-R002`, `R080`, `R100` — cardinality limits ("at most one
  note", "at most one project reference", "at most one invoiced object per
  line") on fields this model makes scalar. One field, one element, so the
  count is one by construction.
- `PEPPOL-EN16931-CL001`, `CL002`, `CL003` and `CL006` are a fifth shape of the
  same thing: their lists are byte-identical to `BR-CL-24`, `BR-CL-19`,
  `BR-CL-20` and `BR-CL-06`, which are implemented, so reporting both ids for
  one defect would be noise. `scripts/build-peppol.mjs` asserts the identity on
  every run and fails the build if any of the four ever drifts, which is
  exactly what it did for `CL007`, now implemented separately.

  `PEPPOL-EN16931-F001` was listed here too, on the claim that "F001's date
  format is already enforced on every date term". It was not: only BT-73 and
  BT-74 were checked against the calendar, and BT-2 was matched against a shape
  regex that accepts `"2026-02-30"`. It is now implemented (see **Fixed**) and
  is no longer deferred.

**Upstream binds them to `true()`, so the regulator does not test them either.**

- `BR-CO-05`, `BR-CO-06`, `BR-CO-07`, `BR-CO-08` — "the reason code and the
  reason text shall indicate the same type of allowance". No mechanical test
  exists. `BR-CO-25` is absent from the reference schematron and from Peppol's,
  so implementing it would reject documents the authority accepts.

**Documents this build does not produce.**

- **Credit notes** — still `ATW-CREDIT-NOTE-UNSUPPORTED`; a UBL credit note is a
  separate `CreditNote` document, not an `Invoice` with a different BT-3. This
  also defers `PEPPOL-EN16931-P0101` (credit-note type codes) and the
  credit-note halves of `BR-CL-01`.
- **CII syntax and Factur-X**, and with them `PEPPOL-EN16931-R006` and `P0110`,
  which appear in the CII binding and not the UBL one. Implementing `P0110`
  would reject documents the Peppol UBL validator accepts.
- **The XRechnung Extension and CVD profiles**: `BR-DEX-*` and `BR-DE-CVD-*`,
  which apply to customization ids this build does not emit.
- **National Peppol rule sets** — `NO-R-*`, `DK-R-*`, `SE-R-*`, `IT-R-*`,
  `NL-R-*`, `GR-R-*`, `IS-R-*` and the `DE-R-*` set in Peppol's own file. These
  are country-specific overlays that apply on top of the BIS rules, and each is
  a project of its own; a document this library accepts is checked against the
  core, XRechnung and Peppol BIS rule sets, not against a receiving country's
  additional national requirements.

**One category the model deliberately does not express.**

- **VAT category `B` (split payment, Italy)** — refused with a fatal
  `ATW-VAT-CATEGORY-UNSUPPORTED` instead of accepted silently. `L` and `M` ship
  in this release because the reference schematron gives each a full ten-rule
  family at the same level as `BR-S-*`; `B` has only `BR-B-01` and `BR-B-02`,
  and both exist purely to confine it, to domestic Italian invoices, and to
  documents where it is the only category. Adding it to `VatCategory` would mean
  either emitting `BR-B-05`/`BR-B-08`/`BR-B-09` ids the regulation does not
  define, or carving `B` out of every per-category loop in six files for the
  sake of two checks. The real constraints on a split-payment invoice live in
  Italy's `IT-R-*` national rules and in FatturaPA, neither of which this build
  implements, so accepting `B` would be the more misleading choice.

**Validating existing XML** — `validateInput` covers the JSON input model only.
`TeachingError.xpath` is populated throughout in anticipation of it.

## [0.1.1] — 2026-08-09

Stops two ways the library could hand back a document that no validator would
accept, and corrects the packaging and the claims made for it.

### Fixed

- **`generateXRechnungUBL` silently emitted UBL for CII profiles.** Passing
  `xrechnung-cii` or `facturx-en16931` produced an `ubl:Invoice` carrying an
  XRechnung `CustomizationID`: a file that passes nothing, delivered as if it
  had worked. Generation now throws `UnsupportedProfileError` naming the three
  profiles it can emit (`en16931`, `xrechnung-ubl`, `peppol-bis-3`) and
  explaining that CII (and Factur-X, CII inside a PDF/A-3) is a different syntax
  with no generator yet. An unknown profile throws the same error instead of
  falling back to the XRechnung defaults.
- **`invoiceTypeCode: "381"` validated clean and generated an invalid document.**
  A UBL credit note is a separate `CreditNote` document (root `ubl:CreditNote`,
  `cac:CreditNoteLine`, `cbc:CreditedQuantity`), not an `Invoice` with a
  different BT-3, so the emitted `ubl:Invoice` was rejected by the EN 16931
  schematron. Credit-note type codes are now a fatal validation finding
  (`ATW-CREDIT-NOTE-UNSUPPORTED`) and generation throws
  `UnsupportedDocumentTypeError`. Writing the `CreditNote` generator is the
  proper fix and is on the roadmap; refusing is the honest interim.
- **`repository`, `homepage` and `bugs` pointed at a repository that does not
  exist** (`attestwire/einvoice`). All three now point at
  `https://github.com/attestwire/en16931`, which is where the source is.
- **`publishConfig.access: "public"` was missing** from the monorepo copy of the
  manifest, so a publish from a fresh checkout could fail or default wrongly for
  a scoped package.
- **`fixtures/` is included in the npm tarball.** The README refers to the
  fixtures; 0.1.0 shipped `dist` only.

### Added

- `UBL_GENERATABLE_PROFILES`, `CREDIT_NOTE_TYPE_CODES`, and the error classes
  `GenerationError`, `UnsupportedProfileError`, `UnsupportedDocumentTypeError`
  are exported. Each error carries a stable `code`
  (`unsupported_profile` / `unsupported_document_type`) matching the hosted
  API's error codes, so both layers can be handled uniformly.
- Tests for both refusals, and for the profiles and type codes that must keep
  working: 137, up from 129.

### Changed

- **Documentation corrected.** The rule set is **61** rules, not "~30", counted
  from the rule IDs `src/rules.ts` actually emits, and matching the list the
  README already enumerated. The KoSIT script is described as a conformance
  check on the two release fixtures rather than a "parity suite"; it validates
  two documents and says nothing about the rest of the rule set. The root
  monorepo README no longer claims CII generation, Factur-X, or validation of
  existing XML: `validateInput` covers the JSON input model only.

## [0.1.0] — 2026-08-09

First usable release: JSON in, conformant XRechnung UBL out, with a rule set
that explains itself.

### Added

- **`generateXRechnungUBL(inv, options?)`** — JSON → UBL 2.1 Invoice XML.
  - XRechnung 3.0 `CustomizationID`
    (`urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`)
    and Peppol BIS 3.0 `ProfileID`; both overridable to pin an older CIUS.
  - Children emitted in UBL sequence order, which is part of schema validity.
  - Seller/buyer parties with electronic address (`schemeID`), VAT scheme (BT-31)
    kept separate from national tax registration (BT-32, scheme `FC`), legal
    entity and contact group.
  - Delivery group, payment means (incl. IBAN/BIC), payment terms, per-line VAT
    category, and the full BG-23 VAT breakdown.
  - Hand-rolled XML builder: escaping of `&`, `<`, `>` in text and quotes in
    attributes, plus removal of control characters that cannot be escaped at all.
    Optional elements are omitted rather than emitted empty.
- **`computeTotals(inv)`**, `lineNetAmount`, `round2`, `formatAmount` — document
  arithmetic satisfying BR-CO-10/13/14/15/16/17 and the BR-S-08 family, with
  per-line half-up rounding to 2dp and sums taken over the *rounded* line
  amounts. `round2` avoids both the `Math.round(x * 100) / 100` and the
  `toFixed(2)` binary-representation traps.
- **Rule set expanded from 4 to 61 rules**, each with the official rule ID, the
  business terms it constrains, a message that explains the reason, a concrete
  fix, an example and a `docsUrl`:
  - Mandatory document fields: `BR-02`, `BR-03`, `BR-05`, `BR-06`, `BR-07`,
    `BR-08`, `BR-09`, `BR-10`, `BR-11`, `BR-16`, `BR-CO-26`.
  - Per-line fields: `BR-21`, `BR-22`, `BR-23`, `BR-25`, `BR-26`, `BR-27`.
  - VAT category consistency: `BR-S-02`, `BR-S-05`, `BR-Z-02`, `BR-Z-05`,
    `BR-E-02`, `BR-E-05`, `BR-E-10`, `BR-AE-02`, `BR-AE-05`, `BR-IC-02`,
    `BR-IC-05`, `BR-IC-11`, `BR-IC-12`, `BR-G-02`, `BR-G-05`, `BR-O-02`,
    `BR-O-05`.
  - Arithmetic against caller-declared totals: `BR-CO-10`, `BR-CO-13`,
    `BR-CO-14`, `BR-CO-15`, `BR-CO-16`, reporting the exact delta.
  - VAT identifier prefixes: `BR-CO-09`, including the Greek `EL` derogation.
  - XRechnung CIUS: `BR-DE-1`, `BR-DE-2`, `BR-DE-3`, `BR-DE-4`, `BR-DE-5`,
    `BR-DE-6`, `BR-DE-7`, `BR-DE-8`, `BR-DE-9`, `BR-DE-10`, `BR-DE-11`,
    `BR-DE-15`, `BR-DE-16`, `BR-DE-17`, `BR-DE-27`, `BR-DE-28`.
  - Transport: `BR-61`, `BR-62`, `BR-63`, `PEPPOL-EN16931-R010`,
    `PEPPOL-EN16931-R020`.
- **Model extensions** on `InvoiceInput`: `invoiceTypeCode`, `dueDate`, `note`,
  `orderReference`, `payment` (BG-16), `deliveryDate`, `deliverTo` (BG-15),
  `vatExemptionReasons`, `declaredTotals`. On `Party`: `taxRegistrationId`,
  `legalRegistrationId`, `legalName`, `contact.name`, address `line2` and
  `countrySubdivision`. On `InvoiceLine`: `longDescription`, `baseQuantity`,
  `note`.
- **Fixtures** — `fixtures/xrechnung-ubl-minimal.xml` (domestic, 19% + 7%) and
  `fixtures/xrechnung-ubl-reverse-charge.xml` (DE→NL, category AE), regenerated
  by `scripts/emit-fixtures.mjs` and asserted byte-identical in the test suite.
- **KoSIT conformance check** — `scripts/kosit-check.sh` downloads the official
  validator and XRechnung configuration and validates the two fixtures; results
  and scope caveats in `scripts/kosit-check.md`. Two documents, not a parity
  suite over the rule set.
- **Tests** — 129, up from 5. Rule triggering for every new rule, generator
  structure and ordering, XML escaping against hostile input, and a 300-case
  property test asserting the BR-CO identities hold on random multi-line,
  mixed-rate invoices.

### Fixed

- **`BR-01` was the wrong rule ID for a missing invoice number** and is now
  `BR-02`. `BR-01` requires a *specification identifier* (BT-24), which the
  generator always emits; `BR-02` is the rule that requires an invoice number
  (BT-1).
- **`BR-CO-09` was the wrong rule ID for a missing seller VAT identifier.**
  `BR-CO-09` constrains the ISO 3166-1 country *prefix* on an identifier that is
  present, and is now implemented as such. An absent identifier on a
  standard-rated line is `BR-S-02` (and `BR-DE-16` under the German CIUS).
- **Deliver-to address emitted an incomplete BG-15.** Caught by the KoSIT
  validator: a delivery group containing only a country code passes core
  EN 16931 and is rejected by XRechnung under `BR-DE-10` / `BR-DE-11`. `deliverTo`
  is now a full address, and both rules are enforced up front.

### Changed

- `validateInput` reports every finding rather than stopping at the first, and
  splits advisory rules into `warnings` so they never block a build.
- Test files are excluded from `dist`.

[1.14.0]: https://github.com/attestwire/en16931/releases/tag/v1.14.0
[1.13.0]: https://github.com/attestwire/en16931/releases/tag/v1.13.0
[1.12.0]: https://github.com/attestwire/en16931/releases/tag/v1.12.0
[1.4.0]: https://github.com/attestwire/en16931/releases/tag/v1.4.0
[1.3.1]: https://github.com/attestwire/en16931/releases/tag/v1.3.1
[1.3.0]: https://github.com/attestwire/en16931/releases/tag/v1.3.0
[1.2.0]: https://github.com/attestwire/en16931/releases/tag/v1.2.0
[1.1.0]: https://github.com/attestwire/en16931/releases/tag/v1.1.0
[1.0.2]: https://github.com/attestwire/en16931/releases/tag/v1.0.2
[1.0.1]: https://github.com/attestwire/en16931/releases/tag/v1.0.1
[1.0.0]: https://github.com/attestwire/en16931/releases/tag/v1.0.0
[0.15.1]: https://github.com/attestwire/en16931/releases/tag/v0.15.1
[0.15.0]: https://github.com/attestwire/en16931/releases/tag/v0.15.0
[0.14.1]: https://github.com/attestwire/en16931/releases/tag/v0.14.1
[0.14.0]: https://github.com/attestwire/en16931/releases/tag/v0.14.0
[0.13.0]: https://github.com/attestwire/en16931/releases/tag/v0.13.0
[0.12.1]: https://github.com/attestwire/en16931/releases/tag/v0.12.1
[0.12.0]: https://github.com/attestwire/en16931/releases/tag/v0.12.0
[0.11.0]: https://github.com/attestwire/en16931/releases/tag/v0.11.0
[0.10.0]: https://github.com/attestwire/en16931/releases/tag/v0.10.0
[0.1.0]: https://github.com/attestwire/en16931/releases/tag/v0.1.0
[0.1.1]: https://github.com/attestwire/en16931/releases/tag/v0.1.1
