// Local observations only. The caller authenticates the original message and
// associates it with a tenant and invoice before passing us the parsed object.
import { childrenNamed, parseXml } from '../dist/xml-parse.js';

const ubl = 'urn:oasis:names:specification:ubl:schema:xsd:';
const basic = ubl + 'CommonBasicComponents-2';
const aggregate = ubl + 'CommonAggregateComponents-2';

function one(node, ns, name) {
  if (!node) return;
  const matches = childrenNamed(node, ns, name);
  return matches.length === 1 ? matches[0] : undefined;
}

function field(node, name) {
  const value = one(node, basic, name);
  return value && !value.children.length ? value.text.trim() : undefined;
}

// This extracts a status from an already verified Invoice Response (T111).
// A Message Level Response, delivery receipt or conditional approval is different.
function invoiceReply(xml, expectedId) {
  if (typeof xml !== 'string' || typeof expectedId !== 'string') return;
  const root = parseXml(xml, { maxCharacters: 256000, maxDepth: 32, maxElements: 2000 });
  if (root.namespace !== ubl + 'ApplicationResponse-2' || root.local !== 'ApplicationResponse' ||
      field(root, 'CustomizationID') !== 'urn:fdc:peppol.eu:poacc:trns:invoice_response:3' ||
      field(root, 'ProfileID') !== 'urn:fdc:peppol.eu:poacc:bis:invoice_response:3' ||
      !field(root, 'ID')) return;
  const doc = one(root, aggregate, 'DocumentResponse');
  const ref = one(doc, aggregate, 'DocumentReference');
  if (field(ref, 'ID') !== expectedId || field(ref, 'DocumentTypeCode') !== '380') return;
  const code = field(one(doc, aggregate, 'Response'), 'ResponseCode');
  if (code === 'AP') return 'buyer_accepted';
  if (code === 'RE') return 'buyer_rejected';
}

function storeId(value) {
  return (typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value)) ||
    (Number.isSafeInteger(value) && value > 0);
}

function positiveAmount(value) {
  return typeof value === 'string' && /^[0-9]{1,15}(?:\.[0-9]{1,8})?$/.test(value) && /[1-9]/.test(value);
}

function paidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ?$/.test(value)) return false;
  const date = value.slice(0, 19);
  const time = Date.parse(date + 'Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === date;
}

function signalFor(source, event, expectedId, topic) {
  if (source === 'peppol') return invoiceReply(event, expectedId);
  if (!event || typeof event !== 'object' || Array.isArray(event)) return;
  if (source === 'stripe') {
    const invoice = event.data?.object;
    if (event.object !== 'event' || event.livemode !== true ||
        invoice?.object !== 'invoice' || invoice.livemode !== true ||
        invoice.id !== expectedId || typeof expectedId !== 'string' ||
        !/^in_[a-zA-Z0-9_]+$/.test(expectedId)) return;
    if (event.type === 'invoice.paid' && invoice.status === 'paid' &&
        Number.isSafeInteger(invoice.amount_paid) && invoice.amount_paid > 0 && invoice.amount_remaining === 0)
      return 'marked_paid';
    if (event.type === 'invoice.payment_failed' && invoice.status === 'open' &&
        Number.isSafeInteger(invoice.amount_remaining) && invoice.amount_remaining > 0)
      return 'payment_failed';
    return;
  }
  if (!storeId(event.id) || !storeId(expectedId) || String(event.id) !== String(expectedId)) return;
  if (source === 'shopify' && topic === 'orders/paid' && event.test === false &&
      event.financial_status === 'paid' && event.cancelled_at === null && positiveAmount(event.total_price))
    return 'marked_paid';
  if (source === 'woocommerce' && topic === 'order.updated' &&
      (event.status === 'processing' || event.status === 'completed') &&
      paidDate(event.date_paid_gmt) && positiveAmount(event.total) &&
      Array.isArray(event.refunds) && !event.refunds.length)
    return 'marked_paid';
}

const zero = () => ({marked_paid: 0, payment_failed: 0, buyer_accepted: 0, buyer_rejected: 0});

export function createOutcomeTracker() {
  const seen = new Set();
  let counts = zero();
  return {
    record(source, event, options) {
      try {
        if (options?.verified !== true || options.live !== true) return {status: 'ignored'};
        const id = options.expectedId;
        if (!(typeof id === 'string' && id.trim() && id.length <= 256) && !storeId(id))
          return {status: 'ignored'};
        const signal = signalFor(source, event, id, options.topic);
        if (!signal) return {status: 'ignored'};
        // Updates and duplicate deliveries for one invoice count just once
        // per signal. Never discard an older key to make a retry look new.
        const key = source + '/' + signal + '/' + id;
        if (seen.has(key)) return {status: 'duplicate'};
        if (seen.size >= 10000) return {status: 'full'};
        seen.add(key);
        counts[signal]++;
        return {status: 'recorded', source, signal};
      } catch {
        // No source strings, parse errors or customer data in the result.
        return {status: 'ignored'};
      }
    },
    stats() { return {...counts}; },
    clear() { seen.clear(); counts = zero(); },
  };
}
