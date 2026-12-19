# Did the buyer accept your corrected invoice?

Use a Peppol Invoice Response to see whether the buyer accepted or rejected an invoice. Track payment updates separately so a paid order never counts as buyer approval.

This free adapter works inside your existing event handler. It makes no network requests, installs no webhooks and needs no Attestwire key. Without a buyer response, acceptance stays unknown.

## Connect your handler

Have your server authenticate the original message, verify the sender and live account, and match it to the intended buyer and invoice revision. Keep those checks in your application. The adapter reads fields from the verified event. It cannot verify signatures or determine which revision a reused invoice number represents.

Create a tracker once per account and trading relationship. Call it after those checks pass. Never take the verification flags or expected ID from an incoming request.

```js
import { createOutcomeTracker } from '@attestwire/en16931/outcomes'

const tracker = createOutcomeTracker()

// Call only for an authenticated production response for this revision.
function onVerifiedReply(xml, invoiceFromYourRecords) {
  return tracker.record('peppol', xml, {
    verified: true,
    live: true,
    expectedId: invoiceFromYourRecords.number
  })
}
```

Check `result.status` on the returned object. Only `recorded` adds an observation. Read `result.signal` to see which one. A duplicate delivery returns `duplicate`. An unsupported, ambiguous or unmatched event returns `ignored`. Check the original event if you expected an answer.

| Source | Pass as the second argument | Expected ID and topic | Signals |
| --- | --- | --- | --- |
| `peppol` | Verified [Invoice Response T111](https://docs.peppol.eu/poacc/upgrade-3/codelist/UNCL4343-T111/) XML string, commercial invoice type 380 | Original invoice number | AP gives `buyer_accepted`. RE gives `buyer_rejected`. Delivery and conditional replies do not count. |
| `stripe` | Complete [Stripe event](https://docs.stripe.com/api/events/types) object | Stripe invoice ID | `invoice.paid` with a positive amount paid gives `marked_paid`, including possible out-of-band payments. `invoice.payment_failed` on an open balance gives `payment_failed`. |
| `shopify` | [Verified order](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries) object | Order ID and `topic: 'orders/paid'` | A positive, paid, uncanceled live order gives `marked_paid`. |
| `woocommerce` | [Order](https://woocommerce.github.io/woocommerce-rest-api-docs/#orders) object | Order ID and `topic: 'order.updated'` | A positive processing or completed order with a paid date and no refunds gives `marked_paid`. |

## Read the counts

`tracker.stats()` counts each signal once per source and record ID. An invoice can have both a failed attempt and a later payment. The same sale can appear in two systems. These historical counts cannot confirm settlement, count unique customers or establish that a correction caused payment.

The tracker keeps source, record ID and signal in memory until you call `tracker.clear()` or the process exits. It stops at 10,000 distinct observations and returns `full` for new ones. Clearing also forgets duplicates. Use your application's existing delivery log for retries across restarts or servers. For a shared invoice number, check the revision before attributing the response to a correction.
