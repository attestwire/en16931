# Invoice XML comparison, 18 December 2026

## What we measured

These are controlled changes to public invoices. They test how closely each library agrees with the selected reference decisions. A match cannot guarantee that a buyer will accept an invoice. These cases share templates, and the mix of errors differs from production traffic. This benchmark was run by Attestwire, with case preparation separated from implementation. It is not an external certification.

## Selection

We pinned 20 KoSIT XRechnung test suite XML files at revision 44c3905c69ca236aa3b94c04be1b7e9bd066ba03. Five files support each of the four profile and syntax combinations. For the Peppol variants we changed the customization identifier, removed invoice notes and set synthetic 0088 endpoint IDs with check digits. Each baseline received a new invoice number and had to pass the reference. Each additional case makes one intervention. Source templates may have appeared in earlier tests. No input digest matched any of the 5,015 previous XML inputs. The input and reference label hashes were recorded before testing the candidate.

The panel includes controls, changes from previous test families and new variations. A control is an intended valid variation. Its classification follows the reference result, even if the reference rejects it. The generator applies an edit only when the chosen file contains a matching field. Cases identical after editing are counted once. Related cases are not statistically independent.

## Reference decisions

For XRechnung, KoSIT Validator 1.6.3 uses the XRechnung 3.0.2 configuration dated 2026-08-31. Its final acceptance decision accounts for configured severities. Processing errors are excluded, even when a wrapper reports a rejection.

For Peppol, we check the UBL 2.1 or CII D16B schema from that bundle and apply the CEN and Peppol 3.0.21 Schematron with Saxon. A schema failure or fatal or error assertion means rejection. A transform failure without a decisive schema error is excluded. We did not send any invoices to buyers or delivery networks.

## Competitors

The same XML inputs go to both modes of @attestwire/en16931 1.21.0, both modes of the frozen release candidate, and four libraries. We used @sweberdev/summand 2.0.1 defaults, @fin.cx/einvoice 11.3.2 BUSINESS with EN16931_BUSINESS_RULES and CODE_LIST_VALIDATION, @kontor-mcp/core 1.0.4 error findings excluding its plausibility layer, and @conformo/validate 0.2.3 defaults in separate UBL and CII runs. Use the combined conformo-both score for comparisons. The software differs in scope. Some libraries do not claim Peppol coverage.

## Scoring

The denominator includes all reference decisions for the selected profile and syntax. An exception earns no agreement. A pass on a rejected file is a missed rejection. A rejection on a reference pass is an extra rejection. This can reflect an intentionally stricter policy. We also count rule-stage rejections where at least one error ID matches the reference. Rule naming differs across implementations. Binary verdicts and matched identifiers answer different questions. The timing values are single local runs under varying load and cannot establish a speed ranking.
