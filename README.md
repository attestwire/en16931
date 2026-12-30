# @attestwire/en16931

> **Security update for file imports.** A specially crafted XML file can stall invoice checks in versions 0.10.0 through 1.23.2. Run `npm install @attestwire/en16931@1.28.0`, rebuild and restart your app. Run `npm ls @attestwire/en16931` to check for older copies.

**Catch errors before you send an invoice.** Attestwire checks for missing details, incorrect totals and formatting errors. See which rule failed and what to fix in your billing software.

Check invoice XML in two common formats, UBL and CII. Supported invoice standards include XRechnung and Peppol BIS Billing. You can also check the XML inside a Factur-X or ZUGFeRD PDF. To create an invoice from your own data, [generate XML](#what-it-does).

The open-source checker runs on your device for free. No account, API key or Java required.

## Check your first invoice

With Node.js 18 or later, open a terminal in the folder with your invoice. Replace `invoice.xml` with your file name. npm may download the checker. Use a neutral name because your terminal and npm can log it.

```sh
npx @attestwire/en16931 invoice.xml
```

**FAIL** means the file needs attention. If it could not open, check the file name and folder first. For an invoice error, read the suggested fix, correct the source in your billing software and check the new export.

**PASS** means no blocking errors were found. Review warnings and notes. Confirm the order, payment details and recipient before sending. Your customer may have additional requirements.

Prefer to skip the terminal? [Check an invoice free in your browser](https://attestwire.com/playground?utm_source=npm_readme&utm_campaign=npm_checker#own). Your file stays on your device.

## Explain invoice errors in your language

**E-Rechnung prüfen.** Fehlt die Käuferreferenz? Prüfen Sie die XRechnung mit `npx @attestwire/en16931 --lang de invoice.xml`. Bei BR-DE-15 fragen Sie den Käufer nach der Referenz für die Zuordnung. Tragen Sie sie in BT-10 ein und prüfen Sie den neuen Export. [Kostenlos am Beispiel üben](https://attestwire.com/de/rules/BR-DE-15)

**Vérifier une facture Factur-X.** Pour repérer une erreur dans les données XML du PDF avant l’envoi, lancez `npx @attestwire/en16931 --lang fr facture.pdf`. Corrigez la facture dans votre logiciel, puis vérifiez le nouveau PDF. Le contrôle est gratuit et le fichier reste sur votre appareil. [Essayer avec un exemple](https://attestwire.com/verifier-factur-x)

Help the person correcting an invoice understand what to change. [Try the free example](https://attestwire.com/playground) and choose **Language for invoice explanations**. Your invoice stays in your browser.

The command above uses your system language. For French, run `npx @attestwire/en16931 --lang fr invoice.xml`. Use `--lang en` for English. JSON stays in English unless you set `--lang`.

For an XML file or a PDF with embedded invoice XML, pass the language once. For invoice data, use `validateInput(invoice, { locale: 'fr' })`.

```js
import { readFileSync } from 'node:fs';
import { validate } from '@attestwire/en16931';

const report = validate(readFileSync('invoice.xml'), { locale: 'fr' });
for (const issue of report.errors) console.log(issue.rule, issue.message, issue.fix);
```

Each of the 470 catalog rules has guidance in all 24 official EU languages. Choose a code from `bg cs da de el en es et fi fr ga hr hu it lt lv mt nl pl pt ro sk sl sv`. Read `issue.original` for the English details of a translated finding. To switch from French to German without checking again, pass the finding to `localizeFinding(issue, 'de')`. You also get guidance for 12 file and profile issues. The English detail explains the exact cause. Language never changes the verdict. These checks run locally.

For hosted checks, `POST /v1/validate` uses the first supported language at the highest priority in `Accept-Language`. Add `?locale=en` to force English. Hosted checks send the invoice to Attestwire and use your usual allowance.

## Choose your next step

- [Install the library](#quickstart) to check invoices in your own application.
- [Use managed validation](#keep-production-rules-up-to-date-with-managed-validation) to get rule updates without redeploying. This sends invoices to Attestwire.
- [Compare two exports](#check-a-correction-and-find-recurring-errors) to see what changed.
- [Check the buyer’s Peppol ID](#could-your-invoice-go-to-the-wrong-customer) if the format passed but you suspect the wrong recipient.

[![CI](https://github.com/attestwire/en16931/actions/workflows/ci.yml/badge.svg)](https://github.com/attestwire/en16931/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@attestwire/en16931.svg)](https://www.npmjs.com/package/@attestwire/en16931)
[![dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
[![types: included](https://img.shields.io/badge/types-included-blue.svg)](https://www.npmjs.com/package/@attestwire/en16931)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

## Keep production rules up to date with managed validation

If you check invoices in production, Attestwire can apply rule corrections without a new release of your app. Managed checks send the invoice to Attestwire. Only use them with permission. You can keep checking locally for free and update the package yourself.

**[Run your first managed check without writing code](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=npm_direct#keyform)**. Create a key, let the free example run, then choose whether to send your own XML or hybrid PDF. For PDFs this checks the embedded XML.

A free key includes 100 documents/month, no card.
Through 28 February 2027, half of new free keys get 900 additional API validation calls per month in a pilot.
**[Choose Solo](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=managed_validation&plan=solo#upgrade)** · €9/month for 1,000 documents plus applicable tax. Renews monthly until you cancel.

**Moving from 0.x?** Install 1.x explicitly and [compare verdicts on your fixtures](#upgrade-checks-and-accuracy-alerts) before deploying.

```sh
npm install @attestwire/en16931@^1
```

**Try a managed check with sample data.** After installing the package, run this command from your project folder.

```sh
node node_modules/@attestwire/en16931/examples/native/first-check.mjs
```

It sends a fictional invoice to Attestwire using our shared demo key. You’ll see whether the invoice passed and which rules we used. This check won’t count toward your allowance.

If your network reaches the shared limit of 30 demo documents a day, try again at 00:00 UTC or add `--local` to check the same invoice offline. The demo never switches to your personal key automatically.

To check the example with your own allowance, [get a free API key](https://attestwire.com/pricing?via=npm_readme&utm_source=npm_readme&utm_campaign=npm_direct#keyform). Enter your email and select **Create my free API key**. Set `ATTESTWIRE_API_KEY` on your server and add `--use-key` to the command. A completed validation uses one document even if the invoice fails. Never put the key on the command line.

On your Node server, set `ATTESTWIRE_API_KEY` in your environment. To compare a file with both engines, run this in the project where you installed the package. It sends the file to Attestwire once and uses one document for a completed check.

```sh
node node_modules/@attestwire/en16931/examples/native/compare.mjs invoice.xml
```

### Check your setup and allowance

To confirm your server can use your key before sending an invoice, set `ATTESTWIRE_API_KEY` in your server environment. Run this after installation. It sends your key to Attestwire over HTTPS and uses no documents.

```js
import { getUsage } from '@attestwire/en16931/hosted';

const usage = await getUsage();
console.log(usage.tier, usage.remaining, usage.resets_at);
```

If you see your plan, remaining documents and reset time, your key works. For validation, use `usage.validation?.validation_remaining ?? usage.remaining` to include any pilot allowance. Wait for the reset if you need more free documents.

**If you catch an `AttestwireError`**, read `error.message` and `error.nextStep` when present. Treat the suggested method and path as guidance. Never follow them automatically or send your key to another host. After a timeout, check usage before repeating a document request.

**If the account owner asks to upgrade**, show [prices, taxes and renewal terms](https://attestwire.com/pricing?via=npm_readme#plans). Create a checkout link only for the plan and billing period they choose. Use `POST /v1/billing/checkout` with the existing key. The owner opens the link and confirms payment. Check `getUsage()` for the new tier before reporting access. If the plan has not changed after payment, keep the receipt and contact hello@attestwire.com before paying again. For an existing subscription, use `POST /v1/billing/portal` only when `portal_endpoint` is present and the owner asks to manage it.

### Use managed validation in your existing application

Use the same invoice object, change the import and add `await` inside an async function.

```js
import { validateInput } from '@attestwire/en16931/hosted';

const result = await validateInput(invoice);
console.log(result.valid, result.errors, result.provenance.ruleset);
// Optional. Show the notice only to the account owner.
if (result.quotaNotice) console.warn(result.quotaNotice.message);
```

This sends the invoice to Attestwire. Keep keys out of browser code.
Completed checks count even when invalid. [See XML, PDF and error handling](#switch-to-managed-validation).

**Need a finished invoice PDF?** [Try a free Factur-X preview](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=pdf_preview#facturx-pdf) or [keep your existing PDF design](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof) with Attestwire. The core library runs offline. Hosted processing is optional.

## Could your invoice go to the wrong customer?

A UBL invoice can pass a format check even if it lists someone else’s Peppol ID. The ID identifies the intended recipient on the Peppol network. If your customer confirmed their ID, compare it with the one in your file before sending.

[Open the guide](https://attestwire.com/guides/peppol-identifiers?via=npm#buyer-check) and download the ZIP with three fictional XRechnung invoices and a separate buyer record. Unzip the files and open a terminal in that folder. You’ll need Node.js 18 or later. npm may download the package. The checker keeps the invoice and buyer details on your device.

The included file `facts.json` shows both parts of the sample ID. The scheme identifies the type of ID and the value is the address itself.

```json
{"buyerEndpoint":{"schemeId":"0204","value":"04011000-1234512345-06"}}
```

```sh
npx -y @attestwire/en16931@1.28.0 --review --facts facts.json wrong.xml
```

Expect **HOLD** and `buyerEndpoint mismatch`, even though the format passed. Exit code 1 is expected for both **HOLD** examples. Try the same command with `missing.xml` for **HOLD** and `buyerEndpoint missing`, then `corrected.xml` for **REVIEW** and `buyerEndpoint match`. A match confirms only that the details agree. It cannot confirm who controls the address, delivery or acceptance.

For your own invoice, replace both sample values with details the buyer confirmed separately. Copying them from the invoice would hide a mistake. Replace `wrong.xml` with your file name. Use a neutral name because your terminal may keep the command in its history. On **HOLD**, stop and read the reason. For an address mismatch, confirm both details with the buyer, correct the record in your billing software and check the new export. Other errors can also stop the invoice. On **REVIEW**, check the order and payment details before sending.

## Review invoices on your computer

**Check a folder without writing a script.** Find issues before sending. This free local command scans XML and PDF files in the folder and its subfolders. npm may contact its registry to install the package. Both text and JSON can show file paths and amounts. Use neutral filenames and share results only with approved readers.

```sh
npx @attestwire/en16931 --review ./drafts
```

HOLD means resolve the issue and recheck. REVIEW means confirm the order, buyer instructions and payments before sending. Add `--json` for an agent. A zero exit code means no blocking errors under the chosen policy. Read warnings and compare against the order, payment ledger and buyer instructions. Use `--fail-on warning` to stop on warnings too.

**Check a buyer’s instructions without writing code.** Save verified values for one draft in a local JSON file such as `records.json`. Use a single object with unique field names. For example, replace these sample values with the dates in the signed records.

```json
{"deliveryDate":"2026-04-07","dueDate":"2026-05-07"}
```

Run `npx @attestwire/en16931 --review --facts records.json draft.xml` on one UTF-8 XML file. Only the fields you supply are compared. If a supplied field is missing, ambiguous or different in the draft, the command returns 1. An unusable records file returns 2. Only include facts you can verify.

**Review a draft before sending.** A file can pass the format checks and still have the wrong quantity, tax or buyer reference. Run this local check with Node.js from the folder containing your XML file.

```js
import { readFile } from 'node:fs/promises'
import { reviewDraft } from '@attestwire/en16931'
const xml = await readFile('invoice.xml', 'utf8')
const review = reviewDraft(xml)
console.log(JSON.stringify(review, null, 2))
```

`hold` means stop and resolve the issue. `review` still needs a person to confirm the records. The result groups repeated VAT findings and includes warnings and advisories. If `truncated` is true, use `validate(xml)` locally for all findings. Pass `{ unresolved: true }` for known disputes. Use `{ includeAmounts: true }` only if the reader may see amounts. The full validation result contains invoice data.

### Does the invoice ask for the right amount?

A valid invoice can differ from the store total by a cent. Compare the XML with the same order in your store before sending it. This free check runs locally.

```js
import { compareSourceFacts } from '@attestwire/en16931'

// The store total was €120. The customer already paid a €20 deposit.
const result = compareSourceFacts(xml, {
  orderTotal: { currency: 'EUR', amount: '120.00' },
  amountDue: { currency: 'EUR', amount: '100.00' }
})
console.log(result.checks)
```

Use the gross order total including tax for `orderTotal` and the remaining balance for `amountDue`. Supply either or both as decimal strings with up to two decimal places. Each field should say `match`. Otherwise, pause and check the currency, discounts, tax rounding and deposits against the order. Correct the source and export again. The checker never changes the amounts. A match cannot confirm that a payment settled.

**Did the buyer reject a file that passed?** A valid reference can still belong to the wrong order. Check the export against the buyer’s verified instructions locally.

```js
import { compareSourceFacts } from '@attestwire/en16931'
const comparison = compareSourceFacts(xml, { buyerReference: verifiedReference })
console.log(comparison.checks.buyerReference)
```

To check these facts during draft review, use `reviewDraft(xml, { facts: { buyerReference: verifiedReference } })`. Supply XML text and verified facts only. Pass `buyerReference`, `orderReference`, `paymentReference` and `sellerTelephone` as strings. For a credit against one invoice, set `precedingInvoiceReference` to the original invoice number from your ledger. Use a string to keep any leading zeros. If the draft cites several invoices, review them separately. Use verified `deliveryDate` and `dueDate` values in YYYY-MM-DD format. For `buyerEndpoint`, supply an object with `schemeId` and `value`. For a second VAT currency, pass `accountingVat` with `currency` and `amount` as strings from the approved conversion voucher. A match covers only those fields. If `compareSourceFacts` returns `matches: false`, pause even when validation passes. Verify the discrepancy with the source owner and recheck the export. Confirm disputed amounts with the source records before sending. The result omits the values and cannot confirm acceptance.


**Check a correction in one command.** With Node.js 22, run `npx -y @attestwire/mcp@1.9.0 --check original.xml corrected.xml` in the folder with your exports. Read `nextAction` for the next fix and `comparison.warnings` for resolved, remaining and new warnings. The install contacts npm. The checker keeps your files local. Use neutral filenames because shell history and npm logs can retain arguments. [Automate the next check](#check-each-export-automatically).

**Working with an AI assistant?** Ask it to explain a rule for free, without sharing an invoice. [Connect Attestwire MCP](https://www.npmjs.com/package/@attestwire/mcp) and try “Explain BR-DE-15 and tell me what to ask the buyer for.” Already have an API key? [Check your setup and allowance](#check-your-setup-and-allowance) without using a document.

## Check invoices from your store or billing system

**Missing a Shopify invoice or credit note?** [Try the free CSV preview](https://attestwire.com/recovery?via=npm) to find orders that need a closer look. Compare your Shopify orders with your invoice list for the same store, dates and currency. To check one invoice or test your export code, [run the local example](#check-shopify-orders-and-test-invoice-exports).

**Check a Stripe invoice before export.** Find missing billing details and buyer references while you can still edit a draft. [Try a fictional invoice](https://attestwire.com/stripe-invoice?via=stripe_npm) or run this example with Node.js 22.15 or later. No key is needed.

```sh
npm install @attestwire/en16931
node node_modules/@attestwire/en16931/examples/native/stripe/check.mjs
```

The example flags a missing buyer reference and invoice number. To read your latest ten invoices, set `STRIPE_RESTRICTED_KEY` in your server environment with invoice read permission only. Add `--stripe 10` to the second command. This contacts Stripe only. It cannot change invoices. The review checks selected fields. Validate your final XML separately.

```js
import { checkStripeReadiness } from '@attestwire/en16931/stripe-readiness'
const { draft, issues } = checkStripeReadiness(invoice)
```

**Check a customer’s rejected XML.** [Shopware 6](https://attestwire.com/shopware-e-rechnung?via=shopware_npm) · [Shopify](https://attestwire.com/shopify-e-invoice?via=shopify_npm) · [WooCommerce](https://attestwire.com/woocommerce-e-invoice?via=woocommerce_npm) · [Embed checks in your software](https://attestwire.com/embedded-invoice-validation?via=embedded_npm)

For hosted validation, set `integration` to `stripe`, `woocommerce`, `shopify`, `shopware` or `embedded` in the hosted options so usage reports can identify the source. Use `guidedSample: true` for tests. Normal usage limits apply.

**Check VAT during a VIES outage** · [WooCommerce plugin](https://attestwire.com/woocommerce-vat?via=npm_readme) · [Recovery API](https://attestwire.com/vies-recovery?via=npm_readme) · [Try hosted XML validation without signing up](https://attestwire.com/try-validation?via=npm_readme)

```js
import { recoverVat } from '@attestwire/en16931/hosted'
// Set ATTESTWIRE_API_KEY on your server. Persist this id before submitting.
const id = crypto.randomUUID()
const job = await recoverVat({ id, vat_number: 'BE0000000000' })
// Schedule another call after job.retry_after seconds using recoverVat({id}).
```

Recovery sends the number to Attestwire and EU VIES. Encrypted jobs expire in 24 hours. Only the first retrieval of a valid or invalid result uses one monthly check. A pending or unavailable result gives no VAT verdict.

**Checking a correction?** [Compare two exports for free](#check-a-correction-and-find-recurring-errors) to see which errors cleared and which still need attention. Both files stay on your device.

**Did a buyer reject your invoice?** Read the first error’s `fix`, correct that field in your invoicing software and check the new export for free. If you’re still blocked, [see what a €99 human review covers](https://attestwire.com/fix). Pay once plus applicable tax. No renewal. Your buyer decides whether to accept the invoice.

**After the buyer replies**, [tell us which change helped or failed](https://attestwire.com/invoice-feedback#npm). This optional step helps us improve the guidance. You choose a correction category and the buyer’s answer. Select **Share my answer** to send those choices and the source (npm). No invoice or key is included. Skip this and use the same free checks. Agents can display `invoiceHelp().feedback` from this package for a person to open. Never infer acceptance from a successful check.

**Start with a working example** · [Stripe and pdf-lib](https://attestwire.com/start?via=npm_readme) · [n8n workflows](https://attestwire.com/n8n?via=npm_readme) · [473-case comparison](https://attestwire.com/validator-benchmark?via=npm_readme) · [Get a free API key](https://attestwire.com/pricing?via=npm_readme#keyform)

## Upgrading the checker

**Moving from an earlier release to 1.23?** Recheck a sample of your exports locally before switching production. Earlier versions could accept German Peppol invoices without the seller’s contact phone number. Stricter VAT and XML checks can also change results. Review any new failures before sending. [See the benchmark and its limits](https://attestwire.com/accuracy).

**Why did KoSIT accept an unknown unit?** XRechnung 3.0.2 treats BR-CL-23 as a warning. Strict mode blocks an unknown unit so you can correct it before billing. For a closer comparison, use `validate(xml, { mode: "kosit" })` and correct the unit before sending. Neither mode confirms buyer acceptance.

## Check a correction and find recurring errors

Compare the original invoice with your new export before you send it again. The free local check shows which blocking rules cleared, stayed or appeared. Your buyer decides whether to accept the invoice.

```js
import { readFileSync } from 'node:fs'
import { compareInvoices, createInvoiceTracker } from '@attestwire/en16931'

const before = readFileSync('original.xml')
const after = readFileSync('corrected.xml')
const result = compareInvoices(before, after)
if (result.comparable) console.log(result.resolved, result.remaining, result.newIssues)
console.log(result.nextAction)
```

Use two versions of the same invoice. We compare the number, parties, currency, type, format and specification. If we cannot match them, check each file separately. We count repeated errors by rule. A drop from two to one means one fewer occurrence. It cannot tell you which line changed.

For repeat checks, use a separate tracker for each business and invoice series. Pass versions in order. Each new check compares with the last matching export automatically.

```js
const tracker = createInvoiceTracker()
tracker.track(before)
const latest = tracker.track(after)
if (latest.tracked) console.log(latest.comparison, tracker.report())
else console.log(latest.reason)
tracker.clear()
```

The report counts each invoice once. `corrected` counts invoices with earlier blocking errors that now pass. Look at `rules` for recurring issues and prevention tips. Changed invoice numbers or party details can start a new entry. The tracker keeps invoice identifiers, party details and rule counts in memory only, without storing files or sending data. Call `clear()` when you finish. At 250 distinct invoices, a new entry returns `capacity` until you clear the tracker or start another.

## Check each export automatically

If a buyer returns an invoice, verify your edit before you resend it. Run `npm install @attestwire/en16931@1.28.0` and call the same session for each XML export in order.

```js
import { readFileSync } from 'node:fs'
import { createValidationSession } from '@attestwire/en16931'

const session = createValidationSession()
for (const path of ['original.xml', 'corrected.xml']) {
  const check = session.check(readFileSync(path))
  console.log(check.nextAction, check.comparison?.resolved)
}
console.log(session.report().priority)
```

The first check explains what to fix. The next matches the invoice and profile locally. A recurring error on two or more invoices can become your priority. A repeat check can include an unchanged file. Keep one session per business and invoice series. Clear it with `session.clear()` or close the process. The limit is 250 invoices in memory.

Already using `validate(xml)`? Import `createValidator` and set `const validate = createValidator({ insights: true })` once. Existing calls keep the usual result. Only give an agent the `insights` field. The full result includes invoice data. To keep raw XML out of the model, have a trusted local runner execute the CLI and return only its JSON. The checker cannot approve, send or edit your invoice.

## Compare with other teams

See which errors you clear less often than other teams. We compare the share cleared with last month’s group range. This cannot tell you how long a fix took or what caused it. This is optional and free. If there are too few results, you still get your own report.

On a Node server, replace `createValidationSession` in the example with `createProjectSession` from `@attestwire/en16931/monitor`. Run `session.preview()` to inspect the exact proposed body. This session shares only clearance ranges. Use the separate monitor below for verified buyer replies. At month end, call `const { report, benchmarks, status } = await session.finish()` once after checking your batch. Short-lived jobs can replay exports in order. No background task runs.

By default `finish()` returns a local report. To share real production counts, the owner can set `ATTESTWIRE_SHARE_CORRECTIONS=owner-approved-v1` in a protected deployment with `NODE_ENV=production` and an `ATTESTWIRE_API_KEY` server secret. Remove the setting to stop. Never put keys in source, prompts or invoice data. Keep deployment settings outside the agent’s control. CI jobs and `DO_NOT_TRACK=1` disable this project option. If delivery is unconfirmed, keep your report and check again next month.

Your key identifies the account. The summary contains selected rule codes and broad ranges only. Each range requires at least 10 invoices or replies. The comparison uses a previous closed month with at least 10 contributing accounts. A mixed group has no reliable ranking. The group may differ from your business. [Review the details](https://attestwire.com/privacy#correction-monitor).

## Keep managed checks up to date

For the latest hosted rules, import `createManagedSession` from `@attestwire/en16931/hosted`. Set your API key on the server, call `const managed = createManagedSession()`, then `await managed.check(xml)` once per export. Each completed check sends XML to Attestwire and uses one document, including rechecks. Get permission before sending. Use `createManagedSession({ automation: true })` for an automated integration. Await each check before starting the next. Call `managed.clear()` to release local identifiers and tokens.

Only if the owner also enables `ATTESTWIRE_RECHECK_LINKS=owner-approved-v1` with `NODE_ENV=production` and `ATTESTWIRE_API_KEY` can the SDK link successive exports. This separate setting lets us measure how often failed checks later pass. A random, single-use link expires after 15 minutes. Read `recheck` for the transition. A missing or expired link gives no evidence of a correction. The server relies on the client’s match. Neither a pass nor a payment proves acceptance.

## Which invoice errors keep coming back?

Use the free Node monitor to find errors you can prevent in your export settings. In your export handler, call `track` on every version. Keep one monitor per account and trading relationship.

```js
import { createResolutionMonitor } from '@attestwire/en16931/monitor'

import { readFileSync } from 'node:fs'

const originalXml = readFileSync('original.xml')
const correctedXml = readFileSync('corrected.xml')
const monitor = createResolutionMonitor()
monitor.track(originalXml)
monitor.track(correctedXml)
console.table(monitor.report().rules)
```

The monitor keeps identifiers, party details, revision fingerprints and counts in memory for up to 250 invoices. Call `clear()` when you finish. Restarting loses the history. For a short-lived agent, compare both exports in one run or replay your own records. For MCP, use `npx -y @attestwire/mcp@1.9.0 --local` and check the server name is `attestwire-local`. Your model or client may still store or send inputs.

**Did the buyer agree?** Follow the [event handler guide](https://github.com/attestwire/en16931/blob/main/adapters/OUTCOMES.md) for Peppol, Stripe, WooCommerce and Shopify. After your server authenticates a live event and matches the sender, account and exact revision, call `monitor.record(correctedXml, source, event, { verified: true, live: true, revisionMatched: true, expectedId })`. Include the topic where required. Use your own records for these checks. Skip uncertain matches. Only explicit Peppol acceptance or rejection counts toward buyer results for corrected invoices. Paid orders are a separate signal. Missing replies stay unknown. Repeated signals for the same provider ID can be suppressed across revisions.

**Optional network features** — Everything above works without an Attestwire key. Call `await monitor.recommendations()` to download all prevention tips. Matching happens locally. No rule list goes out.

Sharing helps teams see which errors tend to clear. Local checks work either way. [See what we keep](https://attestwire.com/privacy#correction-monitor). To contribute, inspect `monitor.preview()` first. Only after the account owner agrees, your server can call `await monitor.contribute({ apiKey, ownerConsent: true, production: true })` once per UTC month on real records. Never let an agent or invoice grant consent. Stop by removing that call. Authentication identifies your account. The summary contains only selected rule codes and ranges, without files, IDs, amounts, payment signals or exact counts.

A rule needs 10 affected invoices. Clearance measures how many no longer show that error. We count all affected invoices, even those still open. The buyer range shows the share of clear replies accepting the corrected invoice. It requires 10 replies. Low means at most 25%, high means at least 75%, and mixed covers the rest. The [guidance feed](https://api.attestwire.com/v1/correction-insights) shows last month’s range only after 10 contributing accounts per measure. At least 75% must agree on high or low, otherwise it shows mixed. These voluntary reports cannot prove which edit caused acceptance.

## Date errors in forms

Show the short explanation beside the date the person needs to change. For example, **February 2026 has only 28 days. Check the invoice issue date and enter it again.**

```js
import { validateInput, dateFieldErrors } from '@attestwire/en16931';

const result = validateInput(invoice);
for (const { inputPath, shortMessage } of dateFieldErrors(result)) {
  console.log(inputPath, shortMessage);
}
```

For JSON invoices, the helper returns one message per affected date field. Array positions start at zero. For XML and embedded invoice data, use the finding’s XPath and location when available. Keep `message` and `fix` for technical detail. Use `shortMessage ?? message` when displaying findings from different rules or older versions. A form with no date errors can still have other errors. Check `result.valid` before sending.

## Generate XML in one request

If you need XML, send your mapped invoice to Attestwire once. The service validates the input before generating UBL or CII. A successful generation uses one document. A rejected invoice (HTTP 422) uses none. Keep your key on your server.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';

const { xml, warnings, provenance } = await generateXmlWithDetails(invoice);
```

## Check Shopify orders and test invoice exports

A file can pass validation and still show the wrong total for the order. Try a fictional sale with a one-cent difference. The example also finds an order missing from the invoice list and catches a broken export. These checks are free and run on your computer. You can use them without an API key or Shopify connection.

```sh
npm install @attestwire/en16931@^1.16.0
node node_modules/@attestwire/en16931/examples/native/shopify/check.mjs
```

**Before sending an invoice**, call `validate(bytes)`. Review its errors and warnings, then pass its `invoice` and one complete Shopify order to `compareShopifyOrder(invoice, order)`. Use the currency and amounts shown to the buyer. Use the item codes saved on the order. Set `linesComplete: true` only after fetching every page. Set `changed: true` for an edit, cancellation, return or refund.

Review each difference and check any `unchecked` fields yourself. A match covers only the fields compared. Check the buyer and payment separately.

**Already have Shopify orders in your software?** You can skip the orders CSV. Pass the complete set for one store and date range to `reconcileShopifyOrders`. Read the fields in `ShopifyRecoveryOrder` from Shopify Admin GraphQL, including `totalPriceSet.presentmentMoney` and `totalRefundedSet.presentmentMoney`. Both use the buyer’s currency. Include every page. Partial data can make a valid invoice look unmatched.

```js
import { reconcileShopifyOrders, recoveryCsv } from '@attestwire/en16931';

const findings = reconcileShopifyOrders(orders, invoiceRegisterCsv);
console.log(findings.review, findings.warnings);
const reportCsv = recoveryCsv(findings);
```

Use one row per issued invoice or credit note. The CSV header can be `Order,Invoice Number,Total,Currency,Type`. Use the gross total and set Type to `Invoice` or `Credit Note`. Keep the order number exactly as Shopify displays it. Refunds include later refunds on these orders as of the time you fetched them. Check the original records before issuing a replacement. The local helper accepts up to 25,000 orders with up to two decimal places per amount. Run the example above to see an unmatched refund.

**Did your Shopify orders reach Xero?** [Check the counts in your browser](https://attestwire.com/shopify-xero-check) or call the local function below. Use one invoice per order, the same store and dates, and exact order references. Export fewer than 500 documents per file. Daily summaries and payout postings cannot identify individual missing invoices.

```js
import { reconcileShopifyCsv } from '@attestwire/en16931';
const result = reconcileShopifyCsv(ordersCsv, invoicesCsv, {
  xero: { posting: 'per-order', basis: 'document', credits: creditNotesCsv }
});
console.log(result.liveLinked, result.review);
```

Choose `document` for a gross invoice total repeated on distinct item rows or `line` for a gross amount per item. For a single Xero export with a Type column, use `combined: true` instead of `credits`. Separate credit notes need Reference, CreditNoteNumber, Currency and Total or a `creditDocuments` mapping. Omit both options for invoices only. The function throws `RecoveryCsvError` for unsupported layouts. In generic registers, pause if `ambiguous` is true. If `liveLinked` is zero, check payment status and references before drawing conclusions. A missing match only describes the supplied exports.

**Before closing the month**, pass the text of your Shopify orders CSV and invoice register CSV to `reconcileShopifyCsv(orders, documents)`. Keep order numbers exact, including any # and leading zeros. Check the report warnings and look for split invoices or late exports before you issue a document. Keep `recoveryCsv(report)` private because it includes document and order numbers. After a correction, run the comparison again and call `compareRecoveryReports(before, after)`.

**Before releasing an update**, call `runInvoiceRegression([{ id: 'sale', document: bytes }])` with a known good invoice. Save the successful result’s `snapshot`. On the next run, pass `{ baseline: snapshot }` as the second argument. If `passed` is false, review `regressions` before deploying. Use fictional case IDs because the results include them.

## Accounting software

Check a sale before you export XRechnung XML. Each adapter compares the lines, VAT and totals with the accounting record. Run a fictional sale locally with Node.js 22.15 or later from your project folder. No key or document allowance needed.

```sh
node node_modules/@attestwire/en16931/examples/native/odoo/check.mjs
```

Replace `odoo` with `invoiceshelf` or `dolibarr` for your system. Look for the local check result and amount due. For [ERPNext](#erpnext), see the next section.

| Accounting system | Your next step |
|---|---|
| [Odoo](https://github.com/attestwire/en16931/blob/main/examples/native/odoo/README.md) | Check the posted invoice (`account.move`), invoice lines and taxes. [Get a free key](https://attestwire.com/pricing?via=odoo&utm_content=odoo#keyform) |
| [InvoiceShelf](https://github.com/attestwire/en16931/blob/main/examples/native/invoiceshelf/README.md) | Check the invoice resource and payment amounts. [Get a free key](https://attestwire.com/pricing?via=invoiceshelf&utm_content=invoiceshelf#keyform) |
| [Dolibarr](https://github.com/attestwire/en16931/blob/main/examples/native/dolibarr/README.md) | Check the invoice and company currency. [Get a free key](https://attestwire.com/pricing?via=dolibarr&utm_content=dolibarr#keyform) |

These are JavaScript adapters. You do not need to install a module in your accounting system. Each guide shows the supported records and settings. Use read-only access on your server. Start with the sample `fixture.json` next to the guide. Replace its fictional values with the fields from your own accounting record and confirmed settings. Keep credentials separate.

```js
import { mapInvoice } from '@attestwire/en16931/odoo';
import { validateInput } from '@attestwire/en16931';

const invoice = mapInvoice(sales, settings);
const result = validateInput(invoice);
if (!result.valid) throw new Error(result.errors[0].fix);
```

Review the mapped invoice and warnings. If the figures disagree, check the accounting record before exporting. The adapter does not update it.

**Optional hosted export.** Save your key as `ATTESTWIRE_API_KEY` on your server. This call sends the mapped invoice to Attestwire. A successful export uses one document and includes the validation result. An HTTP 422 rejection uses none.

When testing with your own API key, add `guidedSample: true` to the hosted options. This excludes the request from activation reporting. The usual document charge still applies.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';

const { xml, warnings } = await generateXmlWithDetails(invoice);
```

Review the warnings before delivering the XML. Hosted XML generation and hosted JSON validation send the integration name for usage reporting when you pass the original mapped object. If you saved and reloaded it, pass the name explicitly as the second argument, for example `{ integration: 'odoo' }`. Local mapping and checks send nothing.

## ERPNext

Check a submitted ERPNext v15 sale or linked return before you export XRechnung XML. Try the fictional invoice from your project folder with Node.js 22.15 or later. The check runs locally and uses no documents.

```sh
node node_modules/@attestwire/en16931/examples/native/erpnext/check.mjs mixed
```

Look for **Amount due 140.40 EUR**. The sale includes €100 at 19% VAT and €20 at 7%. Replace `mixed` with `advance`, `credit`, `fraction`, `usd` or `fxadvance` to try a prepayment, linked return, fractional quantity, dollar invoice or converted advance.

For your own sale, use a read-only ERPNext connection on your server. Pass the JSON response from `GET /api/resource/Sales%20Invoice/{name}` as `sales`, including its `data` property. Copy the `settings` object from [fixture.json](https://github.com/attestwire/en16931/blob/main/examples/native/erpnext/fixture.json) into a private file. Replace the company, customer ID, contact details, addresses, buyer reference, payment account and VAT settings. Keep credentials separate.

```js
import { mapInvoice } from '@attestwire/en16931/erpnext';
import { validateInput } from '@attestwire/en16931';

const invoice = mapInvoice(sales, settings);
const check = validateInput(invoice);
if (!check.valid) throw new Error(check.errors[0].fix);
```

The example stops if the lines, VAT or balance disagree. Review the mapped values and `check.warnings` before sending anything. Use `taxAccounts` to list the rates allowed on each ERPNext account, for example `{ "VAT - DEMO": [19, 7] }`. Use one positive whole percentage per line on the net price. Use Hour or Nos with up to six decimal places in the quantity and two in the unit price. The line must total an exact number of cents. Discounts, stacked taxes, point-of-sale payments, later settlements, rounding adjustments and write-offs need separate handling.

Set `companyCurrency` to the company currency. The adapter supports EUR, USD and GBP. For a foreign sale, confirm the posted base VAT is the VAT you need to report. The adapter checks the recorded conversion rate. It does not fetch rates. Keep VAT totals in both currencies on the same side of zero. For a single currency, omit `vatAccountingCurrency` and `taxAmountInAccountingCurrency`. SEPA payments settle in euros. For a non-euro invoice, confirm the receiving account and set `payment.meansCode` to `"30"` in settings.

A return needs the original invoice number. The credit note states the credit as a positive amount, even when ERPNext has already applied the credit and shows zero outstanding. An allocated advance reduces the amount due. For an advance in the company currency on a foreign invoice, confirm the posted rate before setting `convertBaseAdvances: true`. Each allocation and the remaining balance must convert exactly, with no exchange gain or loss. A later payment or credit on the original invoice cannot be treated as an advance.

**Optional hosted export.** [Get a free API key](https://attestwire.com/pricing?via=erpnext&utm_content=erpnext#keyform) and set `ATTESTWIRE_API_KEY` on your server. The call below sends the mapped invoice to Attestwire. A successful export uses one document. An HTTP 422 rejection uses none.

```js
import { generateXmlWithDetails } from '@attestwire/en16931/hosted';
const { xml, warnings } = await generateXmlWithDetails(invoice, { checkMapping: 'erpnext' });
```

Review the warnings before you deliver the XML. The [API field check](https://api.attestwire.com/docs#erpnext) only catches unmapped `due_date` and `grand_total`. Use the local adapter for the accounting checks above.

## Test your integration locally

Run these commands from a project with this package installed. The default readiness run tests the bundled validator. Supply your own trusted adapter to exercise your integration. It must export a default function accepting XML and returning a boolean or an object with `valid`, optionally asynchronously.

```sh
npx en16931 readiness
npx en16931 readiness --adapter ./my-validator.mjs
npx en16931 regression broken.xml fixed.xml invoice.test.mjs
node --test invoice.test.mjs
npx en16931 impact ./trusted-old-package invoices/*.xml
npx en16931 migrate other integration.js invoice.xml valid
```

Regression writes a new test using synthetic data for a supported date, buyer reference, identifier, payable or VAT error. Impact runs a trusted installed version against the current version and reports changed rule IDs by file position. Migration reads source locally without running it. Choose `pdf-lib`, `e-invoice-eu` or `other` and supply the prior verdict (`valid` or `invalid`). Compare in the [browser](https://attestwire.com/playground#own) or add [CI checks](https://github.com/attestwire/validate-einvoice-action). Differences exit 1, incomplete runs exit 2.

For recurring impact checks, run `npx en16931 --check-updates` in scheduled CI. It fetches only the public advisory feed. When testing a new version, keep the previous package installed in a trusted separate directory and run `impact` on your fixture set with the new CLI. A changed verdict or finding set fails the check and prints the affected file positions.

For an optional 30-day verification link pass `shareReceipt: true` to `verifyHosted` with the usual processor consent. For PDFs, we withhold the link unless `pageCheck.status` is `found`. Check for a receipt before sharing. Anyone with the link can see the file fingerprint and outcomes. [Revoke a receipt](https://api.attestwire.com/docs#production-tools). Check [your account](https://attestwire.com/pricing#upgrade) for milestone offers and savings. Pass `gift: true` on supported individual requests to spend bonus credits separately.

## Test production features with your existing key

[Check your options](https://attestwire.com/pricing?utm_source=npm_readme#upgrade) for the current account. Some free accounts can verify their email to try three clean PDF generations, two layout conversions and two independent checks over seven days. No card or automatic renewal. Availability varies by account.

```js
import { productionOptions } from '@attestwire/en16931/hosted';

const { trial, choices } = await productionOptions();
console.log(trial?.remaining, choices);
```

This explicit account lookup uses your server-side `ATTESTWIRE_API_KEY`. It sends no invoice and creates no checkout. Once confirmed, pass `{ evaluation: true }` to generatePdf, preserveLayout or verify. Keep the processor opt-in for layout and verification and review [processing terms](https://api.attestwire.com/docs#hosted-proof). Never combine evaluation with prepaid. An expired or depleted evaluation will not silently spend a purchased credit.

## Why strict validation and KoSIT can disagree

[Try your own XML in the browser](https://attestwire.com/playground#own).
Use strict validation for issuing invoices. To estimate how KoSIT will assess
an XRechnung 3.0 XML file, choose a mode explicitly. Both verdicts come from one check.

```js
import { validate, deliveryReadiness } from '@attestwire/en16931'
import { readFile } from 'node:fs/promises'
const result = validate(await readFile('invoice.xml', 'utf8'), { mode: 'kosit' })
console.log(result.valid, result.verdicts, result.warnings, deliveryReadiness(result))
```

From the command line, run `npx @attestwire/en16931 invoice.xml --mode strict --json`. Each readable file gets a delivery checklist. XRechnung 3.0 XML also gets a KoSIT estimate. Use `--mode kosit` to apply the estimate to the exit code. Add `--fail-on warning` if your build must stop on warnings. Other formats stay strict.

When amounts disagree, look for `finding.correction`. The decimal strings show the invoice amount (`actual`), the calculated amount (`expected`) and `difference` (actual minus expected). Where present, `index` starts at zero. Check the source figures before changing a total. A missing or ambiguous input can prevent a safe comparison. Never post a suggested amount automatically. Check the quantity, price and discounts against the order first. A wrong quantity can make a correct line total look wrong. If `recheckAfter` lists other fields, check those first and run validation again. When all other figures reconcile, `totalsIfConfirmed` can show the resulting VAT, gross total and balance. For a redistribution across rates, `groupVatIfConfirmed` can also show the tax for that group. These are absolute totals. Two rules can flag the same group, so count each change once.

Use `deliveryReadiness(validate(xml))` to see what still needs checking. A buyer address in a file does not prove the buyer can receive that format. Confirm support with your access point. Keep the delivery receipt separate from approval. To record approval locally, [match a verified buyer reply to the invoice](adapters/OUTCOMES.md). A payment event alone cannot establish approval.

Use `mode: 'strict'` to keep strict errors and see the estimate too. Omitting
the option keeps the existing response. For managed checks import from
`@attestwire/en16931/hosted` and await the call. Use XML without a saved record.

- February 29, 2026 does not exist. KoSIT's CII format 102 check allows days 01–31 in every month. UBL requires a real date. Confirm the actual issue date.
- XRechnung treats unrecognised units (BR-CL-23) and item ID schemes (BR-CL-21) as warnings. Correct the code even if the file passes.

`verdicts.strictValid` and `verdicts.kositAccepted` are separate. Outside
standalone XRechnung 3.0 XML the estimate is null on readable local documents
and strict rules apply. Unreadable files have no estimate. Compatibility mode
only changes these specific findings, including impossible CII issue dates.
It models KoSIT 1.6.3 with XRechnung 3.0.2. For an actual KoSIT run,
use [hosted verification](https://api.attestwire.com/docs#hosted-proof).

## Keep your existing PDF workflow

[Compare a synthetic invoice locally and online](https://attestwire.com/pricing?utm_source=npm_readme&utm_content=compare#compare).
For your own document call `await compareValidation(invoice)` from the hosted
import above. That sends one copy to the managed API and compares the verdict
with your installed engine. Completed managed checks use one document.

### Native E-Invoice-EU and pdf-lib adapters

Already use E-Invoice-EU or pdf-lib?
Pass your existing InvoiceService or PDFDocument directly. No extra dependencies
are added to the validator. Get your free managed key for
[pdf-lib](https://attestwire.com/pricing?utm_source=npm_readme&utm_content=pdf-lib#keyform)
or [E-Invoice-EU](https://attestwire.com/pricing?utm_source=npm_readme&utm_content=e-invoice-eu#keyform).
Run the [complete example](https://github.com/attestwire/en16931/tree/main/examples/native)
locally with Node 22 or later.

```sh
npm install @attestwire/en16931 @e-invoice-eu/core pdf-lib
node node_modules/@attestwire/en16931/examples/native/run.mjs
```

```js
import { generateAndValidate, generateAndValidateHosted } from '@attestwire/en16931/e-invoice-eu'
import { validatePdf, validatePdfHosted } from '@attestwire/en16931/pdf-lib'

// Choose one check for your workflow. Both examples stay local.
const { document, validation } = await generateAndValidate(service, invoice, { format: 'CII', lang: 'en' })
const pdfCheck = await validatePdf(pdfDoc) // an existing hybrid invoice
```

For current managed rules, set `ATTESTWIRE_API_KEY` server-side and use the
corresponding `generateAndValidateHosted` or `validatePdfHosted` call. This
sends the generated file or PDF snapshot to Attestwire. Each completed check
uses one document. To check signed files, pass original bytes to `validate`
without opening and saving them in a PDF editor.

### Preserve a matching ordinary PDF

```js
import { preservePdfLayout } from '@attestwire/en16931/pdf-lib'
import { preserveInvoiceLayout } from '@attestwire/en16931/e-invoice-eu'
import { processBatch } from '@attestwire/en16931/hosted'
import { writeFile } from 'node:fs/promises'

// Choose one. Both require explicit HostUp consent and are unavailable under existing DPAs.
const options = { processor: 'hostup-no-dpa' }
const result = await preservePdfLayout(pdfDoc, xml, options)
// Or generate CII directly from E-Invoice-EU and keep your original PDF.
// const result = await preserveInvoiceLayout(service, invoice, pdfBytes, options)
await writeFile('hybrid.pdf', result.bytes)
```

These calls send the PDF and matching Factur-X EN 16931 CII XML to Attestwire
after strict local XML validation. Check the visible amounts against the XML.
Layout conversion requires Starter, Scale or explicit prepaid use.
For batches use `for await (const item of processBatch(jobs, options))` with
jobs like `{operation:'layout',pdf:original,xml}`, `{operation:'verify',document:original}`
or `{operation:'generate',invoice}`. Save each result by zero-based index before
continuing. Invalid inputs can return an error item. Transport, throttling and
quota errors stop the stream. Reconcile usage before retrying. Each operation
uses its normal quota. Set `prepaid: true` to use purchased credits explicitly.

### Review and repair XML locally

[Check an XML file](https://attestwire.com/playground#own) to preview code
corrections, apply them to a copy, rerun strict validation and download the
result. Dates, amounts and identities always require human review. Signed XML
and PDFs are excluded from editing.

### French offline document verification

```js
import { installFrenchRules, verifyFrenchInvoice } from '@attestwire/en16931/proof'
await installFrenchRules('./fr-rules') // one-time setup
const report = await verifyFrenchInvoice(bytes, { rulesDir: './fr-rules' })
console.log(report.valid, report.findings, report.profile, report.version)
```

For XML or a Factur-X PDF with embedded XML. Requires JDK 17+ and the existing
`KOSIT_JAR` for Saxon. Runs FNFE Flux 2 schema, profile and French business rules
locally. E-reporting and certification are outside its scope.
[French validation guide](https://github.com/attestwire/en16931/blob/main/proof/FRANCE.md).

### French domestic B2B preflight

```js
import { checkFrenchInvoice, lookupFrenchCompany } from '@attestwire/en16931/hosted';
const preflight = await checkFrenchInvoice(invoice, 'S1'); // ordinary service, offline
if (preflight.passed) console.log(await lookupFrenchCompany(invoice.buyer.legalRegistrationId));
```

Check billing context, identifiers, dates, VAT rates, document references and
routing. These preflight checks do not certify the final XML, file a return or
confirm platform enrollment. The optional company lookup sends the identifier
to Attestwire and the French company register. A definitive answer costs one
document. Unavailable results cost nothing.
[French registration checks](https://attestwire.com/pricing?utm_source=npm_readme&utm_content=france#keyform).

## The problem

Your customer’s accounting software may reject an electronic invoice if a required detail is missing or the totals disagree. The rejection message can be hard to act on. For example, a missing buyer reference in an XRechnung invoice may produce this message.

```text
[BR-DE-15]-Das Element „Buyer reference“ (BT-10) muss übermittelt werden.
```

It does not say what a buyer reference is, who gives you one, or what to do if
you do not have one.

## What it does

**1. Find out why an invoice failed.** Check the export on your computer. The command below uses Node.js and may download the package from npm.

```console
$ npx @attestwire/en16931 invoice-0142.xml
FAIL invoice-0142.xml  UBL · xrechnung-ubl
  ✗ error BR-DE-15 (BT-10)
    XRechnung requires a buyer reference (BT-10). For German public-sector buyers this is the Leitweg-ID; business buyers may supply any reference, but the field must be present.
    fix: Ask your client for their Leitweg-ID (public sector) or an order/customer reference, and set buyerReference.
    at:  /ubl:Invoice/cbc:BuyerReference  (nearest element in the file: <ubl:Invoice>, line 2)
    https://attestwire.com/rules/BR-DE-15
  ✗ error BR-DE-7 (BT-43)
    XRechnung requires the element "Seller contact email address" (BT-43). The seller contact group is present but incomplete — BR-DE-5, BR-DE-6 and BR-DE-7 each make one part of it mandatory, so supplying two of the three still fails.
    fix: Set seller.contact.email to a monitored mailbox — this is where the authority sends invoice queries.
    at:  /ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cac:Contact/cbc:ElectronicMail  (nearest element in the file: <cac:Contact>, line 32)
    https://attestwire.com/rules/BR-DE-7

1 document: 0 passed, 1 failed (2 errors, 0 warnings).
```

Each problem says what is missing, why the rules want it, what to do, and where
in the file it belongs, with a link to a page about the rule. The codes
(`BR-DE-15`, `BT-10`) are there so you can look them up, not because you need
to know them; [Words you will meet](#words-you-will-meet) explains them.
Point it at a folder and it checks every `.xml` and `.pdf` inside.
**[Try it in your browser →](https://attestwire.com/playground)** (the
playground is this package running in the page: your invoice never leaves the
tab).

**2. Send e-invoices from your own software.** Describe the invoice as a plain
object (seller, buyer, lines, VAT) and get the XML back. Totals are calculated
from the lines, never copied, and the same object is checked against the rules
before you send anything. Say what happened ("a service to a business in
another EU country") and the right VAT codes are filled in for you.
[Quickstart](#quickstart).

**3. Check the invoices you receive.** Hand over the file as it arrived, XML or
a PDF with the XML inside, and get the invoice back as an object, with
anything wrong in it listed. [Recipes](#recipes).

**Not writing JavaScript?** The same engine is behind the
[Attestwire API](https://api.attestwire.com/docs), with clients for
[Python](https://pypi.org/project/attestwire/) (`pip install attestwire`) and
[PHP](https://packagist.org/packages/attestwire/attestwire-php)
(`composer require attestwire/attestwire-php`). Both create invoices, as XML or
as a finished Factur-X / ZUGFeRD PDF, and check the ones you receive; any
other language can send the same HTTP requests.

The package runs anywhere JavaScript runs: Node 18 or later, Deno, Bun, Cloudflare
Workers and the browser. No Java, no server, no account, zero dependencies,
and the main import makes no network call, so invoices stay in your process.

## Get a PDF from Node.js

Only the optional hosted import sends invoice data to Attestwire. Keep keys on the server. Supply a Factur-X EN 16931 invoice object or omit the profile. Other profiles are rejected before upload.

```js
import { generatePdf } from '@attestwire/en16931/hosted';
import { writeFile } from 'node:fs/promises';

// Set ATTESTWIRE_API_KEY on the server. Use synthetic data with the shared demo key.
// Set invoice.profile to 'facturx-en16931' or omit it. Other profiles fail before upload.
const bytes = await generatePdf(invoice, { apiKey: 'demo' });
await writeFile('preview.pdf', bytes);
```

[Try the sample](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=pdf_preview#facturx-pdf) or [get your own key](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=managed_validation#keyform). With the environment variable set, call `await generatePdf(invoice)`. For preview UIs, `generatePdfWithDetails(invoice)` returns `{ bytes, preview, upgradeUrl }`. Paid keys remove the watermark. Options include `pdf: { language: 'de', paymentQr: true }`, logo and paymentLink inside pdf, and a top-level AbortSignal. Requests default to a 30 second timeout and never retry automatically. HTTP errors carry status, details and retryAfter.

## Keep your layout and verify the result

Already have a PDF from your billing system? Send the original and matching EN 16931 CII XML to Attestwire. The first request returns a hybrid invoice. The second checks its XML with KoSIT and its PDF/A-3b conformance with veraPDF.

These optional beta endpoints use HostUp. The processor header opts in. Do not use them under an existing DPA. Keep your key on the server. See [file limits and processing details](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof).

```sh
curl -fsS https://api.attestwire.com/v1/layout -H "Authorization: Bearer $ATTESTWIRE_API_KEY" -H "Attestwire-Processor: hostup-no-dpa" -F pdf=@original.pdf -F xml=@invoice.xml -o hybrid.pdf
curl -fsS https://api.attestwire.com/v1/verify -H "Authorization: Bearer $ATTESTWIRE_API_KEY" -H "Attestwire-Processor: hostup-no-dpa" -H "Content-Type: application/pdf" --data-binary @hybrid.pdf
```

Use a text-based invoice PDF up to 8 pages and 5 MiB, plus type 380 CII XML up to 1 MiB. Compare the visible invoice with the XML before sending. Read `pageCheck.action` as well as `kosit.accepted` and `veraPDF.compliant`. Both standards checks can pass when the printed number differs. A status of `found` means values appear in the text. It cannot confirm their labels. For `review`, `unreadable` or a missing result, compare the pages manually. HTTP 200 means the checks ran.

| [Hosted plans](https://attestwire.com/pricing?utm_source=npm_readme#plans) | Documents/month | Monthly | Annual | Layout and verification attempts/day |
| --- | ---: | ---: | ---: | ---: |
| Free | 100 | €0 | — | — |
| Solo | 1,000 | €9 | — | — |
| Starter | 5,000 | €29 | €290 | 20 |
| Scale | 50,000 | €99 | €990 | 100 |

Prices exclude applicable VAT. Generated PDFs carry a watermark on Free. The two beta endpoints share the daily limit per key. Each successful conversion and each completed verification report uses one monthly document, including a report that finds errors. The two calls above use two documents.

## Independent checks and existing layouts

Optional Node tools for trusted local files. These calls run on your machine. Never expose them directly to uploads. The normal validator and hosted client do not require Python or Java.

```js
import { verifyInvoice, attachInvoice } from '@attestwire/en16931/proof';
await verifyInvoice('invoice.pdf');
await attachInvoice('invoice.xml', 'original.pdf', 'hybrid.pdf');
```

Install the dependencies in a virtual environment with `python -m pip install -r node_modules/@attestwire/en16931/proof/requirements.txt` and set ATTESTWIRE_PYTHON to its Python executable. Also install Java and Poppler pdftotext. Set KOSIT_JAR and VERAPDF_JAR to the standalone [KoSIT](https://github.com/itplr-kosit/validator/releases) and [veraPDF](https://verapdf.org/software/) CLI jars, and KOSIT_CONFIG to an extracted [configuration](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases) directory containing scenarios.xml. Tested with Python 3.11, Java 26, KoSIT 1.6.3, XRechnung 3.0.2 (2026-08-31) and veraPDF 1.30.4.

Verification accepts standalone XML or PDF/A-3b with factur-x.xml and an Alternative relationship. Layout mode requires an unsigned text-based PDF/A-3b without forms, attachments or extension schemas and matching EN 16931 CII type 380. The output path must be unused. The tool checks visible identifiers, parties, currency and totals. Reconcile all fields and line items before sending. Text matches cannot prove agreement and verification cannot guarantee recipient acceptance.

## What it does not do

- **The offline engine leaves PDF creation to the hosted API.** A ZUGFeRD or
  Factur-X invoice is a PDF with the XML attached inside it. This package
  writes the XML and reads the PDF.
  [`POST /v1/generate?format=pdf`](https://api.attestwire.com/docs#facturx-pdf)
  on the [Attestwire API](https://api.attestwire.com/docs) returns the whole
  Factur-X / ZUGFeRD PDF, as PDF/A-3B, from the same invoice object
  (watermarked on the free plan). [Preview a sample](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=pdf_preview#facturx-pdf) or [remove the watermark from €9/month](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=pdf_production#plans). [Why it is not in the package](#the-pdf-read-never-written).
- **It does not check that a PDF is a valid PDF/A.** It checks the invoice XML
  inside a Factur-X or ZUGFeRD PDF and what the PDF says about it; whether the
  PDF itself conforms requires a separate check. [Attestwire verification](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof) runs veraPDF for PDF/A-3b.
- **It does not send invoices.** No Peppol connection, no email.
- **It is not the official checker.** It is a fast one that explains itself,
  and it is tested against the official ones: the files it generates are
  accepted by KoSIT, the German government's validator. But it checks the
  invoice as it reads it, not every byte of the XML, so a file it passes can in
  principle still be rejected. Where the receiver's verdict is what counts, run
  KoSIT as well ([Conformance](#conformance)). What is known to be missing is
  listed in [Not implemented yet](#not-implemented-yet).

## Words you will meet

| Term | What it means |
| --- | --- |
| **EN 16931** | The European standard for an e-invoice: the list of details an invoice carries, and the rules they must satisfy. Every format below builds on it. |
| **XRechnung** | Germany's version of EN 16931, with extra rules of its own (the `BR-DE-*` ids). German public-sector buyers require it, and businesses accept it too. |
| **ZUGFeRD / Factur-X** | The German and French names for one format: an ordinary PDF a person can read, with the invoice XML attached inside it for software. |
| **Peppol** | A network that delivers e-invoices between businesses, used in Belgium and across Europe and beyond, with rules of its own (`PEPPOL-*` ids) on top of EN 16931. |
| **UBL and CII** | The two XML languages an EN 16931 invoice can be written in. Same content, different tags. Peppol uses UBL, ZUGFeRD and Factur-X use CII, and XRechnung allows either. |
| **BT-10, BG-4** | Numbers the standard gives each detail. A BT ("business term") is one field, such as BT-10, the buyer reference. A BG ("business group") is a set of them, such as BG-4, the seller. |
| **BR-16, BR-DE-15** | Rule ids. `BR-` rules come from EN 16931, `BR-DE-` from XRechnung, `PEPPOL-` from Peppol, and `ATW-` are this library's own. Each finding links to a page that explains its rule. |
| **Leitweg-ID** | The routing number a German public-sector buyer gives you so the invoice reaches the right office. It goes in the buyer reference, BT-10. |
| **KoSIT** | The German agency that maintains XRechnung and publishes the official Java validator for it. |
| **Schematron** | The language the official rules are written in. "The schematron" means the official rule files. |

## Recheck a benchmark after an upgrade

Use a clean checkout of this release with Node.js 22, npm, Python 3 and curl. Run `npm ci` and `npm run build`, then `npm run benchmark:external`. The command downloads public Invoice Bench and KoSIT examples. It checks the case index and file hashes and compares verdicts and expected rules. Two of the 561 files have no reference verdict. The command reports counts for the other 559. It runs no customer files and needs no account.

[Check which versions five projects reference](https://github.com/attestwire/en16931/actions/workflows/external-benchmarks.yml) or run `node scripts/benchmark-versions.mjs`. The records can lag behind releases. For a fresh comparison against four validators, [repeat the release benchmark](scripts/replay/README.md).

## What it covers

| Format | Syntax | Generate | Read | Validate |
| --- | --- | :---: | :---: | :---: |
| XRechnung 3.0 | UBL 2.1 | ✅ | ✅ | ✅ |
| XRechnung 3.0 | CII D16B | ✅ | ✅ | ✅ |
| Peppol BIS Billing 3.0 | UBL 2.1 (CII optional) | ✅ | ✅ | ✅ |
| Factur-X / ZUGFeRD, EN 16931 profile | CII inside a PDF/A-3 | the XML payload | ✅ from the PDF | ✅ |
| EN 16931 core | UBL 2.1 or CII D16B | ✅ | ✅ | ✅ |

Invoices and credit notes in all of them. 427 rule IDs from the standards (EN 16931
core, the XRechnung CIUS and Peppol BIS 3.0, including every `BR-CL-*` code list
in full), plus 43 findings of the library's own (the `ATW-` ids): input the XML
could not carry faithfully, what a UBL credit note cannot hold, the business
facts it turns into codes, and a Leitweg-ID, IBAN, BIC, SIREN or SIRET with the
wrong form or check digits ([Identifier checks](#identifier-checks)). Totals are
computed from the lines. Check the result against your ledger. It also sorts every finding the way the German BMF
letter of October 2025 does for the business receiving the invoice
([Findings for invoice recipients](#findings-for-invoice-recipients)).

## Quickstart

```bash
npm install @attestwire/en16931
```

### Switch to managed validation

The main import stays synchronous and offline. For a server that should use
Attestwire's deployed rules, set `ATTESTWIRE_API_KEY` in your secret store,
change the import and await the call. [Create a free key](https://attestwire.com/pricing?utm_source=npm_readme#keyform).

```js
import { validateInput, validate } from '@attestwire/en16931/hosted';

const result = await validateInput(invoice);
console.log(result.valid, result.errors, result.provenance.ruleset);
// For an XML string, XML bytes or Factur-X PDF bytes, use await validate(bytes).
```

On the 80th and 100th free documents each month, the hosted validation result
and `generatePdfWithDetails` can include `quotaNotice` with `message` and
`upgradeUrl`. The last free check succeeds. Further document requests return
HTTP 429 until reset or upgrade. No automatic checkout or logging.

The hosted client sends the input to Attestwire. A completed validation uses
one document, even if invalid. HTTP errors including unreadable documents
throw `AttestwireError` with `status`, `details` and `retryAfter`. Transport
failures propagate. No automatic retries. Findings may be capped as indicated
by `findings_truncated`. Hosted file responses omit the parsed invoice. Keep
the main import if you need that object or offline processing.

### Upgrade checks and accuracy alerts

**Catch rule changes before your next invoice.** Copy `examples/accuracy.yml` from the installed package into `.github/workflows/`. Put fictional XML examples in `test/invoices/*.xml`. On Mondays it checks the public advisories and compares your local examples with the pinned candidate. Update that pin when you review another release. Enable GitHub failure notifications. GitHub runner charges may apply. Nothing upgrades automatically.

For a weekly comparison against the current managed rules, copy `examples/managed-review.mjs` into `scripts/`, put 1 to 20 fictional XML files in `test/synthetic/` and set the GitHub Actions secret `ATTESTWIRE_API_KEY` and variable `ATTESTWIRE_MANAGED_REVIEW=enabled`. Use a trusted private repository. This sends up to 20 fictional invoices to Attestwire per run. Each completed check uses one document, even when invalid. Leave the variable unset for local comparisons only. Exit 1 means the verdict or rule IDs differ. Exit 2 means the comparison could not finish. Review the affected example before changing production.

Install version 1 explicitly with `npm install @attestwire/en16931@^1`. From
0.15.1 the existing exports, local verdicts and CLI validation stay the same.
In 1.x breaking changes to documented interfaces require a major release.
Corrections can change verdicts. Review those changes with representative
passing and failing invoices before deploying a new lockfile.

```sh
npx en16931 --check-updates
# Check a different stable release, including an older integration
npx en16931 --check-updates 0.14.1
# Compare against a trusted baseline already installed in a separate directory
npx en16931 --compare ./baseline/node_modules/@attestwire/en16931 test/invoices/*.xml
```

Only the explicit update check fetches the public [advisory feed](https://api.attestwire.com/v1/accuracy).
Matching happens locally. By default the check sends no version, key or invoice. Exit 1 means an
applicable notice or a version outside coverage. A routine update alone exits
0 with `upgradeAvailable` in JSON. Exit 2 means the check could not complete.
Coverage starts with 0.14.0. Version 0.14.1 corrected VAT rounding and 0.15.0
added XML structural checks and category B support.

Comparison executes both installed engines locally. Use only trusted packages.
Pass explicit XML, PDF or invoice JSON files. Output lists changed input positions
(starting at 1), verdicts and rule IDs grouped by severity. Exit 1 means a change,
0 means parity and 2 means incomplete. The check does not compare generated files
or diagnostic wording. [Automate the checks in GitHub Actions](https://github.com/attestwire/en16931/blob/main/examples/accuracy.yml)
and adjust the sample paths and pinned candidate for your project. Enable failure
notifications for the workflow. Older installations need no runtime changes.

**Optional version sharing.** Leave both settings off to keep the installed version out of these requests. You still get the same advisories and managed verdicts.

To help Attestwire decide which releases need support, the deployment owner can set either variable to `owner-approved-v1` in a protected environment with `NODE_ENV=production`.

- `ATTESTWIRE_SHARE_ACCURACY_VERSION` sends the installed engine name and version when you run `--check-updates` without an argument. We count requests without an account ID.
- `ATTESTWIRE_SHARE_MANAGED_VERSION` adds the engine name and version to hosted validation requests on your API account. This lets us compare first verdicts, later versions and paid use.

Remove a setting to stop. CI and `DO_NOT_TRACK=1` disable both. Neither option makes a separate request. Keep these settings outside the agent’s control.

**Which function.** Checking a file you already have (UBL, CII, or a Factur-X /
ZUGFeRD PDF)? Call `validate(bytes)`, shown under [Recipes](#recipes).
Building an invoice from your own data? Fill in an `InvoiceInput` object, check
it with `validateInput`, as below, and only then write the XML with
`generateXRechnungUBL` or `generateCii`. The generators do not validate.

### 1. Validate an invoice

A conformant XRechnung, as small as validity allows. Every identifier here is
synthetic; the IBAN is the test IBAN used throughout German banking
documentation.

```ts
import { validateInput, type InvoiceInput } from "@attestwire/en16931";

const invoice = {
  profile: "xrechnung-ubl",
  invoiceNumber: "2026-000142",
  issueDate: "2026-08-09",
  currency: "EUR",
  buyerReference: "04011000-1234512345-06", // Leitweg-ID
  deliveryDate: "2026-08-31",
  seller: {
    name: "Acme GmbH",
    vatId: "DE123456789",
    address: { line1: "Chausseestr. 1", city: "Berlin", postalCode: "10115", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
    contact: { name: "Buchhaltung", phone: "+49 30 1234567", email: "rechnungen@acme.example" },
  },
  buyer: {
    name: "Stadt Bonn",
    address: { line1: "Berliner Platz 2", city: "Bonn", postalCode: "53111", countryCode: "DE" },
    electronicAddress: { schemeId: "0204", value: "04011000-1234512345-06" },
  },
  payment: { meansCode: "58", iban: "DE02120300000000202051" },
  lines: [
    { id: "1", description: "Consulting, August 2026", quantity: 10, unitCode: "HUR", unitPrice: 150, vatCategory: "S", vatRate: 19 },
  ],
} satisfies InvoiceInput;

const result = validateInput(invoice);

console.log(result.valid, result.errors.length); // true 0
```

That object is the whole input contract. Keep the `satisfies InvoiceInput`:
`profile` is a union of five string literals, and without it TypeScript widens
`"xrechnung-ubl"` to `string` and the call no longer compiles. The same object
feeds both generators: `generateXRechnungUBL(invoice)` returns UBL 2.1 XML, and
`generateCii({ ...invoice, profile: "xrechnung-cii" })` returns CII.

**Before you export Peppol XML**, choose the format your buyer expects.
Use `validateInput(invoice, { syntax: "ubl" })` or `{ syntax: "cii" }` to catch
format-specific problems before you send the file. For example, a German
domestic UBL invoice may need more contact details. XRechnung and Factur-X
use the format set by their profile. Check the final XML with `validate(xml)`
and review warnings before sending. A buyer can still apply additional checks.

When generating from JSON, check any VAT rate with more than two decimal
places against your ledger. The generator rounds VAT rates to two places,
which can change the tax amount. Check `result.warnings` for
`ATW-VAT-RATE-ROUNDED`. A discount percentage can keep more digits.

**Check the delivery address too.** An invoice can pass validation and still
fail delivery. For Peppol, confirm the registered scheme and address with
your trading partner. If your export uses email (EM), replace both fields.
For Finnish scheme `0216`, `ATW-OVT-INVALID` warns when the address does
not match the OVT format. The offline check cannot confirm registration
or delivery.

**Need a finished Factur-X or ZUGFeRD PDF?** [Download a sample PDF](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=pdf_preview#facturx-pdf) with fictional data.
No account required. For your own invoice, send JSON to the optional hosted API
with `POST /v1/generate?format=pdf` and `profile: "facturx-en16931"`.
[Unwatermarked PDFs start at €9/month](https://attestwire.com/pricing?utm_source=npm_readme&utm_campaign=pdf_preview).
The default import and CLI validation stay offline.

### 2. Take one field out

Remove the buyer reference (BT-10, the Leitweg-ID a German public-sector buyer
requires) and you get a rejection that names the rule and tells you what to do:

```ts
const { buyerReference, ...missingReference } = invoice;

const rejected = validateInput(missingReference);

console.log(rejected.valid, rejected.errors.map((e) => e.rule)); // false [ 'BR-DE-15' ]
```

`rejected.errors[0]` is this object, in full:

```json
{
  "rule": "BR-DE-15",
  "field": "BT-10",
  "severity": "fatal",
  "message": "XRechnung requires a buyer reference (BT-10). For German public-sector buyers this is the Leitweg-ID; business buyers may supply any reference, but the field must be present.",
  "fix": "Ask your client for their Leitweg-ID (public sector) or an order/customer reference, and set buyerReference.",
  "example": "\"buyerReference\": \"04011000-1234512345-06\"",
  "xpath": "/ubl:Invoice/cbc:BuyerReference",
  "docsUrl": "https://attestwire.com/rules/BR-DE-15"
}
```

Both snippets, their `console.log` output and that JSON are executed and
type-checked against this build on every test run
(`src/readme-quickstart.test.ts` in the repository), so this page cannot drift
from the library.

## Say what happened, not the code

EN 16931 states VAT as codes. Your system knows that the customer is a
business in France; the standard wants `AE`, `VATEX-EU-AE` and
"Steuerschuldnerschaft des Leistungsempfängers". State the fact as
`vatScenario`, and leave out the payment means code when there is an IBAN, and
the engine writes the codes:

```ts
import { applyDefaults, generateXRechnungUBL, validateInput, type InvoiceFacts } from "@attestwire/en16931";

const facts = {
  profile: "xrechnung-ubl",
  invoiceNumber: "2026-000143",
  issueDate: "2026-08-09",
  currency: "EUR",
  buyerReference: "PO-FR-2026-0088",
  deliveryDate: "2026-08-31",
  vatScenario: "intra-eu-services", // a service to a business in another EU member state
  seller: {
    name: "Acme GmbH",
    vatId: "DE123456789",
    address: { line1: "Chausseestr. 1", city: "Berlin", postalCode: "10115", countryCode: "DE" },
    electronicAddress: { schemeId: "9930", value: "DE123456789" },
    contact: { name: "Buchhaltung", phone: "+49 30 1234567", email: "rechnungen@acme.example" },
  },
  buyer: {
    name: "Client Exemple SARL",
    vatId: "FR12345678901",
    address: { line1: "12 rue de la République", city: "Lyon", postalCode: "69001", countryCode: "FR" },
    electronicAddress: { schemeId: "9957", value: "FR12345678901" },
  },
  payment: { iban: "DE02120300000000202051" }, // no meansCode: a euro payment to a SEPA IBAN is "58"
  lines: [{ id: "1", description: "Consulting, August 2026", quantity: 8, unitCode: "HUR", unitPrice: 175 }],
} satisfies InvoiceFacts;

const result = validateInput(facts);
console.log(result.valid, result.information.map((n) => n.rule)); // true [ 'ATW-VAT-SCENARIO-APPLIED', 'ATW-PAYMENT-MEANS-INFERRED' ]

const { invoice } = applyDefaults(facts);
console.log(invoice.lines[0]?.vatCategory, invoice.vatExemptionReasonCodes); // AE { AE: 'VATEX-EU-AE' }

const xml = generateXRechnungUBL(facts); // byte for byte generateXRechnungUBL(invoice)
```

`validateInput`, `generateXRechnungUBL` and `generateCii` all apply
`applyDefaults` first, so the document is byte for byte the one the explicit
codes produce; the test suite proves it for every scenario in both syntaxes.
`applyDefaults(facts)` gives you that explicit invoice, to store or inspect,
with one `information` note per thing it filled in (`ATW-VAT-SCENARIO-APPLIED`,
`ATW-PAYMENT-MEANS-INFERRED`). The same notes come back in `validateInput`'s
`information`, which never affects `valid`. `applyVatScenarios` is the VAT half
on its own.

| `vatScenario` | Category, rate | BT-121 | BT-120 for a seller in DE or AT · FR · elsewhere | The invoice must also state |
| --- | --- | --- | --- | --- |
| `"domestic"` | S, your `vatRate` | — | — | a `vatRate` on each line; it is never guessed |
| `"intra-eu-goods"` | K, 0 | `VATEX-EU-IC` | Steuerfreie innergemeinschaftliche Lieferung · Exonération de TVA, article 262 ter I du CGI · Intra-Community supply | both parties' VAT identifiers, `deliverTo.countryCode`, and `deliveryDate` or `invoicingPeriod` |
| `"intra-eu-services"` | AE, 0 | `VATEX-EU-AE` | Steuerschuldnerschaft des Leistungsempfängers · Autoliquidation · Reverse charge | both parties' VAT identifiers |
| `"export"` | G, 0 | `VATEX-EU-G` | Steuerfreie Ausfuhrlieferung · Exonération de TVA, article 262 I du CGI · Export outside the EU | the seller's VAT identifier |
| `"small-business-exemption"` | E, 0 | `VATEX-FR-FRANCHISE` in France; none in Germany | Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG · TVA non applicable, article 293 B du CGI · refused | a seller in Germany or France, with a tax number or VAT identifier |

A seller in Austria gets the German texts, except that the small-business
exemption there is not § 19 UStG and is refused, as everywhere outside
Germany and France.

- **Where it goes.** On the invoice, `vatScenario` is the default for every
  line, document level allowance and document level charge. On one of those,
  it overrides the default.
- **What you state wins.** A `vatCategory`, `vatRate`, or
  `vatExemptionReasons` / `vatExemptionReasonCodes` entry you give is kept. An
  item that states a category under the invoice's default keeps it; an item
  whose own `vatScenario` and own `vatCategory` disagree is the fatal
  `ATW-VAT-SCENARIO-CONFLICT`, because one of the two is wrong and nothing
  downstream can tell which.
- **Missing facts are reported, never invented.** Each is a fatal
  `ATW-VAT-SCENARIO-FACT-MISSING` naming the scenario and the field, beside
  the regulation's own finding (`BR-IC-12` and so on) where it has one. The
  reverse charge asks for both VAT identifiers even though `BR-AE-02` accepts a
  tax or legal registration number, because Article 226(3) and (4) of the VAT
  Directive require them. A misspelt scenario is `ATW-VAT-SCENARIO-UNKNOWN`,
  with the one it most likely meant.
- **The payment means code** (BT-81) is inferred only when `payment.meansCode`
  is absent: `"59"` for a direct-debit mandate reference on a euro invoice
  (`"49"` otherwise), else, with an IBAN, `"58"` for a euro invoice paid to an
  IBAN in the SEPA scheme (EPC409-09, version 8.0) and `"30"` otherwise. An
  empty string is a stated value, and a file read by `validate()` always
  states one, so files are judged exactly as before.
- **It is not a tax engine.** You decide which scenario applies; the engine
  makes sure that decision is encoded correctly. Domestic reverse charge (such
  as § 13b UStG), triangulation, distance sales and exempt or zero-rated
  domestic supplies have no scenario: state their codes as before.
- **Types.** `InvoiceFacts` is `InvoiceInput` with `vatCategory` and
  `payment.meansCode` optional. Functions typed `InvoiceInput`, such as
  `computeTotals`, want the explicit form: `applyDefaults(facts).invoice`.

### The small-business exemption, and where its codes come from

Tracker threads show real confusion here, so each choice rests on the source
that decides it, and the sources are also cited in `src/vat-scenarios.ts`.

- **Germany, § 19 UStG.** Category E at rate 0, with no BT-121 code: the CEF
  VATEX list has none for Germany. Category E is KoSIT's own answer
  ([XRechnung change request 32](https://projekte.kosit.org/xrechnung/xrechnung/-/issues/32),
  implemented in XRechnung 1.2: BT-118 `E`, BT-119 `0`), and since 1 January
  2025 § 19 Abs. 1 UStG says outright that the turnover "ist steuerfrei". The
  sources disagree on the wording, and this build follows the most
  authoritative. KoSIT's request proposed "Kein Ausweis von Umsatzsteuer, da
  Kleinunternehmer gemäß § 19 UStG", and common practice writes "Gemäß § 19
  UStG wird keine Umsatzsteuer berechnet."; both describe the regime before
  2025, when the tax was merely not levied. The law now requires a note that
  "die Steuerbefreiung für Kleinunternehmer gilt" (§ 34a Satz 1 Nr. 5 UStDV),
  and the Federal Ministry of Finance accepts any wording that names that
  exemption unambiguously (letter of 18 March 2025, III C 3 - S
  7360/00027/044/105, UStAE 14.7a Abs. 1). The text written is therefore
  "Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG", in the regulation's
  own words. To write another, set `vatExemptionReasons.E`.
- **France, franchise en base.** Category E at rate 0, `VATEX-FR-FRANCHISE`
  ("France domestic VAT franchise in base" in the CEF VATEX list, which this
  build ships for `BR-CL-22`), and the mention "TVA non applicable, article 293
  B du CGI" that BOFiP BOI-TVA-DECLA-40-10-20 § 50 prescribes. No French rule
  ties the code to a category, so EN 16931 decides, and it leaves only E:
  `BR-Z-10` forbids any exemption reason on Z, and `BR-O-10` reserves O's for
  "not subject to VAT". At least one vendor documents a mapping to Z; carrying
  the code there fails `BR-Z-10`.
- **Anywhere else** the scenario is refused with
  `ATW-VAT-SCENARIO-UNSUPPORTED`, and nothing is filled in: each member state
  runs its own scheme with its own wording.

### A credit note from the original

```ts
import { createCreditNote } from "@attestwire/en16931";

const creditNote = createCreditNote(invoice, {
  invoiceNumber: "2026-G00021",
  issueDate: "2026-09-01",
  reason: "Beratung nicht erbracht.",
});
console.log(creditNote.invoiceTypeCode, creditNote.precedingInvoices); // 381 [ { invoiceNumber: '2026-000143', issueDate: '2026-08-09' } ]
```

The credit note references the original (BT-25, BT-26), keeps its profile,
parties, currency, payment details, references and delivery details, and
credits the lines you list in `lines` (all of them by default) with their
positive quantities and amounts: the type code, 381, is what says the money
goes back. What belongs to the original's settlement stays behind: the due
date, the VAT point date, the paid and rounding amounts, declared totals and
attachments. Document level allowances and charges, and the VAT total in the
accounting currency (BT-111), travel only with a full credit, because splitting
them over some of the lines is not something a library can decide. A line id
the original does not have throws a `RangeError` rather than crediting less
than you meant. The generators emit a UBL `CreditNote` or a CII document with
`TypeCode` 381, as for any credit note.

The snippets in this section are executed and type-checked on every test run
too (`src/readme-facts.test.ts`).

## Command line

Check invoices you already have, no code required:

```bash
npx @attestwire/en16931 invoice.xml
npx @attestwire/en16931 invoices/          # every .xml and .pdf, recursively
npx @attestwire/en16931 factur-x.pdf       # the CII payload, and the PDF around it
```

Exit status is 0 when every document passes, 1 when any fails and 2 on a usage
error, so it drops straight into a script or a CI step. A file it cannot read
counts as a failure, never a skip. Every finding names the line in your file:
the element itself when it is there, and where it belongs when it is missing,
in the file's own syntax (UBL or CII). `--short` prints one line per finding,
`--quiet` only failures, `--json` machine-readable output; `--fail-on warning`
fails on warnings too, `--profile <name>` judges every document against one
profile, and `--large` accepts invoices past the default size limits (about
3,000 lines). `npx @attestwire/en16931 --help` lists the rest.

Besides the rules, it reports problems with the file itself: not an invoice,
not readable in the encoding it declares, too large, or a PDF with no invoice
inside. Those carry an `AW-` id; [Findings about the file](#findings-about-the-file)
lists them.

On GitHub, the
[Validate E-Invoice action](https://github.com/attestwire/validate-einvoice-action)
runs the same engine offline on every pull request, annotates the failing files
and can emit SARIF:

```yaml
- uses: attestwire/validate-einvoice-action@v1
  with:
    files: invoices/**/*.xml
```

## Recipes

**Why did my customer's platform reject this file?** Hand it over as it is. UBL,
CII and Factur-X / ZUGFeRD PDFs are told apart from their bytes, the declared
encoding is honoured, and every finding says which line of the file it is about:

```ts
import { readFile } from "node:fs/promises";
import { validate } from "@attestwire/en16931";

const result = validate(await readFile("invoice.xml")); // or invoice.pdf

for (const e of result.errors) console.log(`line ${e.location?.line}`, e.rule, e.fix);
```

`validate` never throws for anything about the file. A ZIP, an HTML login page
or a PDF with no invoice inside comes back as one fatal `AW-` finding naming what
it is, with the reader's own exception in `result.error`. Check `result.valid` for
the verdict. Before generating another file, also check that `result.invoice`
is available. For amounts outside the numeric model, keep the original XML.
See [Rounding](#rounding) for how to read the totals without losing cents.

Decoding is strict. Bytes that are not valid in the encoding a file declares
are a finding, never a replacement character, and so is a file converted to
UTF-8 whose declaration still names a single-byte encoding such as
ISO-8859-1: read as it declares, every "ß" in it would be "ÃŸ". If you have
already decoded the text yourself, pass the string, which is taken as it is.

**Generate the XML.** One model, pick the syntax by picking the function. The
generators write whatever they are given, fatal findings and all, so check
first:

```ts
import { generateCii, generateXRechnungUBL, validateInput } from "@attestwire/en16931";

const { valid, errors } = validateInput(invoice);
if (!valid) throw new Error(errors.map((e) => e.rule).join(", "));

const ubl = generateXRechnungUBL(invoice);                                 // XRechnung UBL
const cii = generateCii({ ...invoice, profile: "facturx-en16931" });      // Factur-X XML payload
const credit = generateXRechnungUBL({ ...invoice, invoiceNumber: "2026-G00021", invoiceTypeCode: "381" }); // credit note
```

**Plug it into what you already run:**

| | |
| --- | --- |
| **Stripe** | [`examples/stripe`](https://github.com/attestwire/en16931/tree/main/examples/stripe): a finalized Stripe invoice to validated XRechnung or Factur-X XML, in one file you copy. |
| **Medusa v2** | [`medusa-plugin-einvoice`](https://github.com/attestwire/medusa-plugin-einvoice): XRechnung and Factur-X XML for every order. |
| **GitHub Actions** | [`validate-einvoice-action`](https://github.com/attestwire/validate-einvoice-action): pull-request annotations, SARIF, fully offline. |
| **AI agents** | [Attestwire MCP server](https://attestwire.com/mcp): validate, explain and generate from Claude, Cursor or any MCP client. |
| **No Node at all** | [Hosted API](https://api.attestwire.com/docs): the same engine over HTTP, for PHP, Python, Go or anything else that can POST JSON. |
| **Any rule, explained** | [Rule reference](https://attestwire.com/rules/): one page per rule, with the reason, the fix and a passing example. Every finding's `docsUrl` points there. |

## How it compares

| | **@attestwire/en16931** | KoSIT validator | Mustang |
| --- | --- | --- | --- |
| Runtime | Any JavaScript runtime, browser included | Java | Java |
| Validates UBL and CII | ✅ | ✅ | ✅ |
| Generates UBL and CII XML | ✅ | — | ✅ |
| Reads Factur-X / ZUGFeRD PDFs | ✅ | — | ✅ |
| Writes Factur-X / ZUGFeRD PDFs | [Attestwire hosted API](#get-a-pdf-from-nodejs) | — | ✅ |
| Error output | rule, reason, fix, example, docs link | the schematron's assertion text | the schematron's assertion text |
| Status | a fast pre-flight, checked against KoSIT | **the reference** German receivers use | established Java library |

Use the core library to catch errors locally. For a finished file, [generate a PDF from Node.js](#get-a-pdf-from-nodejs) or [use your existing layout and run independent checks](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof). For a local KoSIT run, use [the included script](scripts/kosit-check.sh).

---

# Reference

## Findings about the file

Besides the rule findings `validateInput` returns, `validate()` and the
command line report a few of their own, about the file rather than the
invoice. They carry an `AW-` id and no `docsUrl`, and they are not rules, so
they are not in the rule counts: `AW-SIZE` (past the size limits without
`--large`, or `options.limits` raised), `AW-PDF` (a `.pdf` file that is not a PDF, or a
PDF with no readable invoice XML inside), `AW-PARSE` (not a UBL or CII
invoice, or not the text its encoding says; for a PDF, the XML inside it),
`AW-PROFILE-SUBSET` (a Factur-X MINIMUM or BASIC WL file, which
carries too little to be an EN 16931 invoice; fatal) and `AW-PROFILE-SYNTAX`
(a `--profile` or `options.profile` for the other syntax; a warning). The
command line alone reports `AW-IO` (the file could not be read). Until 0.10.0
the last two were both `AW-PROFILE`, and only the command line reported any
of them.

A Factur-X or ZUGFeRD PDF adds the container's own findings, about the PDF
around the invoice XML rather than the XML, and never fatal:
`AW-PDF-ATTACHMENT` (the XML attachment's name, whether it is the only one,
its encoding declaration, whether it is CII), `AW-PDF-AF` (where the PDF
registers it), `AW-PDF-RELATIONSHIP` (its `/AFRelationship`), `AW-PDF-MIME`
(its media type), `AW-PDF-XMP` (the XMP metadata: there, readable, claiming
PDF/A-3, carrying the Factur-X properties) and `AW-PDF-XMP-PROFILE` (the
profile the metadata declares, against the one the XML declares). They are
warnings, which `--fail-on warning` fails on, or information, which nothing
fails on. [The container's findings](#the-containers-findings) lists every
case.

## Teaching errors

The [quickstart](#2-take-one-field-out) shows one missing field and the object
it produces. Every finding has that shape, and a rejection is a list of them
rather than "validation failed": drop the `buyerReference`, the `payment` block
and the seller `contact` from the quickstart invoice and `validateInput` reports
three fatal findings (`BR-DE-15`, `BR-DE-1`, `BR-DE-2`), with nothing in
`warnings` and nothing in `information`. (That count is asserted by
`src/readme-quickstart.test.ts` (repository) against this build.)

Errors explain the *reason*, not just the requirement. `BR-S-05` does not say
"rate must be > 0"; it says a zero rate with category S is contradictory, and
that if no VAT is due the category should be Z, E, AE, K, G or O, each with
different evidencing requirements.

Findings are separated by severity, because the reference validators separate
them: KoSIT's schematron flags each assertion `fatal`, `warning` or
`information`, and a report that promotes an advisory to an error is as wrong as
one that misses it. `result.valid` reflects fatal rules only, so advisory rules
(`BR-DE-27`, `BR-DE-28`) never block a build. `result.information` is a third
array, deliberately kept out of `warnings`: a caller who fails a build on a
non-empty `warnings` array should not be stopped by a finding the official
validator raises and then accepts. `BR-DE-TMP-32` (an invoice should state a
delivery date) is the rule that needs it.

If you switch or filter on `severity`, add the third value: a consumer that
allow-lists `['fatal', 'warning']` will silently drop `information` findings.
The union is exported as the type `Severity`, so a `switch` over it that misses
a case fails the build rather than the audit.

## Locations

`validateInput` judges an object, so the `xpath` on its findings is where the
element sits in the UBL this library would generate. `validate` judges a file,
and walks each finding back to the file:

```json
{
  "rule": "BR-CL-18",
  "xpath": "/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction/ram:IncludedSupplyChainTradeLineItem[2]/ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:CategoryCode",
  "location": {
    "line": 137,
    "column": 11,
    "path": "/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction/ram:IncludedSupplyChainTradeLineItem[2]/ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:CategoryCode",
    "exact": true
  }
}
```

That is the second line's VAT category in `fixtures/xrechnung-cii-extended.xml`
set to `Q`. `path` uses the prefixes the file declares; `xpath` is the same
element when it is found.

- **CII documents get CII paths.** A Factur-X or XRechnung CII finding points at
  the `ram:` element, not at a `cac:` path that does not exist in the file.
- **Positions are the file's.** The rules count a document's allowances before
  its charges; a file that states a charge first still gets the right element.
- **`exact: false` means "look here".** When the element is missing, the
  location is the element it belongs in, and `xpath` is where it goes. The same
  happens when the file holds several elements the rule could mean and nothing
  says which (several VAT breakdown groups, several tax registrations): the
  location is their parent rather than a guess.
- **From a PDF**, the line and column are in the embedded XML, and
  `location.attachment` names it. `toSarif` puts a line in the SARIF region only
  when it is a line of the file the log names. The container's own `AW-PDF-*`
  findings are about the PDF around the XML, where a key or an XMP property has
  no line, so they carry no `location` and their message names the place.

## Identifier checks

EN 16931 asks for a Leitweg-ID, an IBAN or a SIREN and does not recompute
its check digits (XRechnung's `BR-DE-19` does, for the IBAN of a SEPA
transfer), so a mistyped one passes validation and fails later: the portal cannot route the invoice, the bank returns the payment, the
platform finds no such company. `validateInput` and `validate` recompute them
and report five warnings of their own. None is a rule of EN 16931 or of a
CIUS, so they never change `valid`.

| Finding | What is checked | Where |
| --- | --- | --- |
| `ATW-LEITWEG-ID-INVALID` | The form and the ISO/IEC 7064 MOD 97-10 check digits of the Leitweg-ID format specification 2.0.2 (Koordinierungsstelle für IT-Standards, 2021): a coarse address of 2 to 12 digits, an optional fine address of up to 30 letters and digits, two check digits, joined by hyphens. | Any identifier under scheme 0204 (BT-34, BT-49, BT-29, BT-46, BT-30, BT-47, BT-60, BT-61, BT-71). The buyer reference (BT-10) only when it has the complete form of a Leitweg-ID, a coarse address of 2, 3, 5, 8, 9 or 12 digits beginning with a Land code (01 to 16) or 99, on an invoice to a German buyer. |
| `ATW-IBAN-INVALID` | ISO 13616: the length the SWIFT IBAN Registry gives the country, and the MOD 97-10 check digits, in capitals. | BT-84 under a SEPA credit transfer (58), and any other BT-84 that starts like an IBAN. On an XRechnung SEPA transfer `BR-DE-19` already reports the form and the check digits, so this adds only the length. |
| `ATW-BIC-INVALID` | ISO 9362: 8 or 11 capital letters and digits, the fifth and sixth a country code. | BT-86, when present. |
| `ATW-SIREN-INVALID` | Nine digits, the last a Luhn check digit. | Any identifier under scheme 0002. |
| `ATW-SIRET-INVALID` | Fourteen digits that pass the Luhn check, as the SIREN they begin with must. La Poste's establishments (SIREN 356000000) are INSEE's exception: their digits add up to a multiple of 5. | Any identifier under scheme 0009. |

A business buyer may put any reference in BT-10, which is why it is checked
only when it evidently is a Leitweg-ID; `PO-4711` and `2026-07-31` never are.
Two identifiers are left alone on purpose. A GLN (scheme 0088) is checked by
`PEPPOL-COMMON-R040` on `profile: "peppol-bis-3"`, at Peppol's severity, and
not on other profiles. A VAT identifier's check digits differ by country,
several countries publish none, and whether one exists is for VIES to say;
`BR-CO-09` checks its country prefix.

The same checks are exported as yes/no functions, for a form that wants the
answer before the invoice exists: `isValidLeitwegId`, `isValidIban`,
`isValidBic`, `isValidSiren` and `isValidSiret`, with `IBAN_LENGTHS`.

## Findings for invoice recipients

A business that receives an e-invoice in Germany has to decide what each
finding means for it. The BMF letter of 15 October 2025 on mandatory
e-invoicing (III C 2 - S 7287-a/00019/007/243) sorts what a validator reports
three ways, and `recipientClass(ruleId)` says which of them a finding is:

| Class | What it covers | The letter |
| --- | --- | --- |
| `format` | The file is not a structured e-invoice: not UBL or CII XML (`AW-PARSE`), a PDF with no readable invoice XML (`AW-PDF`), a Factur-X MINIMUM or BASIC WL file (`AW-PROFILE-SUBSET`), or a value the syntax cannot hold. | Rn. 6a: such a file is a "sonstige Rechnung", whatever kind of format error it has. |
| `vat-relevant` | A business rule about content §§ 14 Abs. 4 and 14a UStG require: the parties' names and addresses, the supplier's tax number or VAT identifier, the issue date and invoice number, the quantity and kind of the supply, the date of supply, the net amount per rate, the tax rate and amount or the exemption note, agreed reductions, the reverse-charge note, and the invoice a correction or credit note refers to. | Rn. 35a: a breach of these makes the invoice not "ordnungsmäßig". |
| `formal` | Every other business rule: the buyer reference (`BR-DE-15`), contact data, electronic addresses, payment details, most code-list formalities, the identifier checks above, and the PDF container of a hybrid invoice whose XML was read. | Rn. 35a: business-rule errors about other content are "umsatzsteuerlich unbeachtlich". In a hybrid invoice the XML prevails (UStAE 14.4 Abs. 3). |

```ts
import { readFile } from "node:fs/promises";
import { recipientClass, validate } from "@attestwire/en16931";

const result = validate(await readFile("invoice.xml"));
for (const f of [...result.errors, ...result.warnings, ...result.information]) {
  console.log(recipientClass(f.rule), f.rule);
}
```

The class belongs to the rule id, from a table that covers every id this build
reports, `AW-` and `ATW-` findings included, and a test fails when an id is
missing from it. Where one id covers several business terms it takes the more
cautious class, and an id the table does not know is `vat-relevant`. The code
comment in `src/recipient-class.ts` cites the paragraph behind each group.

This is Attestwire's reading of the letter, not tax advice. The letter is
explicit that validation supports the recipient's own check of an invoice for
completeness and correctness and does not replace it, and that an invoice can
carry a content error no rule detects, a wrong tax rate being its example. A
`vat-relevant` class says a finding concerns content the VAT law requires; it
does not settle whether the invoice meets that law, and neither does the
absence of findings.

## Reading an existing UBL invoice

`parseUbl` reads a UBL 2.1 `Invoice` **or `CreditNote`** document into the same
`InvoiceInput` object the rest of this package uses. That is what lets you
answer the question people actually arrive with: *my customer's platform
rejected this file. Why?*

The document type is detected from the root element, not asked for, and comes
back in `invoice.invoiceTypeCode`. Feed the result to `generateXRechnungUBL` and
you get the same document type out. (The function is still exported under its
old name, `parseUblInvoice`, which reads credit notes too.)

To **check** a file, you do not need the reader: `validate` detects the syntax,
reads it with `parseUbl` or `parseCiiInvoice`, runs the rules and points each
finding at its line (see [Recipes](#recipes) and [Locations](#locations)). Call
`parseUbl` yourself when you want the `InvoiceInput` object, to change a field
and generate the document again:

```ts
import { parseUbl, generateXRechnungUBL, validateInput } from "@attestwire/en16931";

const { invoice, unmapped } = parseUbl(xmlString);
const fixed = { ...invoice, buyerReference: "04011000-1234512345-06" };
if (validateInput(fixed).valid) {
  const corrected = generateXRechnungUBL(fixed);
}

for (const item of unmapped) {
  console.log(item.kind, item.path, item.reason);
}
```

**It is a reader, not an authority.** It tells you what is in the document, not
whether a receiver will accept it. A file that passes `validate` can still be
rejected by KoSIT or by a receiving platform. We check the parsed data and
selected XML rules. We do not run the complete Schematron. See
[Not implemented yet](#not-implemented-yet).

### What it reads

Every element `generateXRechnungUBL` emits, mapped back to the field it came
from. The round trip is tested: for each committed fixture,
`generateXRechnungUBL(parseUbl(xml).invoice)` returns the identical
document, and the result validates identically, for the credit-note fixtures as
well as the invoice ones.

Namespaces are resolved by URI, not by prefix. A document that calls the two
common namespaces `b:` and `a:`, or that puts the root in the default
namespace, reads the same as one using `cbc:` and `cac:`. Element order does not
matter to the reader.

The document's own totals (BT-106 to BT-115) are read into `declaredTotals`, so
`validateInput` checks the document's arithmetic against ours under the
`BR-CO-*` rules. The VAT breakdown and the line net amounts are recomputed from
the lines instead of being stored, because that is how the input model works.

`parseUbl` also returns `customizationId` and `profileId`: BT-24 and
BT-23 exactly as the document states them. `invoice.profile` is derived from
BT-24. If BT-24 is missing or unknown, the profile falls back to `en16931` or is
guessed from the text, and the guess is reported in `unmapped`, because the
profile decides which CIUS rules run.

### What it refuses

It throws instead of returning a half-read invoice. Every error extends
`ParseError` and carries a stable `code`.

| Error | `code` | When |
| --- | --- | --- |
| `UnsupportedSyntaxError` | `unsupported_syntax` | The root element is neither a UBL `Invoice` nor a UBL `CreditNote`. A CII document (ZUGFeRD, Factur-X, XRechnung CII) gets its own message saying so and pointing at `parseCiiInvoice`. |
| `UnsupportedCreditNoteError` | `unsupported_document_type` | **Never.** Kept exported for compatibility; nothing has thrown it since credit notes became readable. |
| `XmlSecurityError` | see below | The document hit one of the security limits. |
| `XmlSyntaxError` | various | The document is not well-formed, or uses a construct outside the accepted subset. |

Factur-X and ZUGFeRD carry this CII inside a PDF/A-3. Since 0.7.0 that container
is **read**: `extractFacturX` returns the embedded XML, which you hand to
`parseCiiInvoice`, and what the container says about that XML is checked (see
[the container's findings](#the-containers-findings)). It is still never
written.

### Security limits

The XML comes from someone else. The reader is written for the UBL subset and
refuses everything outside it, rather than accepting more and hoping.

| Defence | Limit | What it stops |
| --- | --- | --- |
| No DTD processing | any `<!DOCTYPE` or `<!ENTITY` in the document is refused (`xml_doctype_forbidden`, `xml_entity_declaration_forbidden`) | **XXE** — an external entity that reads a local file or makes a network request. Also the declaration half of billion-laughs. The check runs on the raw text, so a DOCTYPE inside a CDATA section is refused too. |
| No custom entity expansion | only `&amp; &lt; &gt; &quot; &apos;` and numeric character references are decoded (`xml_entity_forbidden`) | **Billion laughs.** An unknown entity is refused, never silently dropped — dropping one would change the text of a tax document without saying so. |
| Depth cap | 100 elements (`xml_too_deep`) | Deeply nested documents. A UBL invoice nests about eight levels. |
| Size cap | 8,000,000 characters (`xml_too_large`) | Memory exhaustion from a very large upload. |
| Element cap | 50,000 elements (`xml_too_many_elements`) | A flat document of millions of tiny elements, which passes both caps above. |
| Attribute cap | 256 per element (`xml_too_many_attributes`) | A root carrying tens of thousands of `xmlns:` declarations, each of which enters the namespace map every descendant lookup uses. |

All four numbers are the defaults in `DEFAULT_XML_LIMITS` and can be raised per
call: `parseUbl(xml, { maxCharacters: 16_000_000 })`.

**What the caps protect, and what they cost.** They are memory limits, chosen
from measurement, not from how big a file "feels". Every element in the
parsed tree retains roughly 250–400 bytes (the object, its four name strings,
its attribute array and its children array), so it is the element cap, not the
size cap, that bounds what a document can make the parser hold: at the default
50,000 elements the measured worst case is 35 ms and 16.3 MB retained. The size
cap is set high enough for the documents real validators accept, including
ones whose bulk is a single base64 attachment (a 3.29 MB CEN example parses in
twelve milliseconds and retains 0.4 MB).

The cost is that an unusually large invoice is refused, not parsed. The
largest fixture in this repository is under 10 kB and a thousand-line invoice
lands around 300 kB, so neither cap is a limit ordinary use meets. Base64
spends four characters per three bytes, so an attachment of about 6 MB fills
the default size cap on its own; that is the case to raise `maxCharacters` for,
deliberately.

⚠ **Changed in 0.4.0.** The size cap was 10,000,000 characters and the element
cap 200,000. Measured on Node 22, a legal document at the old size cap retained
about 81 MB of heap and about 306 MB of RSS, over the 128 MB a Cloudflare
Workers isolate is allowed, so a single such request was killed rather than
rejected. A 785 kB body already retained about 47 MB. If you run this on a
server with real memory and you know why you need it, raise the option.

The reader also refuses mixed content (an element holding both text and child
elements), unbound namespace prefixes, and control characters XML 1.0 does not
permit. Comments and processing instructions are skipped and never acted on: a
stylesheet instruction cannot make this library fetch anything.

### Nothing is dropped silently

Anything in the document that does not reach the invoice object is returned in
`unmapped`, with its path, its name, its namespace and its text:

```ts
{
  path: "/ubl:Invoice/cac:AccountingSupplierParty/cac:Party/cbc:WebsiteURI",
  name: "cbc:WebsiteURI",
  namespace: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
  kind: "unknown",
  reason: "This parser has no field for this element, so neither it nor anything inside it reached the invoice object.",
  text: "https://example.invalid"
}
```

`kind` separates the two reasons, and they are very different:

- `"unknown"`: there is no field for it. **The content is gone from the
  model.** If it matters to you, read it from the XML yourself.
- `"recomputed"`: the element is understood, but the model derives the value
  instead of storing it. Line net amounts (BT-131) and the VAT breakdown
  (BT-116, BT-117) are the whole of this list for a document this package
  generated. Nothing is lost; the values come back from the lines.

An unmapped group is reported once, not once per element inside it. A number the
reader cannot read is reported too (including an empty element, which slipped
through this promise until 0.6.0), and the field is left unset, not guessed at.

For the six **document totals** that is no longer the end of it. Being left
unset used to mean nothing compared them and the document validated clean; since
0.6.0 the reader records what happened in `declaredTotals.defects`, and a total
that the document should state and does not fails `BR-12`, `BR-13`, `BR-14` or
`BR-15`, while one that is present and unreadable (`12,34`, say) fails
`ATW-DECLARED-TOTAL-NOT-A-NUMBER`. Building an invoice from the JSON model is
unaffected: omit a total there and the library computes it, as it always has.

### What a real XRechnung from a German portal will hit

Honestly: things this reader does not yet handle.

- **`ubl:SelfBilledInvoice` and `ubl:SelfBilledCreditNote`.** Two more UBL root
  elements, for documents the buyer issues. Refused by root element. BT-3 `389`
  and `261` are read and written on the ordinary `Invoice` and `CreditNote`
  roots, which is what EN 16931's binding asks for. It is the self-billing
  *workflow*, not the type code, that is out of scope.
- **`cac:Signature`, `cbc:CopyIndicator`, `cbc:UBLVersionID`** and the other UBL
  elements that carry no EN 16931 business term. These parse, and appear in
  `unmapped` as `"unknown"`. They are not errors.
- **Repeated groups the input model holds only once**: a second `cbc:Note`, a
  second `cac:PartyIdentification`, a second `cac:PaymentMeans`. The first is
  read; the rest are reported as `"unknown"`.
- **`cac:PaymentTerms` `#SKONTO#` lines.** XRechnung encodes discount terms in
  the payment-terms text. They are read as text, exactly as written, and are not
  parsed into fields.
- **A tax scheme other than `VAT` or `FC`** on a party is reported, not
  taken for a VAT number.

Nothing in that list produces a wrong invoice. Everything in it produces either
a clear refusal or an `unmapped` entry.

## The PDF: read, never written

Factur-X and ZUGFeRD are CII XML inside a PDF/A-3 container. **As of 0.7.0 the
container is read (extraction); it is still never built.** What the container
says about the XML inside it, and what its XMP metadata claims, is checked:
see [the container's findings](#the-containers-findings).

To check one, hand the PDF's bytes to `validate`, which finds the attachment,
reports where in it each finding is, and adds the container's own findings:

```ts
import { readFile } from "node:fs/promises";
import { validate } from "@attestwire/en16931";

const result = validate(await readFile("invoice.pdf"));
console.log(result.container, result.valid);
```

The reader underneath is `extractFacturX`, which pulls the XML attachment out of
a Factur-X, ZUGFeRD or XRechnung-CII PDF, for when you want the XML itself:

```ts
import { readFile } from "node:fs/promises";
import { extractFacturX } from "@attestwire/en16931";

const { xml, attachmentName, findings, xmp } = extractFacturX(await readFile("invoice.pdf"));
```

It reads classic cross-reference tables, cross-reference streams and object
streams, and inflates `FlateDecode` with a DEFLATE implementation written into
this package, so the zero-dependency promise holds and the function stays
synchronous. `findings` carries what the container says about the attachment
and in its metadata, each with a stable `id`; `xmp` is what the metadata states
(the PDF/A part and level, the Factur-X properties), and `relationship` the
attachment's `/AFRelationship`. `warnings` carries the attachment notes as
sentences, exactly as it always has: a non-standard attachment name, a missing
or wrong `/AFRelationship`, more than one XML attachment. Malformed PDFs raise
a named error with a stable `code`, never a crash.

`xml` is the attachment's UTF-8 text, exactly. Factur-X and ZUGFeRD
attachments are UTF-8, and a receiver is entitled to read them as UTF-8
whatever they declare, so an attachment in another encoding — ISO-8859-1,
UTF-16 — or whose bytes are not valid in the encoding it names throws
`FacturXEncodingError`, naming the encoding, rather than coming back with
replacement characters. Plain ASCII under another declaration reads the same
either way and is returned, with a warning. `validate` reports the same
refusal as a fatal `AW-PARSE` finding.

### The container's findings

Every observation about the container has a stable `id` in
`extractFacturX(...).findings`, and `validate()`, the command line, `--json`,
`toSarif` and `toJunitXml` report it under the `AW-PDF-*` id beside it:

| `id` | Finding | Severity | When |
| --- | --- | --- | --- |
| `attachment_name` | `AW-PDF-ATTACHMENT` | warning | The XML is attached under a name the formats do not define: not `factur-x.xml`, `zugferd-invoice.xml` or `xrechnung.xml`. |
| `attachment_ambiguous` | `AW-PDF-ATTACHMENT` | warning | Several XML attachments, and none, or more than one, under a standard name: nothing says which is the invoice. |
| `attachment_extra` | `AW-PDF-ATTACHMENT` | information | Several XML attachments, exactly one under a standard name; that one was read. |
| `attachment_encoding` | `AW-PDF-ATTACHMENT` | warning | The XML declares an encoding other than UTF-8 and holds only ASCII, so it reads the same today. |
| `attachment_not_cii` | `AW-PDF-ATTACHMENT` | warning | The attachment is not a CII `CrossIndustryInvoice` (a ZUGFeRD 1.0 document, UBL, or no invoice). |
| `af_streams_differ` | `AW-PDF-AF` | warning | The EmbeddedFiles name tree and `/AF` list the XML under one name and point at different files. |
| `af_missing` | `AW-PDF-AF` | warning | The XML is in the name tree and not in the catalog's `/AF` array. |
| `af_name_tree_missing` | `AW-PDF-AF` | warning | The XML is in `/AF` and not in the name tree. |
| `relationship_missing` | `AW-PDF-RELATIONSHIP` | warning | No `/AFRelationship`. |
| `relationship_unexpected` | `AW-PDF-RELATIONSHIP` | warning | An `/AFRelationship` other than Data, Source or Alternative. |
| `relationship_not_alternative` | `AW-PDF-RELATIONSHIP` | information | Data or Source, and BT-24 declares BASIC, EN 16931, EXTENDED or XRECHNUNG: Factur-X and France accept it, and for invoices in Germany the ZUGFeRD specification requires Alternative. |
| `mime_not_xml` | `AW-PDF-MIME` | warning | A `/Subtype` that is not an XML media type. |
| `mime_missing` | `AW-PDF-MIME` | warning | No `/Subtype`. |
| `xmp_missing` | `AW-PDF-XMP` | warning | No XMP metadata. |
| `xmp_unreadable` | `AW-PDF-XMP` | warning | Metadata that cannot be read: not a stream, a filter this reader lacks, a limit, not text, not well-formed, not XMP. |
| `xmp_pdfa_missing` | `AW-PDF-XMP` | warning | No `pdfaid:part`: the file does not claim to be PDF/A. |
| `xmp_pdfa_part` | `AW-PDF-XMP` | warning | A PDF/A part other than 3. |
| `xmp_pdfa_conformance` | `AW-PDF-XMP` | warning | PDF/A-3 with no conformance level, or one other than A, B or U. |
| `xmp_facturx_missing` | `AW-PDF-XMP` | warning | None of the Factur-X properties DocumentType, DocumentFileName, Version and ConformanceLevel. |
| `xmp_facturx_incomplete` | `AW-PDF-XMP` | warning | Some of them, not all four. |
| `xmp_facturx_namespace` | `AW-PDF-XMP` | warning | They are in a namespace none of the formats defines, where a reader that matches by namespace does not see them. |
| `xmp_document_type` | `AW-PDF-XMP` | warning | A DocumentType other than INVOICE. |
| `xmp_file_name` | `AW-PDF-XMP` | warning | A DocumentFileName that is not the attachment's name. |
| `xmp_level_unknown` | `AW-PDF-XMP-PROFILE` | warning | A ConformanceLevel the metadata's schema does not define, with the spelling it probably meant. |
| `xmp_level_mismatch` | `AW-PDF-XMP-PROFILE` | warning | A ConformanceLevel other than the profile BT-24 declares; its field is `BT-24`. |

None is fatal: each describes a file whose invoice was read, so `valid` never
moves for one, and whether another reader finds the invoice depends on how it
looks. A warning is a departure from what Factur-X, ZUGFeRD or PDF/A-3 asks of
the file, which some reader rejects or misreads (Mustang, the open-source
ZUGFeRD validator, reports most of the metadata ones as errors); information is
allowed, and asked against only in some places. They carry the fields of every
`AW-` finding (`rule`, `field`, `severity`, `message`, `fix`) and no
`location`: a PDF key has no line, so the message names it, and the attachment
by its name. On a PDF whose XML cannot be read, they come with the fatal
finding, and one of them may be why.

The metadata is read from the catalog's `/Metadata` stream, stored or
`FlateDecode`d, with this package's own XML reader: a property written as an
element or as an attribute of its `rdf:Description`, inside `x:xmpmeta` or
not, in the namespace Factur-X defines (which ZUGFeRD uses from 2.1 on) or in
ZUGFeRD 2.0's or 1.0's. Metadata that cannot be read is a finding, never an
exception.

`relationship_not_alternative` and `xmp_level_mismatch` need the XML's BT-24.
`validate()` adds them from the BT-24 it reads, so the XML is parsed once; if
you extract and parse the XML yourself, `facturXProfileFindings(extraction,
customizationId)` returns them, and `facturXLevel(customizationId)` names the
profile a BT-24 declares, as the metadata spells it.

**These are container checks, not a PDF/A verdict.** They read the claims a
file makes about itself (the PDF/A part and level it declares, the Factur-X
properties, where and how the XML is attached) and check them against the
formats and against the XML. For an independent PDF/A-3b verdict, [send the hybrid invoice to Attestwire](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof) or use the optional local proof tools above.

`generateCii` produces XML only. [Generate a finished PDF from JSON](#get-a-pdf-from-nodejs) to include the XML attachment and the required PDF metadata.

## Credit notes

A credit note is one field:

```ts
const creditNote = generateXRechnungUBL({
  ...invoice,                     // the invoice you are crediting
  invoiceNumber: "2026-G00021",   // its own number, from your own sequence
  invoiceTypeCode: "381",         // ← this is the whole API
  precedingInvoices: [{ invoiceNumber: "2026-000142", issueDate: "2026-08-09" }],
});
// → <ubl:CreditNote xmlns:ubl="…:xsd:CreditNote-2"> … </ubl:CreditNote>
```

There is no `generateCreditNote` and no `documentType` flag, because EN 16931
does not have one: BT-3 *is* the discriminant, and a second field would let an
input contradict itself. `isCreditNote(input)` exposes the same decision if you
need to branch on it yourself.

**State the amounts positively.** The document type conveys the direction of the
money. A credit note carrying negative amounts reverses it back: that is a
"negative invoice", a different (and equally lawful) idiom, and mixing the two
gets you a document that says the opposite of what you meant. Both schematrons
accept either, so no validator will catch it; `ATW-CREDIT-NOTE-NEGATIVE-AMOUNTS`
is a warning here for exactly that reason.

What changes in the emitted UBL, and nothing else does:

| | `ubl:Invoice` | `ubl:CreditNote` |
| --- | --- | --- |
| Root / namespace | `Invoice`, `…:xsd:Invoice-2` | `CreditNote`, `…:xsd:CreditNote-2` |
| BT-3 | `cbc:InvoiceTypeCode` | `cbc:CreditNoteTypeCode` |
| Lines | `cac:InvoiceLine` | `cac:CreditNoteLine` |
| BT-129 quantity | `cbc:InvoicedQuantity` | `cbc:CreditedQuantity` |
| BT-9 due date | `cbc:DueDate` | `cac:PaymentMeans/cbc:PaymentDueDate` — the document has no `cbc:DueDate`, and `UBL-CR-412` exempts credit notes from the rule forbidding it here |
| BT-7 tax point | after `cbc:Note` | before `cbc:CreditNoteTypeCode` |
| BT-11 project | `cac:ProjectReference` | **no element exists** — dropped, and reported as `ATW-CREDIT-NOTE-PROJECT-REFERENCE-UNBOUND` |
| BT-25 preceding invoice | `cac:BillingReference/cac:InvoiceDocumentReference` | the same element — EN 16931 binds BG-3 to the *invoice* reference on both documents |

In **CII** none of that applies: there is one root element for both document
types, so a credit note is `ram:TypeCode` 381 and no other difference at all.

The rule set does not change either. EN 16931 has one semantic model and binds
the same rule ids to both documents, so BR-CO-10 counts the same amounts and
BR-DE-16 asks the same question. Two rules are worth knowing about:

- **BR-DE-17** admits `381`: XRechnung's eight codes are one list tested against
  both type-code elements. `261` (self-billed credit note) is a lawful EN 16931
  code and is *not* one of the eight, so it draws a warning there.
- **BR-DE-26 does not require a preceding invoice reference on a credit note.**
  It is widely believed to; the rule's own test names `384` (corrected invoice)
  and nothing else, on either document type, and KoSIT accepts a credit note with
  no BG-3 at all. Supplying one is still the ordinary case (the buyer cannot net
  two documents that do not reference each other), so this build says so at
  `information` level, the flag the regulator itself reserves for advice, under
  `ATW-CREDIT-NOTE-NO-PRECEDING-INVOICE`.

**Not covered:** self-billing as a *workflow*, and the UBL `SelfBilledInvoice` /
`SelfBilledCreditNote` root elements. BT-3 `389` and `261` generate and parse on
the ordinary root elements, which is what EN 16931's UBL binding uses; if a
platform demands one of those other roots, this package will not produce it.
Debit notes (`ubl:DebitNote`) are not supported either: EN 16931 has no binding
for them.

## CII: XRechnung CII and the Factur-X payload

```ts
import { generateCii, parseCiiInvoice } from "@attestwire/en16931";

const xml = generateCii({ ...invoice, profile: "xrechnung-cii" });
const { invoice: readBack, unmapped } = parseCiiInvoice(xml);
```

`generateCii` accepts `xrechnung-cii`, `facturx-en16931`, `en16931` and, since
0.7.0, `peppol-bis-3`. The core profile is syntax-neutral, so you pick the
syntax by picking the function. `xrechnung-ubl` is the one profile name that is
genuinely UBL-bound, and it throws; `xrechnung-cii` is the name for the same
rules in this syntax.

Earlier releases refused `peppol-bis-3` here, on the stated grounds that Peppol
BIS Billing 3.0 has no CII binding. **That was wrong.** OpenPEPPOL ships
`PEPPOL-EN16931-CII.sch` and a `peppolbis-en16931-01-3.0-cii` build
configuration, and the BIS describes CII D16B (the version this generator
emits) as *optional*, not absent: UBL is mandatory for every receiver, and CII
is accepted by receivers who register for it in the SMP. So sending
Peppol CII is a thing you must agree with your counterparty, not a thing this
library should have been deciding for you. One behaviour change comes with it:
under `peppol-bis-3` the CII generator omits BT-21 (`ram:SubjectCode`), which
`PEPPOL-EN16931-R002` forbids outright, and `validateInput` now raises `R002` as
a warning so you learn the rule instead of silently losing the field.

CII is not UBL with different names, and four differences are where a UBL habit
produces a rejected file:

| | UBL | CII |
| --- | --- | --- |
| Dates | `<cbc:IssueDate>2026-08-09</cbc:IssueDate>` | `<ram:IssueDateTime><udt:DateTimeString format="102">20260809</udt:DateTimeString></ram:IssueDateTime>` |
| Currency | on every amount, as `@currencyID` | once, in `ram:InvoiceCurrencyCode`; only BT-110 and BT-111 carry `@currencyID` |
| BT-21 note subject | no element — encoded into the note as `#CODE#text` | a real element, `ram:SubjectCode` |
| BT-90 SEPA creditor id | on the seller party, `schemeID="SEPA"` | on the settlement, `ram:CreditorReferenceID` |

Element order is part of schema validity in both syntaxes, and the two do not
agree on it. `ram:PostalTradeAddress` puts the post code before the street.
`ram:SpecifiedTradeSettlementHeaderMonetarySummation` puts charges before
allowances and the rounding amount before the grand total. A
`ram:SpecifiedTradeAllowanceCharge` puts the percentage and the base amount
before the amount, and the reason **code** before the reason **text**. Every
builder in `generate-cii.ts` quotes the XSD sequence it follows.

`parseCiiInvoice` is the inverse, and the round trip is tested: for each
committed CII fixture, `generateCii(parseCiiInvoice(xml).invoice)` returns the
identical document, and the result validates identically. It shares the hardened
XML reader with `parseUbl`, including every one of its security limits, and
resolves everything by namespace URI, not by prefix.

One thing it cannot tell you: **Factur-X's EN 16931 profile and plain core
EN 16931 state the same BT-24** (`urn:cen.eu:en16931:2017`), so a
`facturx-en16931` document reads back with `profile: "en16931"`. Nothing is
lost: the rule set is identical and regenerating produces the same bytes. But if
you need the distinction, keep it yourself.

## API

| Export | Purpose |
| --- | --- |
| `validate(document, options?)` | An existing file — UBL or CII XML as a string or bytes, or a Factur-X / ZUGFeRD PDF as bytes — → `{ valid, syntax, profile, container, errors, warnings, information, invoice, unmapped, customizationId, profileId, error? }`. The same rules as `validateInput`, and each finding carries a `location` (`line`, `column`, `path`, `exact`) in the caller's file and an `xpath` in its own syntax. A PDF adds [the container's findings](#the-containers-findings) (`AW-PDF-*`, never fatal, no `location`). Options: `profile`, `limits`, `pdfLimits`. New in 0.10.0. |
| `validateInput(inv)` | Run all input rules. Returns `{ valid, profile, errors, warnings, information }`. Reports **every** finding, not the first. Accepts `InvoiceFacts` too, and judges the explicit invoice `applyDefaults` makes of it. |
| `generateXRechnungUBL(inv, options?)` | JSON → UBL 2.1 `Invoice` XML string — or `CreditNote`, when `invoiceTypeCode` is a credit-note code. Accepts `InvoiceFacts` too. |
| `generateCii(inv, options?)` | JSON → UN/CEFACT CII (D16B) `CrossIndustryInvoice` XML string, for `xrechnung-cii`, `facturx-en16931`, `en16931` and `peppol-bis-3`. **XML only — this function never writes a PDF.** Accepts `InvoiceFacts` too. |
| `applyDefaults(facts)` | `InvoiceFacts` → `{ invoice, notes }`: the explicit `InvoiceInput`, with every `vatScenario` turned into its codes and a missing payment means code inferred from the account, and one `information` note per thing filled in. What `validateInput` and the generators apply first. New in 0.14.0; see [Say what happened, not the code](#say-what-happened-not-the-code). |
| `applyVatScenarios(facts)` / `VAT_SCENARIOS` | The VAT half of `applyDefaults` on its own, and the five scenario names. |
| `createCreditNote(original, options)` | An invoice → its credit note: BT-3 381, the reference to the original (BT-25, BT-26), the same parties, currency and payment details, and the lines you choose with their positive amounts. Options: `invoiceNumber`, `issueDate`, `lines`, `reason`. New in 0.14.0. |
| `extractFacturX(bytes, limits?)` | Factur-X / ZUGFeRD PDF → `{ xml, attachmentName, warnings, findings, relationship?, xmp }`. Reads the embedded-file name tree and the `/AF` array, classic and stream cross-references, object streams and the XMP metadata. `findings` are [the container's findings](#the-containers-findings) that the PDF alone decides, each with a stable `id`; `xmp` is what the metadata states. Extraction only: the container is read, never built. |
| `facturXProfileFindings(extraction, customizationId)` / `facturXLevel(customizationId)` | The container findings that need the XML's BT-24 (the metadata's profile against BT-24's; Data or Source where Germany asks Alternative), for a caller who parses the XML itself; `validate` adds them already. `facturXLevel` names the profile a BT-24 declares as the XMP metadata spells it (`EN 16931`, `BASIC WL`), or `undefined`. |
| `toSarif(findings, provenance)` / `toJunitXml(findings, provenance, options?)` | Findings → a SARIF 2.1.0 log object, or a JUnit XML string, for CI. Pure: no clock, no filesystem. |
| `parseCiiInvoice(xml, options?)` | CII XML → `{ invoice, unmapped, customizationId, profileId }`, the same shape `parseUbl` returns. Reads invoices and credit notes alike — in CII they are one document type. |
| `CII_GENERATABLE_PROFILES` / type `CiiGeneratableProfile` | The profiles `generateCii` accepts, and the union type of them. |
| `CII_NAMESPACES` | The four namespace URIs (`rsm`, `ram`, `qdt`, `udt`) a CII invoice uses — for resolving by URI when you walk a document yourself. |
| `toCiiDate(iso)` / `fromCiiDate(value)` | ISO 8601 ↔ the CII `format="102"` form (`YYYYMMDD`). A value that is not a calendar date passes through untouched rather than being rewritten. |
| `SUPPORTING_DOCUMENT_TYPE_CODE` / `TENDER_OR_LOT_DOCUMENT_TYPE_CODE` | `"916"` and `"50"`. In CII one element, `ram:AdditionalReferencedDocument`, carries BG-24, BT-17 **and** BT-18, told apart only by these codes and by `INVOICED_OBJECT_DOCUMENT_TYPE_CODE` (`"130"`). |
| `parseUbl(xml, options?)` | UBL 2.1 `Invoice` **or `CreditNote`** XML → `{ invoice, unmapped, customizationId, profileId }`. Feed `invoice` to `validateInput`. See [Reading an existing UBL invoice](#reading-an-existing-ubl-invoice). |
| `parseUblInvoice(xml, options?)` | The same function under its pre-0.5.0 name. Kept forever; `parseUbl` is the name to use in new code, since it reads both document types. |
| `ParseError` and subclasses | What parsing throws instead of returning a half-read invoice: `UnsupportedSyntaxError`, `UnsupportedCreditNoteError`, `XmlSecurityError`, `XmlSyntaxError`. Each carries a stable `code`. |
| `DEFAULT_XML_LIMITS` / type `XmlLimits` | The size, depth and element caps applied to every parse, and the shape for overriding them. |
| `parseXml(xml, limits?)` | The hardened XML reader on its own, returning an `XmlElement` tree. With `attr`, `firstChild` and `childrenNamed` for walking it — useful for reading an element `parseUbl` reports as unmapped. |
| `computeTotals(inv)` | BG-22 totals and the BG-23 VAT breakdown, as the BR-CO rules define them — including BT-107/BT-108 for document allowances and charges, and BT-113/BT-114. |
| `lineNetAmount(line)` | BT-131 for a single line, net of its BG-27 allowances and BG-28 charges. |
| `round2(n)` / `formatAmount(n)` | Half-up 2dp rounding, and its 2-decimal string form. |
| `inputRules` | The raw rule array, if you want to run a subset. |
| `runInputRules(inv)` | The flat `TeachingError[]` behind `validateInput`, in rule order and unsplit by severity — what you want if you are grouping findings yourself. |
| `effectiveRate(line)` | The rate a line actually contributes to the BG-23 breakdown: `undefined` for the categories that carry none, `0` for the fixed-zero ones, otherwise `vatRate`. Use it rather than reading `line.vatRate`, or your grouping will disagree with ours. |
| `effectiveAllowanceChargeRate(entry)` | The same normalisation for a document allowance (BT-96) or charge (BT-103), so BG-20/BG-21 land in the same group as the lines they adjust. |
| `DEFAULT_EXEMPTION_REASONS` | The BT-120 wording this library supplies when you leave `vatExemptionReasons` unset — the standard texts named in `BR-AE-10`, `BR-IC-10`, `BR-G-10` and `BR-O-10`. Category `E` is deliberately absent: the reason depends on which national exemption you claim. |
| `DEFAULT_INVOICE_TYPE_CODE` | The BT-3 used when you supply none — `"380"`, commercial invoice. |
| `INVOICED_OBJECT_DOCUMENT_TYPE_CODE` | `"130"`, the UNTDID 1153 code that marks a `cac:AdditionalDocumentReference` as the invoiced object identifier (BT-18) rather than a supporting document (BG-24). They share one element and are told apart only by this code. |
| `CUSTOMIZATION_IDS` / `PROFILE_IDS` | BT-24 / BT-23 values per profile. |
| `UBL_GENERATABLE_PROFILES` / type `UblGeneratableProfile` | The profiles `generateXRechnungUBL` accepts, and the union type of them — narrow to it and the compiler rejects a profile that would throw. |
| `CREDIT_NOTE_TYPE_CODES` | The BT-3 values that make the document a **credit note** — `83`, `261`, `262`, `296`, `308`, `381`, `396`, `420`, `458`, `502`, `503`, `532`. A `Set`, used by both generators and both parsers to pick the document type. ⚠ It used to be the six codes generation *refused*; it is now the routing set, derived from `CREDIT_NOTE_TYPE_CODES_CL` minus the invoice list. `isCreditNote(input)` is the friendlier way to ask. |
| `isCreditNote` / `documentKindOf` | `isCreditNote({ invoiceTypeCode })` → boolean; `documentKindOf(code)` → `"invoice"` \| `"credit-note"`. The same decision `generateXRechnungUBL` makes, exported so a caller branching on the document type does not have to re-derive a code list. |
| `CREDIT_NOTE_TYPE_CODES_CL` (and `_SET`) | The thirteen UNTDID 1001 codes BR-CL-01 admits on a *credit note* document (`cbc:CreditNoteTypeCode`) — `81`, `83`, `261`, `262`, `296`, `308`, `381`, `396`, `420`, `458`, `502`, `503`, `532`. The `_CL` suffix means code list. `CREDIT_NOTE_TYPE_CODES` is derived from it: this list minus the codes that are *also* on the invoice list, which is `81` alone. Reach for `CREDIT_NOTE_TYPE_CODES` when you want to know which documents this build emits as a `CreditNote`, and for `CREDIT_NOTE_TYPE_CODES_CL` when you want to know what the regulation calls a credit note. |
| `PEPPOL_EAS_SCHEME_CODES`, `PEPPOL_CURRENCY_CODES` (and their `_SET` variants) | Peppol's own narrower lists, enforced only on `profile: "peppol-bis-3"`: the EAS schemes `PEPPOL-EN16931-CL008` admits for BT-34/BT-49, and the currencies `PEPPOL-EN16931-CL007` admits for BT-5. Both rules name these exports in their `fix` text, so this is where a caller following the error message lands. |
| `GenerationError` and subclasses | What generation throws instead of emitting a wrong document. |
| `minimalXRechnung` / `reverseChargeXRechnung` / `discountedXRechnung` | The example inputs behind the UBL `fixtures/`. |
| `minimalXRechnungCii` / `reverseChargeXRechnungCii` / `discountedXRechnungCii` | The same three invoices with `profile: "xrechnung-cii"` — one model, two syntaxes. |
| `extendedXRechnungCii` | A wide CII invoice: payee, tax representative, direct debit, deliver-to, attachments, VAT accounting currency, tax point date, gross price. It exists so KoSIT judges the groups the other three never reach. |
| `recipientClass(ruleId)` / type `RecipientClass` | `"format"`, `"vat-relevant"` or `"formal"`: what a finding means for the business that received the invoice, under the German BMF letter of 15 October 2025. See [Findings for invoice recipients](#findings-for-invoice-recipients). |
| `resolveUnitCode(text)` | A unit word to its Rec 20 code: `resolveUnitCode("Stk.")` is `{ code: "H87", name: "piece" }`, and a word it does not know is `undefined`. See [Code lists](#code-lists). |
| `isValidLeitwegId(value)` / `isValidIban(value)` / `isValidBic(value)` / `isValidSiren(value)` / `isValidSiret(value)` | The [identifier checks](#identifier-checks) as yes/no answers. `isValidIban` ignores the spaces between groups and also checks the length per country, from `IBAN_LENGTHS`. |
| `CURRENCY_CODES`, `COUNTRY_CODES`, `UNIT_CODES`, `VAT_CATEGORY_CODES`, `PAYMENT_MEANS_CODES`, `INVOICE_TYPE_CODES`, `EAS_SCHEME_CODES`, `ICD_SCHEME_CODES`, `OBJECT_SCHEME_CODES`, `ITEM_CLASSIFICATION_SCHEME_CODES`, `ALLOWANCE_REASON_CODES`, `CHARGE_REASON_CODES`, `VATEX_CODES`, `MIME_CODES`, `NOTE_SUBJECT_CODES`, `VAT_POINT_DATE_CODES` (and a `_SET` for each) | The official code lists the `BR-CL-*` rules enforce. Build a picker that cannot offer a value the validator rejects. |

`GenerateOptions`: `indent` (default `"  "`), `customizationId`, `profileId`. The
last two let you pin an older CIUS version such as XRechnung 2.3.

### Refusals

Each generator throws instead of returning XML in two cases. Every error extends
`GenerationError`, carries a stable `code`, and explains in the message what
*is* supported:

| Error | `code` | When |
| --- | --- | --- |
| `UnsupportedProfileError` | `unsupported_profile` | From `generateXRechnungUBL`: `profile` is not one of `en16931`, `xrechnung-ubl`, `peppol-bis-3`. `xrechnung-cii` and `facturx-en16931` are CII documents — call `generateCii` for those. |
| `UnsupportedCiiProfileError` | `unsupported_profile` | From `generateCii`: `profile` is not one of `en16931`, `xrechnung-cii`, `facturx-en16931`, `peppol-bis-3`. `xrechnung-ubl` names the UBL binding of XRechnung specifically — use `generateXRechnungUBL`, or `xrechnung-cii` for the same rules in CII. |
| `PdfParseError` / `PdfSecurityError` / `PdfUnsupportedFilterError` / `FacturXNotFoundError` | see `code` | From `extractFacturX`: the bytes are not a readable PDF, a `PdfLimits` cap was hit, the file uses a compression filter this reader does not implement, or the PDF carries no XML attachment. All extend `PdfError`. |
| `FacturXEncodingError` | `facturx_xml_encoding` | From `extractFacturX`: the XML attachment is not UTF-8, which Factur-X and ZUGFeRD require. It is in another encoding, its bytes are not valid in the one it names, or it is UTF-8 under a stale single-byte declaration. `attachmentName` and `encoding` say which. Extends `PdfError`. |
| `UnsupportedDocumentTypeError` | `unsupported_document_type` | **Never.** It existed for one case — a credit-note `invoiceTypeCode` — and that case now generates a `ubl:CreditNote`. Kept exported so an existing `import` or `instanceof` does not break; the branch is simply never taken. |

Both generators now throw on the syntax and on nothing else. A credit-note BT-3
is a document, not a refusal.

### Financial checks

An invoice can pass the standard checks and still ask for the wrong amount.
For example, changing €285 of VAT to −€285 reduces the amount due by €570.
If the exporter also recalculates the totals, they still add up.

Read `validate(xml).warnings` even when `valid` is true. Before you send or pay the invoice, check these warnings against your records.

| Warning | What to check |
| --- | --- |
| ATW-LARGE-ROUNDING | Rounding changes the balance by at least one currency unit in either direction. Check the rounding policy and any missing fees or discounts. |
| ATW-NEGATIVE-PREPAYMENT | Subtracting a negative deposit increases the balance. Look for a reversal in your ledger. |
| ATW-DUPLICATE-CHARGE | Check whether matching charges cover separate deliveries or services. |
| ATW-EARLY-DUE-DATE | Check for agreed advance payment before sending an overdue notice. |
| ATW-DE-VAT-RATE | For an apparent domestic German sale from 2021 onward, check a rate outside the usual [19% and 7%](https://www.gesetze-im-internet.de/ustg_1980/__12.html). The place of supply and special rules can change the rate. |
| ATW-VAT-SIGN | Compare the signs of VAT and the taxable amount with the sale or credit. |
| ATW-DUPLICATE-DISCOUNT | Check whether the order allows both discounts. |
| ATW-CURRENCY-MISMATCH | Confirm the currency of each amount before you recalculate it. VAT reported separately in the accounting currency can be correct. |
| ATW-OVERPAYMENT | Match deposits to your ledger. Confirm any credit before collecting or refunding money. |

Use the original UBL or CII XML for the most complete check. A JavaScript object can omit currency labels or lose decimal precision.
These warnings leave the compliance verdict unchanged. The checker cannot verify the order, bank activity or terms you agreed with the buyer.

### Compare an invoice with your records

An invoice can add up even if the supplier doubled a price or the bank account changed.
Use the approved order, a previous price list or bank details you already trust.
Keep those records separate from the invoice you are checking.

Save the records as `records.json`. For example, to check only the bank account, use
`{"sellerVatId":"DE123456789","trustedIbans":["DE02120300000000202051"]}`
with the fictional sample invoice. Replace the sample with your own approved records before checking a real invoice.

```sh
en16931 --check-records invoice.xml records.json
```

Both files stay on your computer. The command prints JSON with the invoice verdict,
rule IDs and comparison results. Exit code 0 means the supplied checks matched and
validation found no errors or warnings. Code 1 means review the results. Code 2 means
check your command or files. Each file must be at most 16 MiB.

In JavaScript, pass as many of the three record sets as you have.

```js
import { compareFinancialRecords, validate } from "@attestwire/en16931";

const validation = validate(xml);
const comparison = compareFinancialRecords(xml, {
  sellerVatId: "DE123456789",
  trustedIbans: ["DE02120300000000202051"],
  purchaseOrder: {
    reference: "PO-42", currency: "EUR",
    lines: [{ sellerItemId: "A1", unitCode: "C62", unitPrice: "8.50", quantity: "12" }]
  },
  historicalPrices: [
    { sellerItemId: "A1", unitCode: "C62", unitPrice: "8.00", currency: "EUR" }
  ]
});
```

Use decimal strings for net prices, price base quantities (`baseQuantity`, default 1)
and the remaining approved order quantity (`quantity`, optional). Split lines count
toward that balance. Match by order line (`orderLineReference`) or seller item ID.
Provide one applicable historical price per item, unit and currency.

Read `comparison.checks` for each result and next step. A `review` means a difference
needs attention. A `partial` result means some evidence is missing or ambiguous.
The checker supports commercial invoices (type 380) in UBL or CII. Other documents
can return `unsupported`. A `matched` result covers only the supplied comparisons.
It cannot prove account ownership, receipt of goods or permission to pay.
If the bank account differs, pause payment and call the supplier on a number already on file.

### Rounding

**Checking an existing XML file.** Pass the original file to `validate`.
JavaScript numbers can lose a cent on very large invoices. When amounts exceed
the numeric model, the validator checks supported calculations directly from
the XML decimals. It returns `invoice: null` to prevent a rounded copy.
If the check can read the totals exactly, `result.exactTotals` contains the
declared amounts as decimal strings. Check `result.valid` before relying on
them. Keep the strings as text or use a decimal library.

The exact check needs unambiguous amounts and supports decimal operands of up
to 100 characters, including the sign and decimal point. If the file exceeds
these limits, review the findings. Never shorten an amount just to pass a check.

To see whether KoSIT might reject a correct sum, call
`validate(xml, { mode: "strict" })` and check `result.verdicts.kositAccepted`.
KoSIT can round large amounts differently. Keep the exact amounts and check
the reported rule with the receiver.

**Creating an invoice.** The numeric model supports amounts and calculated
totals up to `70,368,744,177,663.99` in either direction
(`MAX_MONETARY_AMOUNT`). This is a JavaScript limit. EN 16931 sets no ceiling.
For larger amounts, `validateInput` reports `ATW-AMOUNT-OUT-OF-RANGE`.
`computeTotals` and the generators throw `AmountRangeError`.
Use the original XML for a check. Converting the amounts to JSON numbers
first can lose precision before validation starts.

EN 16931 sums **already-rounded** line amounts. Rounding only the final sum
drifts by a cent or two on long invoices and gets rejected under BR-CO-10.
`round2` is half-up and works around both JS traps: `Math.round(1.005 * 100)/100`
is `1.00`, and `(2.675).toFixed(2)` is `"2.67"`. Both are wrong for tax.

## Conformance

KoSIT, the German government's validator, accepts all eleven sample invoices
this library generates. One of them draws a warning from a European rule that
KoSIT itself has marked as broken and replaced; it passes the replacement.
None draws an error.

Validator 1.6.3, XRechnung configuration 3.0.2 (build of 31 August 2026), CEN
CII schematron 1.3.16, XRechnung CII schematron 2.6.0; recorded 24 September
2026 against engine 0.10.0. The validator's summary line was
`Acceptable: 11 Rejected: 0`. The three UBL invoices go through KoSIT's
`EN16931 XRechnung (UBL Invoice)` scenario, the two UBL credit notes through
its separate `EN16931 XRechnung (UBL CreditNote)` scenario against
`UBL-CreditNote-2.1.xsd`, and the six CII documents through
`EN16931 XRechnung (CII)`. Reproduce it with
[`scripts/kosit-check.sh`](scripts/kosit-check.sh), which needs a JDK; the
recorded output is in [`scripts/kosit-check.md`](scripts/kosit-check.md),
together with the credit-note probes and the two findings the CII run caught
before it went green.

<sub>The warning is `CII-SR-475` on the extended CII fixture, a rule that
miscounts attachments when an invoice has more than one
([CEN issue 508](https://github.com/ConnectingEurope/eInvoicing-EN16931/issues/508)).
KoSIT's configuration lowers it to information and checks `BR-TMP-4` instead,
which passes.</sub>

Even so, the run is a conformance check on eleven documents, not a parity suite:
it says nothing about the paths those fixtures do not exercise, and
`validateInput` is a pre-flight rather than a schematron (see
[Not implemented yet](#not-implemented-yet)).

**The same goes for Peppol and France.** [`scripts/peppol-check.sh`](scripts/peppol-check.sh)
puts the `peppol-bis-3` output through OpenPEPPOL's own schematrons, in both
syntaxes, and [`scripts/dgfip-check.sh`](scripts/dgfip-check.sh) checks the
fixtures against the schemas the French DGFiP publishes. What each run found,
and what was changed because of it, is recorded next to the script.

**Beyond the fixtures, the engine is tested adversarially.** Fuzzing and
parameter sweeps look for input that makes it throw or write a document it
would itself reject. Mutation testing looks for rules whose behaviour could
change with every test still green. Differential runs put the same documents,
official test files and hand-built hostile ones, through this package *and*
through KoSIT or the Peppol schematron, rule by rule. In the latest run, over
163 documents, every disagreement is classified and there is no case of the
official validator firing a rule this package implements while this package
stayed silent. The [CHANGELOG](CHANGELOG.md) lists what each round found and
fixed.

## Scope

### Implemented

| Area | Coverage |
| --- | --- |
| **XRechnung 3.0 UBL generation** | Full document: namespaces, BT-24/BT-23, header terms, both parties (incl. electronic address with `schemeID`, VAT vs. national tax scheme, legal entity, party and registration identifiers with their ISO 6523 schemes, trading name, contact), payee and tax representative parties, delivery group, payment means with card (`cac:CardAccount`) and direct debit (`cac:PaymentMandate`), payment terms, tax breakdown, monetary totals, lines. Plus document and line allowances and charges (`cac:AllowanceCharge`), invoicing periods at both levels, preceding invoice references (`cac:BillingReference`), the project/contract/despatch/receipt/tender/sales-order references, the invoiced object identifier and supporting documents (`cac:AdditionalDocumentReference`, including an embedded base64 attachment), item identifiers, origin country, commodity classification and item attributes, a second `cac:TaxTotal` for the VAT accounting currency, and the price allowance for BT-147/BT-148. Element order follows `UBL-Invoice-2.1.xsd`, and all three fixtures validate against the UBL 2.1 XSD. |
| **UBL credit notes** | `invoiceTypeCode: "381"` (or any other code on the credit-note half of UNTDID 1001) emits a `ubl:CreditNote` instead: the `CreditNote-2` namespace, `cbc:CreditNoteTypeCode`, `cac:CreditNoteLine` with `cbc:CreditedQuantity`, the tax point date before the type code, contract and additional references before the originator reference, and BT-9 in `cac:PaymentMeans/cbc:PaymentDueDate` because that document has no `cbc:DueDate`. Element order follows `UBL-CreditNote-2.1.xsd`; both credit-note fixtures pass KoSIT's own `EN16931 XRechnung (UBL CreditNote)` scenario. Every other business term is in the same place as on an invoice, and the whole rule set applies unchanged. |
| **XRechnung 3.0 UBL ingestion** | `parseUbl` (still exported as `parseUblInvoice`) reads a UBL 2.1 `Invoice` **or `CreditNote`** document back into the input model — every element the generator emits, resolved by namespace URI rather than by prefix, in any element order. Round-tripped over every committed fixture: parse then regenerate returns the identical document, and it validates identically. Anything not carried into the model is returned in `unmapped`. The XML reader is hand-rolled for the UBL subset and refuses DOCTYPEs, custom entities, mixed content and over-sized, over-deep or over-wide documents. The document type is detected from the root element and reported in `invoiceTypeCode`, so a credit note read here regenerates as a credit note. UBL is not carried in a PDF; for the CII-in-PDF case see `extractFacturX`. See [Reading an existing UBL invoice](#reading-an-existing-ubl-invoice). |
| **CII (D16B) generation** | `generateCii` emits a `rsm:CrossIndustryInvoice` for `xrechnung-cii`, `facturx-en16931`, `en16931` and `peppol-bis-3`, from the same `InvoiceInput`, with the same computed totals. Full document: the exchanged-document context (BT-23/BT-24), header terms, both trade parties (identifier vs. global identifier, legal organisation, contact, address, endpoint, VAT and national tax registrations), tax representative, payee, ship-to party and delivery event, payment means with financial card and direct debit, the VAT breakdown, document and line allowances and charges, billing periods at both levels, preceding invoices, the referenced-document family (BG-24 / BT-17 / BT-18 / BT-128, told apart by type code), procuring project, the monetary summation including BT-111, and lines with gross and net price, item identifiers, classification, origin country and attributes. Element order follows `CrossIndustryInvoice_*_100pD16B.xsd`; all six CII fixtures pass the D16B XSD and both CII schematrons. CII has no separate credit-note document, so a credit note is the same `rsm:CrossIndustryInvoice` with `ram:TypeCode` 381 and no other difference. |
| **CII (D16B) ingestion** | `parseCiiInvoice` reads a `CrossIndustryInvoice` back into the input model — every element the CII generator emits, resolved by namespace URI rather than by prefix, in any element order. Round-tripped over every committed CII fixture: parse then regenerate returns the identical document, and it validates identically. Same hardened XML reader and same security limits as the UBL path. Anything not carried into the model is returned in `unmapped`. |
| **BT coverage** | BT-1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161. |
| **Arithmetic** | BT-131 = quantity × (BT-146 / BT-149) − Σ BT-136 + Σ BT-141; BT-106 = Σ BT-131; BT-107 = Σ BT-92; BT-108 = Σ BT-99; BT-109 = BT-106 − BT-107 + BT-108; the BG-23 taxable amount per (category, rate) group nets document allowances out and charges in; BT-117 from BT-116 × BT-119; BT-110 = Σ BT-117; BT-112 = BT-109 + BT-110; BT-115 = BT-112 − BT-113 + BT-114. Per-line half-up rounding, and sums taken over the rounded values. BT-107 and BT-108 stay separate sums even where the breakdown nets them — that asymmetry is the standard's. |
| **Rules** | 427 standards-based rule IDs with teaching errors (enumerated below), plus 43 `ATW-` findings of our own (listed at the end of the enumeration) — 470 distinct rule ids. 470 are reachable from caller input; none constrain only the library's own computed arithmetic. Both figures are read off a test run, not typed: `src/rules-invariants.test.ts` fires a battery of deliberately-broken invoices, and every rule id in the source must be either fired by it or named in that file's `ARITHMETIC_INVARIANTS` list with the reason no input can reach it. A rule that is neither fails the suite, so the guard is completeness rather than a number. That list is empty since 0.10.0, and the history of both figures is in the [CHANGELOG](CHANGELOG.md): the 0.9.0 README said 25 such rules, and every one turned out to be reachable from a document read from XML, three of them (BR-45, BR-46, BR-48) once 0.10.0 started checking the breakdown a document states. |
| **KoSIT conformance of the fixtures** | Checked on release against the official validator 1.6.3 / XRechnung 3.0.2 config (build of 2026-08-31) — for UBL: the UBL 2.1 XSD, the EN 16931 schematron and the XRechnung CIUS schematron; for CII: the UN/CEFACT D16B XSD, the EN 16931 CII schematron (1.3.16) and the XRechnung CII schematron (2.6.0). The two UBL credit notes are judged by KoSIT's separate `EN16931 XRechnung (UBL CreditNote)` scenario, against `UBL-CreditNote-2.1.xsd`. Eleven documents, not a parity suite — **recorded 2026-09-24 against engine 0.10.0, `Acceptable: 11 Rejected: 0`**. One of them draws a warning from a European rule that KoSIT itself has marked as broken and replaced; it passes the replacement. None draws an error. (The warning is `CII-SR-475` on the extended CII fixture; the XRechnung configuration lowers it to information and checks `BR-TMP-4` instead. See `scripts/kosit-check.md`, which also records the eight credit-note probes and the two findings the CII run caught first.) Run `./scripts/kosit-check.sh` yourself before relying on it. |

Rules implemented, by family. This list is maintained by hand; the
[rule reference](https://attestwire.com/rules/) derives its own from the engine.

- **Peppol XML**: Selected checks include R051 for UBL invoice amounts, R053 for VAT totals and CL002 and CL003 for discount and charge codes. We check selected UBL and CII structures.
- **Incoming files**: XRechnung 3.0 imports additional Peppol checks. The
  process and endpoints are required and R120 is a warning on this profile.
  These checks also cover CVD 0.9, selected extension rules, element order, repetition and required attributes
  derived from the UBL 2.1 and CII D16B schemas. The library checks received
  XML before information is lost in mapping. It does not run a full XSD.
  New rule IDs include `BR-DE-CVD-01` through `05`, `06-a` and `06-b`,
  `BR-DEX-01`, `03` through `14`, `BR-TMP-CVD-01`, `BR-TMP-2` and `3`,
  `PEPPOL-EN16931-` R001, R008, R043, R043-1, R043-2, R044, R054, R101 and R130,
  `CII-DT-021`, `022`, `031`, `097` and `CII-SR-454`, `UBL-CR-` 646, 666 and 673, `UBL-SR-` 04, 05, 19, 43,
  44, 46, 47, 48 and 51, `ATW-XSD-CII-SEQUENCE`, `ATW-XSD-UBL-DUE-DATE` and
  `ATW-XSD-UBL-STRUCTURE`.
- **Document and party**: `BR-01` (on a document read from XML that states no
  BT-24), `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`, `BR-07`,
  `BR-08`, `BR-09`, `BR-10`, `BR-11`, `BR-12`, `BR-13`, `BR-14`, `BR-15`,
  `BR-16`, `BR-17` (payee), `BR-18`, `BR-19`, `BR-20`, `BR-56` (seller tax
  representative), `BR-57`, `BR-CO-26`.
- **Lines**: `BR-21`, `BR-22`, `BR-23`, `BR-24`, `BR-25`, `BR-26`, `BR-27`,
  `BR-28`, `BR-CO-04`.
- **Allowances and charges**. Document level (BG-20/BG-21): `BR-31`, `BR-32`,
  `BR-33`, `BR-36`, `BR-37`, `BR-38`, `BR-CO-11`, `BR-CO-12`, `BR-CO-21`,
  `BR-CO-22`. Line level (BG-27/BG-28): `BR-41`, `BR-42`, `BR-43`, `BR-44`,
  `BR-CO-23`, `BR-CO-24`.
- **VAT breakdown**: `BR-45`, `BR-46`, `BR-47`, `BR-48`, `BR-CO-17`,
  `BR-CO-18`.
- **VAT categories**: the `-01` (breakdown cardinality), `-02` (seller
  identification), `-03`/`-04` (allowance and charge identification), `-05`
  (line rate), `-06`/`-07` (allowance and charge rate), `-08` (taxable amount),
  `-09` (VAT amount) and `-10` (exemption reason) rules for all nine
  categories: `BR-S-*`, `BR-Z-*`, `BR-E-*`, `BR-AE-*`, `BR-IC-*`, `BR-G-*`,
  `BR-O-*`, `BR-AF-*`, `BR-AG-*`. Three of the nine are not named after the
  code BT-151 carries: category K is `BR-IC-*`, L is `BR-AF-*` and M is
  `BR-AG-*`, which is why `CATEGORY_RULE_INFIX` exists. The `-10`
  rules cut both ways: on the exempting categories they require an exemption
  reason, and on S and Z they forbid one. On top of those sit `BR-IC-11`,
  `BR-IC-12`, `BR-O-11`, `BR-O-12`, `BR-O-13` and `BR-O-14`.
- **Arithmetic against caller-declared totals**: `BR-CO-10`, `BR-CO-13`,
  `BR-CO-14`, `BR-CO-15`, `BR-CO-16`.
- **Periods and dates**: `BR-29`, `BR-30`, `BR-CO-03`, `BR-CO-19`, `BR-CO-20`.
- **References, items and attachments**: `BR-50`, `BR-51`, `BR-52`, `BR-53`,
  `BR-54`, `BR-55`, `BR-64`, `BR-65`.
- **Decimal precision**: `BR-DEC-01`, `BR-DEC-02`, `BR-DEC-05`, `BR-DEC-06`,
  `BR-DEC-09`, `BR-DEC-10`, `BR-DEC-11`, `BR-DEC-12`, `BR-DEC-13`, `BR-DEC-14`,
  `BR-DEC-15`, `BR-DEC-16`, `BR-DEC-17`, `BR-DEC-18`, `BR-DEC-19`, `BR-DEC-20`,
  `BR-DEC-23`, `BR-DEC-24`, `BR-DEC-25`, `BR-DEC-27`, `BR-DEC-28`.
- **Code lists**. Every `BR-CL-*` rule in the reference schematron:
  `BR-CL-01`, `BR-CL-03`, `BR-CL-04`, `BR-CL-05`, `BR-CL-06`, `BR-CL-07`,
  `BR-CL-08`, `BR-CL-10`, `BR-CL-11`, `BR-CL-13`, `BR-CL-14`, `BR-CL-15`,
  `BR-CL-16`, `BR-CL-17`, `BR-CL-18`, `BR-CL-19`, `BR-CL-20`, `BR-CL-21`,
  `BR-CL-22`, `BR-CL-23`, `BR-CL-24`, `BR-CL-25`, `BR-CL-26`. (There is no
  BR-CL-02, -09 or -12.)
- **VAT identifiers**: `BR-CO-09`, including the Greek `EL` derogation.
- **Payment**: `BR-49`, `BR-61`.
- **Peppol checks for Dutch sellers** include `NL-R-001`, `NL-R-002`, `NL-R-004`, `NL-R-005`, `NL-R-006`, `NL-R-007`, `NL-R-008`.
- **Peppol checks for Italian sellers** include `IT-R-001`, `IT-R-002`, `IT-R-003`, `IT-R-004`.
- **Additional document checks** include `CII-SR-455`, `CII-SR-456`, `CII-SR-459`, `CII-SR-460`, `CII-SR-461`, `CII-SR-462`, `CII-SR-463`, `CII-SR-470`, `CII-SR-472`, `CII-SR-473`, `DE-R-001`, `DE-R-002`, `DE-R-003`, `DE-R-004`, `DE-R-005`, `DE-R-006`, `DE-R-008`, `DE-R-014`, `DE-R-015`, `DE-R-016`, `DE-R-018`, `DE-R-022`, `DE-R-030`, `DE-R-031`, `DE-R-023-1`, `DE-R-023-2`, `DE-R-024-1`, `DE-R-024-2`, `DE-R-025-1`, `DE-R-025-2`, `NL-R-003`, `NL-R-009`, `UBL-DT-01`, `UBL-SR-35`, `UBL-SR-36`, `UBL-SR-37`, `UBL-SR-52`, `UBL-SR-54`, `UBL-SR-55`.
- **XRechnung CIUS**: `BR-DE-1`, `BR-DE-2`, `BR-DE-3`, `BR-DE-4`, `BR-DE-5`,
  `BR-DE-6`, `BR-DE-7`, `BR-DE-8`, `BR-DE-9`, `BR-DE-10`, `BR-DE-11`,
  `BR-DE-14`, `BR-DE-15`, `BR-DE-16`, `BR-DE-17`, `BR-DE-18`, `BR-DE-19`,
  `BR-DE-20`, `BR-DE-22`, `BR-DE-23-a`, `BR-DE-23-b`, `BR-DE-24-a`,
  `BR-DE-24-b`, `BR-DE-25-a`, `BR-DE-25-b`, `BR-DE-26`, `BR-DE-27`,
  `BR-DE-28`, `BR-DE-30`, `BR-DE-31`, `BR-DE-TMP-32`.
- **Transport**: `BR-62`, `BR-63`, `PEPPOL-EN16931-R010`,
  `PEPPOL-EN16931-R020`.
- **Peppol BIS Billing 3.0** (selected rules also run on XRechnung 3.0 files):
  `PEPPOL-EN16931-R003`, `R005`, `R040`, `R041`, `R042`, `R046`, `R055`,
  `R061`, `R110`, `R111`, `R120`, `R121`; the code-list rules
  `PEPPOL-EN16931-CL007` and `CL008`; the process rules
  `PEPPOL-EN16931-P0100`, `P0101`, `P0110`, `P0112` and the VATEX/category
  pairs `P0104`, `P0105`, `P0106`, `P0107`, `P0108`, `P0109`, `P0111`; the
  date format rule `PEPPOL-EN16931-F001`; and the national
  identifier checks `PEPPOL-COMMON-R040` .. `R047`, `R049`, `R050`,
  `R052` .. `R055`, `R056-1`, `R056-2` and `R057`.
- **Regional VAT categories**. Italian split payment (`B`) uses `BR-B-01` and `BR-B-02`. Settlement and domestic filing remain outside the library. IGIC (`L`): `BR-AF-01` .. `BR-AF-10`;
  IPSI (`M`): `BR-AG-01` .. `BR-AG-10`.
- **Library limitations and bindings** (`ATW-` prefix, not rules of the
  regulation). Input the XML could not carry faithfully:
  `ATW-INPUT-TYPE`, `ATW-TEXT-NOT-XML`, `ATW-NUMBER-NOT-FINITE`,
  `ATW-NUMBER-TOO-LARGE`, `ATW-VAT-RATE-OUT-OF-RANGE`, `ATW-VAT-RATE-ROUNDED`, `ATW-OVT-INVALID`,
  `ATW-DATE-NOT-A-CALENDAR-DATE`, `ATW-PROFILE-UNKNOWN`,
  `ATW-AMOUNT-OUT-OF-RANGE`. Totals a
  document states but no reader can use: `ATW-DECLARED-TOTAL-NOT-FINITE` and
  `ATW-DECLARED-TOTAL-NOT-A-NUMBER`. And the four credit-note findings:
  `ATW-CREDIT-NOTE-NEGATIVE-AMOUNTS`, `ATW-CREDIT-NOTE-DUE-DATE-UNBOUND`,
  `ATW-CREDIT-NOTE-PROJECT-REFERENCE-UNBOUND` and
  `ATW-CREDIT-NOTE-NO-PRECEDING-INVOICE`. And a warning about the caller's
  units: `ATW-VAT-RATE-FRACTION`, a category S or L rate between 0 and 1,
  which is almost always a fraction (0.19) passed where the percentage (19)
  belongs. And the five findings about VAT scenarios (see
  [Say what happened, not the code](#say-what-happened-not-the-code)):
  `ATW-VAT-SCENARIO-UNKNOWN`, `ATW-VAT-SCENARIO-CONFLICT`,
  `ATW-VAT-SCENARIO-FACT-MISSING` and `ATW-VAT-SCENARIO-UNSUPPORTED`, all
  fatal, and `ATW-VAT-SCENARIO-APPLIED`, the `information` note of what a
  scenario filled in; and its payment twin, `ATW-PAYMENT-MEANS-INFERRED`,
  the note for a payment means code inferred from the account.
  The [currency checks](#erpnext) include `ATW-DUPLICATE-VAT-CURRENCY`,
  `ATW-CONVERTED-VAT-SIGN` and the advisory `ATW-SEPA-SETTLEMENT-CURRENCY`.
  The [financial checks](#financial-checks) flag `ATW-VAT-SIGN`, `ATW-OVERPAYMENT`,
  `ATW-CURRENCY-MISMATCH`, `ATW-DUPLICATE-DISCOUNT`, `ATW-LARGE-ROUNDING`,
  `ATW-NEGATIVE-PREPAYMENT`, `ATW-DUPLICATE-CHARGE`, `ATW-EARLY-DUE-DATE`
  and `ATW-DE-VAT-RATE`.
  And five warnings about identifiers, described under
  [Identifier checks](#identifier-checks): `ATW-LEITWEG-ID-INVALID`,
  `ATW-IBAN-INVALID`, `ATW-BIC-INVALID`, `ATW-SIREN-INVALID` and
  `ATW-SIRET-INVALID`. (`ATW-CREDIT-NOTE-UNSUPPORTED` was removed when the
  limitation it described was.)

### Code lists

Every coded field this model can express is checked against the **complete
official list**, not against a shape. The tables live in `src/codelists/` and are
generated by `scripts/build-codelists.mjs` from `EN16931-UBL-codes.sch` and
`EN16931-UBL-model.sch` in
[ConnectingEurope/eInvoicing-EN16931](https://github.com/ConnectingEurope/eInvoicing-EN16931)
at `validation-1.3.16`, the same artefacts the KoSIT validator evaluates, so the
lists cannot drift from the ones you will be judged against.

| List | Codes | Rule |
| --- | --- | --- |
| UNTDID 1001 invoice type | 50 | `BR-CL-01` |
| ISO 4217 currency | 178 | `BR-CL-03`, `BR-CL-04`, `BR-CL-05` |
| ISO 3166-1 country | 251 | `BR-CL-14`, `BR-CL-15` |
| UNTDID 4461 payment means | 84 | `BR-CL-16` |
| UNCL5305 VAT category | 10 | `BR-CL-17`, `BR-CL-18` |
| UN/ECE Rec 20 + Rec 21 unit | 2,162 | `BR-CL-23` |
| CEF EAS scheme | 104 | `BR-CL-25` |
| ISO 6523 ICD scheme | 243 | `BR-CL-10`, `BR-CL-11`, `BR-CL-21`, `BR-CL-26` |
| UNTDID 2005 tax point date | 3 | `BR-CL-06` |
| UNTDID 1153 object scheme | 818 | `BR-CL-07` |
| UNCL 4451 note subject | 383 | `BR-CL-08` |
| UNTDID 7143 item classification scheme | 185 | `BR-CL-13` |
| UNCL 5189 allowance reason | 19 | `BR-CL-19` |
| UNCL 7161 charge reason | 178 | `BR-CL-20` |
| CEF VATEX exemption reason | 88 | `BR-CL-22` |
| Attachment MIME type | 6 | `BR-CL-24` |

Two details the generator script enforces rather than assumes. BR-CL-08's list
lives in `EN16931-UBL-model.sch` and not in the codes file, because UBL has
no element for BT-21 and the note subject code has to be asserted inside the
model rules; the script fetches both files. And `BR-CL-11`, `BR-CL-21` and
`BR-CL-26` each restate the ISO 6523 list in full; the script asserts all three
literals are byte-identical to `BR-CL-10`'s before exporting one shared array,
so a drift upstream fails the build instead of being silently resolved in
someone's favour.

Each list is a side-effect-free module exporting a frozen array and a `Set`. The
whole set is 16.6 kB gzipped, 6.0 kB of which is the unit list; a bundler that
sees no reference to a list drops it.

**Unit words.** Most `BR-CL-23` findings are a word where the code belongs:
"Stk", "Std.", "Stunden", "hours", "pièces". `resolveUnitCode(text)` returns the
Rec 20 code such a word stands for, as `{ code, name }`, or `undefined`, for
the common English, German and French unit words, ignoring case, surrounding
punctuation and a plural in brackets ("Stunde(n)"). When a refused unit is one
of them, the finding's `fix` and `example` name the code. "Stück", "piece" and
"pièce" resolve to `H87` (piece), and "Einheit", "unit" and "unité" to `C62`
(one), the split XRechnung practice makes; both codes are valid for a count.
Every code it returns is in the shipped list, and it does not guess: a word
with two readings, such as "d" or "ton", resolves to nothing.

### Where the two syntaxes disagree

UBL and CII are not two spellings of one rule set. Where the reference
schematrons word the same rule differently, this build follows each one rather
than picking a compromise, so the verdict depends on `profile`.

The clearest case is **BR-CO-09**, the country prefix on a VAT identifier. UBL
tests `contains(' 1A AD … ZW ', substring(cbc:CompanyID,1,2))`; CII wraps the
needle in spaces, `concat(' ', substring(.,1,2), ' ')`. Neither folds case and
neither strips whitespace, and the two literal lists are not even the same list:
UBL carries `SS` and not `AN`, CII carries `AN` and not `SS`. So:

| BT-31 | UBL | CII |
| --- | --- | --- |
| `DE123456789` | accepted | accepted |
| `de123456789` | **refused** | **refused** |
| `D E123456789` | accepted (`"D "` is inside `"AD "`) | **refused** |
| ` DE123456789` | accepted (`" D"` is inside `" DE"`) | **refused** |
| `SS123456789` | accepted | **refused** |
| `AN123456789` | **refused** | accepted |

All of these were put to the KoSIT validator in both syntaxes; the table is the
validator's answers, not a reading of the rule text. The `en16931` profile can
be emitted as either syntax, so an input carrying it has to satisfy both.

### Not implemented yet

The list below is what is known to be missing, not a survey of what is.

| Area | Status |
| --- | --- |
| **Full schematron parity** | Not reached, and this table is not a complete account of the gap. The build implements a large part of EN 16931 core, the XRechnung CIUS and Peppol BIS Billing 3.0 — 470 rule ids reachable from caller input — and the rows below name the exclusions we know about. They are not exhaustive: four separate coverage gaps were found in the two days before 0.4.0 (the seller half of `BR-AE-02`, `BR-CO-09` on BT-63, `BR-CL-14` on BT-69, and declared-versus-computed checks on BT-131, BT-116 and BT-117), none of which appeared in any earlier version of this list. Nothing in this repository measures coverage against the schematron, so treat an absent row as "not yet noticed", not as "does not exist". `validateInput` is still a fast pre-flight over the JSON input model, **not** an authority — it reads your input, not the XML a receiver will judge, so a document it accepts can in principle still be rejected by KoSIT. For the authoritative verdict, run KoSIT itself: `scripts/kosit-check.sh` shows how. |
| **Amounts above 70,368,744,177,663.99** | Check the original XML with `validate` to preserve cents. Numeric generation still has a limit. See [Rounding](#rounding). |
| **XRechnung Extension and CVD profiles** | `BR-DEX-*` and `BR-DE-CVD-*` apply to customization ids this build does not emit. Received files get the selected checks listed above. |
| **Rules that cannot be tested mechanically** | `BR-CO-05`, `BR-CO-06`, `BR-CO-07` and `BR-CO-08` require a reason code and a reason text to "indicate the same type of allowance". The reference schematron binds all four to `true()` — the regulator does not test them either. `BR-CO-25` is absent from both the reference schematron and Peppol's, so implementing it would reject documents the authority accepts. |
| **Rules the generator controls** | `BR-DE-21` constrains BT-24, which `generateXRechnungUBL` derives from `profile`; the only override is `GenerateOptions.customizationId`, which `validateInput` never sees. `BR-DE-13` is in the same position. They belong to a document-validation entry point, not an input pre-flight. `BR-01` (BT-24 present at all) does run on a document read from XML, since 0.9.0. |
| **Validating existing XML** | `validate` reads an existing file — a UBL 2.1 `Invoice` or `CreditNote`, a CII document, or the XML inside a Factur-X / ZUGFeRD PDF — into the input model and checks both the XML tree and the parsed values. This pre-flight covers selected syntax rules. Two consequences. First, a rule that constrains the XML rather than the input — `BR-DE-13` and `BR-DE-21` on BT-24 — still does not run. Second, the reader recomputes the totals and the VAT breakdown from the lines, and checks the document's own stated figures against them — the totals, and since 0.9.0 the stated VAT breakdown too, with the tolerances each official binding uses — and checks them for presence: a document that does not state BT-106, BT-109, BT-112 or BT-115 fails `BR-12`/`BR-13`/`BR-14`/`BR-15`, and one that states a total no reader can turn into a number fails `ATW-DECLARED-TOTAL-NOT-A-NUMBER`. Since 0.10.0, `validate` points each finding at the element in the file itself — see [Locations](#locations). |
| **Writing a Factur-X / ZUGFeRD PDF** | Use [Attestwire’s hosted client](#get-a-pdf-from-nodejs) for a new PDF or [preserve an existing design](https://api.attestwire.com/docs?utm_source=npm_readme&utm_campaign=hosted_proof#hosted-proof). The main import’s `generateCii` returns the CII XML payload. |
| **Peppol rules inside the XRechnung schematron** | Received XRechnung 3.0 files run selected Peppol checks including R001, R005, R008, R010, R020, R040, R041, R042, R046, R054, R055, R110 and R111. Coverage is partial. Run the official KoSIT configuration for a reference verdict. |
| **Peppol identifier rules at CII-only positions** | In CII, Peppol's national identifier rules (`PEPPOL-COMMON-R040` .. `R057`) apply to any `ram:ID`, `ram:GlobalID` or `ram:URIID` with the scheme, which also reaches the deliver-to location identifier (BT-71) and the item standard identifier (BT-157). In UBL they apply only to electronic addresses, party identifiers and legal registration identifiers, and this build checks exactly those. So a malformed identifier under, say, scheme 0096 in BT-71 passes here and fails Peppol's CII schematron, fatally for the fatal rules. UBL, Peppol's mandatory syntax, is unaffected. |
| **Self-billing** | The *documents* are supported — BT-3 `389` (self-billed invoice) and `261` (self-billed credit note) generate, parse and validate, and both are lawful EN 16931 type codes on the ordinary root elements. What is not here: the UBL `SelfBilledInvoice` and `SelfBilledCreditNote` root elements (which EN 16931's UBL binding does not use), and anything about the self-billing *process* — the buyer-issues-the-document agreement, the supplier's approval loop, the reverse party mapping. If your platform requires one of those root elements, this package will not produce it. Note also that `261` is outside XRechnung's eight-code list, so it draws a `BR-DE-17` warning there — KoSIT agrees, at warning level, and accepts the document. |
| **Debit notes** | Not supported, and not planned: UBL has a `DebitNote` root element and EN 16931 has no binding for it. |
| **BT-11 on a UBL credit note** | `cac:ProjectReference` does not exist in `UBL-CreditNote-2.1.xsd`, so no conformant UBL credit note can carry a project reference. Reported as `ATW-CREDIT-NOTE-PROJECT-REFERENCE-UNBOUND` rather than dropped silently. The CII binding keeps it. |
| **`BR-CO-09` under the generic `en16931` profile** | The rule's list of accepted VAT prefixes is not the same list in the two syntaxes: UBL carries `SS` and not `AN`, CII carries `AN` and not `SS`. `profile: "en16931"` can be emitted as either document, so a value has to satisfy **both** lists — reporting only the laxer one would hand you `valid: true` on an input KoSIT rejects the moment you call the other generator. The cost is the other direction: `SS123456789` (South Sudan, a real ISO 3166-1 code) is a fatal `BR-CO-09` here under `en16931`, clean under `xrechnung-ubl`, and the UBL document carrying it is accepted by KoSIT. If you emit UBL only, say so with `profile: "xrechnung-ubl"` or `"peppol-bis-3"` and the rule is evaluated against the UBL list alone. The same applies to `AN` for a CII-only emitter. |
| **VIES lookups** | Out of scope for this package. |

## Fixtures

`fixtures/` ships in the npm tarball and holds eleven generated documents, all
checked against the official KoSIT validator on release:

- `xrechnung-ubl-minimal.xml`: domestic German invoice, two lines at 19% and 7%.
- `xrechnung-ubl-reverse-charge.xml`: cross-border DE→NL, VAT category AE.
- `xrechnung-ubl-discount.xml`: a German Schlussrechnung: a line allowance, a
  document allowance and a document charge in the 19% group, two VAT rates, an
  invoicing period instead of a delivery date, a reference to the
  Abschlagsrechnung it settles, a prepayment of 500.00 and a rounding amount of
  0.47 that takes the payable figure to a round 1 680.00.
- `xrechnung-cii-minimal.xml`, `xrechnung-cii-reverse-charge.xml`,
  `xrechnung-cii-discount.xml`: the same three invoices in CII. The inputs
  differ from the UBL ones only in `profile`, which is asserted by a test, so
  the pair is a like-for-like comparison of the two bindings.
- `xrechnung-cii-extended.xml`: a wide CII invoice added so the validator sees
  the groups the other three never reach: payee (BG-10), seller tax
  representative (BG-11), direct debit (BG-19) with mandate, SEPA creditor
  identifier and debited account, deliver-to party and address (BG-13/BG-15),
  two supporting documents (one external, one with an embedded attachment), the
  VAT accounting currency and BT-111, the tax point date, a gross price with a
  discount, and the full set of item identifiers.
- `xrechnung-ubl-credit-note.xml`: the minimal invoice, credited in full, as a
  `ubl:CreditNote`. It exists to be diffed against `xrechnung-ubl-minimal.xml`:
  root element, namespace, type-code element, line element, quantity element and
  the home of BT-9 are the whole difference.
- `xrechnung-ubl-credit-note-discount.xml`: the Schlussrechnung's awkward
  shapes, credited: a line allowance, a document allowance and a document charge
  in the 19% group, two VAT rates, and a reference to the invoice being credited.
  All amounts positive, because the document type carries the direction.
- `xrechnung-cii-credit-note.xml`, `xrechnung-cii-credit-note-discount.xml`:
  the same two credit notes in CII, where the entire structural difference from
  an invoice is `ram:TypeCode` 381.

Regenerate and re-verify:

```bash
npm run build
node scripts/emit-fixtures.mjs
./scripts/kosit-check.sh      # needs a JDK 11+; see scripts/kosit-check.md
```

`kosit-check.sh` takes `JAVA_BIN=/path/to/bin/java` if `java` is not on your
`PATH`. Re-run it whenever a fixture is added: a new fixture is a document
nobody has validated.

`npm test` asserts the committed XML still matches current output, so generator
drift shows up as a test failure, not a stale file.

## Development

```bash
npm install
npm test      # unit tests, the committed fixtures, and the rule-coverage battery
npm run build
```

## Licence

MIT.

### Trademark

The MIT licence covers the code in this package and nothing else. "Attestwire"™ and
the Attestwire logo are trademarks of this project's owner, and no trademark
right is granted with the copyright licence.

Say what is true and there is no problem: that your product uses this library, or
is built on it, or validates with it. What the licence does not let you do is
name or brand a product or service "Attestwire", or word things so a reader would
take your work for ours or for something we endorse.
