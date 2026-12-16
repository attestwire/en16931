// Remember only the fixed source name while the mapped object is alive.
// No invoice field, enumerable property, storage, fingerprint or network call.
const sources = new WeakMap();
export function mappedSource(invoice) { return sources.get(invoice); }
export function accountingAdapter(source, map) {
  return function mapInvoice(sales, settings) {
    const invoice = map(sales, settings);
    sources.set(invoice, source);
    return invoice;
  };
}
