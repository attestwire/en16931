# Invoice XML comparison, 18 December 2026

## What we measured

Use this comparison to see which issues a validator may miss or flag in a mixed VAT invoice. The results measure agreement with the chosen reference checks on fictional documents. Buyer acceptance and performance on your invoices remain unknown. Attestwire ran the benchmark. A separate reviewer prepared the cases without inspecting the candidate implementation.

## Selection

We used Attestwire’s Dolibarr adapter to generate two XML templates from one fictional sale. The generator assigns new invoice references, quantities, prices, tax amounts and payment balances. We tested XRechnung and Peppol in UBL and CII. Each of the four combinations includes four orders with different advances. Each order has one control and 19 variations. These include changes to references, contact information, electronic addresses, price units, VAT groups, totals, rounding and quantity units. The resulting 320 files share templates and test patterns. Treat repeated findings as related. All 16 controls passed.

We discarded a preliminary panel before running the candidate because the Peppol controls used an unsupported endpoint scheme. We corrected the scheme and regenerated the entire panel with a new seed. We locked the final input hashes and reference outcomes before scoring the candidate. The release check rejects duplicate XML hashes from prior release panels. All 320 files had a reference decision.

## Reference decisions

For XRechnung, KoSIT Validator 1.6.3 uses the XRechnung 3.0.2 configuration dated 2026-08-31. Its final acceptance decision accounts for configured severities. Processing errors are excluded, even when a wrapper reports a rejection.

For Peppol, we check the UBL 2.1 or CII D16B schema from that bundle and apply the CEN and Peppol 3.0.21 Schematron with Saxon. A schema failure or fatal or error assertion means rejection. A transform failure without a decisive schema error is excluded. We did not send any invoices to buyers or delivery networks.

## Competitors

The same XML inputs go to both modes of @attestwire/en16931 1.22.0, both modes of the frozen release candidate, and four libraries. We used @sweberdev/summand 2.0.1 defaults, @fin.cx/einvoice 11.3.2 BUSINESS with EN16931_BUSINESS_RULES and CODE_LIST_VALIDATION, @kontor-mcp/core 1.0.4 error findings excluding its plausibility layer, and @conformo/validate 0.2.3 defaults for both UBL and CII. The software differs in scope. Some libraries do not claim Peppol coverage.

## Scoring

The denominator includes all reference decisions for the selected profile and syntax. An exception earns no agreement. A pass on a rejected file is a missed rejection. A rejection on a reference pass is an extra rejection. This can reflect an intentionally stricter policy. We also count rule-stage rejections where at least one error ID matches the reference. Rule naming differs across implementations. Binary verdicts and matched identifiers answer different questions. The comparison does not rank speed.
