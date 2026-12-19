# Recheck an invoice before sending

Run `validate(xml)` on the actual export. A JSON check cannot see XML elements that were repeated or omitted during export. Version 1.19 checks selected structure and attributes for XRechnung 3.0 UBL and CII, and for UBL declaring Peppol BIS Billing 3. It does not implement every schema facet, extension or Schematron rule. Use the receiver’s validator for a reference decision.

## Reproduce the release check

From the package directory after installing development dependencies, run

```sh
npm run build
out=$(mktemp -d)
node scripts/reference-check.mjs "$out"
```

The script reconstructs 471 files from two synthetic invoices and verifies the hash of each file. Run KoSIT Validator 1.6.3 with the XRechnung 3.0.2 configuration dated 2026-08-31 on the output directory for an independent comparison. Respect the configuration’s severity overrides. Fourteen files without a reference decision are excluded. The remaining cases check both modes for missed rejections, unexpected rejections and at least one matching error rule or structural finding on invalid files.

This is a regression test. The examples helped find the bugs. They cannot estimate how often real buyers will reject invoices.

## Fresh tests of 1.19.0

On a separate set of newly modified public examples, KoSIT rejected 304 XRechnung files. The default mode missed 8 and rejected 17 of 134 files KoSIT accepted, all involving unit codes. KoSIT compatibility mode missed 9 and rejected none of those 134. One file had no reference decision. Against schema and Peppol billing checks, both modes missed 11 of 117 rejections and passed all 47 accepted files. These are synthetic challenges with related templates. They measure agreement on these cases only.

## Release requirement from 1.20.0

Before releasing the engine, have a reviewer outside implementation create new synthetic controls and modified invoices for XRechnung and Peppol, with UBL and CII in each. Lock the SHA-256 hashes of the manifest and independent reference labels before sharing results. Keep invoice contents out of Git. Compare the last published engine, the frozen build in both modes, Summand, Kontor, fin.cx and Conformo on the same files. Disclose scopes and exceptions. If fixes follow disclosure, retain the first results and repeat with fresh cases.

Run the release check from the built package directory with the independent panel directory and the two previously recorded hashes.

```sh
node scripts/blind-gate.mjs --record "$PANEL" "$MANIFEST_SHA256" "$LABELS_SHA256"
node scripts/blind-gate.mjs
```

Commit the new versioned evidence under `scripts/blind/`. The panel directory must contain manifest.json, labels.json, XML files and one JSON result per method named in blind-gate.mjs. The recorder verifies input hashes and replays both modes against the build. Each evidence row holds an input hash, profile, syntax, reference stage and one letter per method. P means pass, R means reject, M means reject with a shared reference code and E means exception. The 1.19 file seeds the history with earlier input hashes only.

Publishing requires this version’s evidence and matching built JavaScript. For each profile, require at least 100 reference decisions, both positive and negative examples in each syntax and at most 5% excluded. Block increases in false passes or extra rejections, and decreases in the number of rule rejections with a matching code, versus the previous version in either mode. Report unresolved disagreements separately. The check can detect repeated file hashes. Independent review still matters because a hash cannot prove the authors never saw a template or that the edits reflect real use.

## 1.20.0 results

The first blind run caught 210 of 210 XRechnung rejections and 285 of 286 Peppol rejections. It missed a blank CII reference. We fixed BR-52 across reference types, then ran the revised build on a second panel that the implementers had not seen. The second panel used new edits and included some templates used before 1.20.

| Validator | XRechnung agreements out of 198 | Peppol agreements out of 196 |
| --- | ---: | ---: |
| Attestwire 1.19 strict | 191 | 181 |
| Attestwire 1.20 strict | 192 | 189 |
| Attestwire 1.20 KoSIT mode | 198 | 189 |
| Kontor 1.0.4 | 194 | 108 |
| Summand 2.0.1 | 193 | 173 |
| Conformo 0.2.3 | 179 | 168 |
| fin.cx 11.3.2 | 103 | 100 |

Both modes caught all 118 XRechnung rejections. Strict mode also rejected six unknown units that KoSIT accepted with a warning. On Peppol both modes missed 6 of 134 rejections, including five changes to VAT scheme identifiers and one missing German delivery postcode (DE-R-011). They blocked one additional file for decimal precision. Check the tax scheme and delivery address with the receiver’s validator before sending.

We used KoSIT 1.6.3 with XRechnung 3.0.2 and, separately, schema checks with CEN and Peppol 3.0.21 Schematron. One Peppol case had no reference verdict. Comparator exceptions earn no agreement. Kontor returned no decision for 4 XRechnung and 5 Peppol files, Conformo for 19 and 18, and fin.cx for 18 and 22. The tools cover different profiles. A substitution test on synthetic files cannot predict buyer acceptance.
