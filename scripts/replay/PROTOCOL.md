# Comparing invoice XML checks, 29 December 2026

## What we measured

Use this comparison to see where a validator can miss an error or stop an invoice that passed another check. No buyer received an invoice. Attestwire ran the comparison on fictional data. A separate AI reviewer who knew the earlier findings designed and locked the new cases and reference outcomes before scoring the candidate. This is an internal holdout test. It cannot establish a buyer acceptance rate.

## Selection

We used the fictional Dolibarr adapter example to make two mixed VAT invoice templates. We changed the references, quantities, prices, tax amounts and balances using a new seed. Each combination of XRechnung or Peppol and UBL or CII includes four orders with different advances. Each order has one control and 47 variations. The 768 files share templates and closely related cases. Repeated errors can reflect one underlying issue.

We swept six changes to line prices and four changes to the invoice VAT total. We also varied dates, missing totals, quantities, units, registration schemes, Dutch addresses, allowances, charges, Unicode text, repeated fields and price bases. The dates include leap days in 2000 and 2100, and the last day of April followed by a nonexistent day. All 16 controls passed. The release check compares XML hashes against previous releases to reject duplicate inputs.

## Reference decisions

For XRechnung, KoSIT Validator 1.6.3 uses the XRechnung 3.0.2 configuration from the 2026-08-31 release (scenario date 2026-09-02). Its final acceptance decision accounts for configured severities. Processing errors are excluded, even when a wrapper reports a rejection.

For Peppol, we check the UBL 2.1 or CII D16B schema from that bundle and apply the CEN and Peppol 3.0.21 Schematron with Saxon. A schema failure or fatal or error assertion means rejection. A transform failure without a decisive schema error is excluded. We did not send any invoices to buyers or delivery networks.

## Competitors

The same XML inputs go to both modes of @attestwire/en16931 1.26.1, both modes of 1.27.0, and four libraries. We used @sweberdev/summand 2.0.1 defaults, @fin.cx/einvoice 11.3.2 BUSINESS with EN16931_BUSINESS_RULES and CODE_LIST_VALIDATION, @kontor-mcp/core 1.0.4 error findings excluding its plausibility layer, and @conformo/validate 0.2.3 defaults for both UBL and CII. The software differs in scope. Some libraries do not claim Peppol coverage.

## Scoring

The denominator includes all reference decisions for the selected profile and syntax. An exception earns no agreement. A pass on a rejected file is a missed rejection. A rejection on a reference pass is an extra rejection. This can reflect an intentionally stricter policy. We also count rule-stage rejections where at least one error ID matches the reference. Rule naming differs across implementations. Binary verdicts and matched identifiers answer different questions. The comparison does not rank speed.
