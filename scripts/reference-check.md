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
