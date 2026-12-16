# Checking a French invoice

Choose the check that matches your stage of invoicing.

| When | Call | What it checks |
|---|---|---|
| While entering invoice data | `checkFrenchInvoice(invoice, billingContext)` | Fast, offline checks of represented French domestic B2B fields. Works in the browser and Node. |
| Before sending a finished document | `verifyFrenchInvoice(bytes, { rulesDir })` | Local XML Schema validation, the format's profile rules and the FNFE Flux 2 French business rules. Requires Node and a JDK. |
| To check a company's registration | `lookupFrenchCompany(sirenOrSiret)` from `@attestwire/en16931/hosted` | Sends the company identifier to Attestwire for a French company-register lookup. Requires a key. A definitive answer consumes one document. |

## Select a billing context explicitly

```js
import { checkFrenchInvoice } from '@attestwire/en16931'

// S1 is an ordinary service invoice. Use the context of the actual transaction.
const result = checkFrenchInvoice(invoice, 'S1')
for (const { rule, field, message } of result.findings) {
  console.log(rule, field, message)
}
```

This preflight requires seller and buyer addresses in France. Pass only the parties for an early registration check. A document with an invoice number, issue date or lines also triggers document checks. These cover number format, calendar dates, electronic addresses, references, payment and billing context combinations, selected VAT fields, accounting currency and attachment labels. The helper verifies SIREN check digits and can check consistency with supplied SIRET, French VAT numbers and routing addresses. It cannot verify identities.

A preflight pass covers only the fields the model can represent. The final XML may still need legally required note codes, such as PMT, PMD and AAB. The helper does not insert them, change amounts, infer missing transaction facts or amend dates. The asynchronous `checkFrenchInvoice` export from `/hosted` uses the same offline checks.

## Install the reference files once

Use Node 18+ and a JDK 17+ with `java` on the path. Set `KOSIT_JAR` to the absolute path of the standalone [KoSIT validator JAR](https://github.com/itplr-kosit/validator/releases/tag/v1.6.3), which contains the Saxon XSLT engine. This French check does not use a German configuration. Alternatively pass the trusted JAR location in `kositJar`.

Run this separate setup step on a connected machine.

```js
import { installFrenchRules } from '@attestwire/en16931/proof'

console.log(await installFrenchRules('./fr-rules'))
```

Setup fetches 43 files (about 11 MB) from a fixed FNFE GitHub commit and checks each SHA-256 digest against the packaged manifest. No invoices are involved. Valid existing files are reused. If an integrity check fails, investigate and install into a fresh, empty directory. Keep the JAR and rule directory under operator control and read-only to application users. The verified directory can be copied into an offline environment.

## Check the final XML or hybrid PDF offline

```js
import { readFile } from 'node:fs/promises'
import { verifyFrenchInvoice } from '@attestwire/en16931/proof'

const bytes = await readFile(process.argv[2])
const report = await verifyFrenchInvoice(bytes, { rulesDir: './fr-rules' })
console.log(report.version, report.profile, report.checked, report.valid)
for (const { phase, severity, rule, location, message } of report.findings) {
  // In a private UI only. A rule message can contain invoice data.
  console.log(phase, severity, rule, location, message)
}
if (!report.valid) process.exitCode = 1
```

Use UTF-8 XML, XML text or original PDF bytes, up to 16 MiB. The XML and PDF readers also enforce their own limits. The validator selects a profile using the root, container and specification identifier (BT-24).

| Input | Supported profiles |
|---|---|
| UBL 2.1 invoice or credit note | EN 16931, EXTENDED-CTC-FR |
| Standalone UN/CEFACT CII | EN 16931, EXTENDED-CTC-FR |
| Factur-X PDF containing CII | BASIC WL, EN 16931, EXTENDED |

An XSD failure stops the check before business rules run. Otherwise both the profile and French rules run. The report gives the total number of findings and blocking errors, with the first 200 findings in validator order. Message and location fields are capped at 1,200 characters. The rule ID and location come from the reference files. Some rules have no ID. A missing severity on a failed assertion is treated as fatal.

For example, February 29, 2026 fails the French issue-date rule BR-FR-03 because 2026 has only 28 days in February. A German KoSIT acceptance estimate cannot replace this French check. Correct the date using the source invoice.

Unsupported or unreadable documents, missing dependencies, timeouts and rule processing failures reject the promise. Treat these as no verdict. A PDF verdict concerns its embedded XML only. Check the visible amounts, attachment metadata and PDF/A conformance separately.

## Reproduce and interpret the reference check

The pinned [FNFE France_RFE v1.4.0.04](https://github.com/fnfempe/France_RFE/tree/97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d) pack was published September 4, 2026. Attestwire uses the blocking French rules, the corresponding profile stylesheets, XSDs and code tables. These third-party files retain their upstream terms. The MIT package contains file hashes and a runner. The release does not bundle the rule pack.

From the Attestwire package source, after building, use the matching FNFE checkout and the installed directory.

```sh
node scripts/check-france.mjs /path/to/France_RFE ./fr-rules
```

This optional offline test checks the 41 supplied UBL, CII and Factur-X invoice examples and three deliberately damaged copies. The normal unit tests require no downloads or Java.

**Version boundary.** The [French tax administration](https://www.impots.gouv.fr/specifications-externes-b2b) lists a December 2026 revision of XP Z12-012. The reference pack targets its earlier 1.4 baseline. A pass confirms only the checks performed by the named pack. It does not certify compliance with later texts, establish tax treatment or confirm platform acceptance. Directory enrolment, submission, lifecycle messages and e-reporting are outside the invoice check.
