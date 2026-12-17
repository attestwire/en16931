// A local demonstration. All invoices and order details are fictional.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  compareShopifyOrder, reconcileShopifyOrders, validate, reconcileShopifyCsv,
  compareRecoveryReports, runInvoiceRegression,
} from '@attestwire/en16931';

const document = readFileSync(new URL('../../../fixtures/xrechnung-ubl-minimal.xml', import.meta.url), 'utf8');
const result = validate(document);
assert.equal(result.valid, true);

const order = {
  name: '#1001', poNumber: 'BEST-2026-0451', currencyCode: 'EUR', amount: '1891.80',
  tax: '291.99', taxesIncluded: false, shipping: '0', discount: '0', linesComplete: false,
};
const comparison = compareShopifyOrder(result.invoice, order);
const total = comparison.checks.find(row => row.field === 'total');
assert.equal(total.status, 'different');
console.log('Example 1. The file passed validation. Check the totals before sending.');
console.log('Invoice EUR', Number(total.invoice).toFixed(2), '· Order EUR', Number(total.order).toFixed(2));
console.log('Check the items separately. This example has no order lines.');

// A separate example uses a corrected total and one missing invoice.
const orders = [
  'Name,Currency,Total,Financial Status,Refunded Amount,Test,Cancelled at',
  '#1001,EUR,1891.79,paid,0,false,',
  '#1002,EUR,99.99,paid,0,false,',
].join('\n');
const documents = 'Order,Invoice Number,Type,Currency,Total\n#1001,2026-000142,Invoice,EUR,1891.79';
const before = reconcileShopifyCsv(orders, documents);
assert.equal(before.counts.missing_invoice, 1);
console.log('Example 2. Order #1002 has no invoice in the first export.');
const after = reconcileShopifyCsv(orders, documents + '\n#1002,2026-000143,Invoice,EUR,99.99');
assert.equal(compareRecoveryReports(before, after).resolved, 1);
console.log('After adding the missing invoice to the export, both orders match.');

// Keep the successful snapshot for comparison after changing your export code.
const first = runInvoiceRegression([{ id: 'sale', document }]);
assert.equal(first.passed, true);
const broken = document.replace('1891.79', '1800.20');
const next = runInvoiceRegression([{ id: 'sale', document: broken }], { baseline: first.snapshot });
assert.deepEqual(next.regressions, ['sale']);
console.log('Example 3. We changed the invoice total on purpose. The test caught the error.');

// Compare a GraphQL order with the same register, without exporting orders.
const buyerMoney = amount => ({ presentmentMoney: { amount, currencyCode: 'EUR' } });
const fetched = [{
  name: '#1001', test: false, cancelledAt: null, displayFinancialStatus: 'PARTIALLY_REFUNDED',
  totalPriceSet: buyerMoney('1891.79'), totalRefundedSet: buyerMoney('10.00'),
}];
const flagged = reconcileShopifyOrders(fetched, documents);
assert.equal(flagged.counts.missing_credit, 1);
const fixed = reconcileShopifyOrders(fetched, documents + '\n#1001,CN-1,Credit Note,EUR,10.00');
assert.equal(fixed.review, 0);
console.log('Example 4. Order #1001 has a EUR 10 refund but no credit note in this export. Adding the existing credit note clears the difference.');

const sale = 'Name,Total,Currency,Financial Status,Test,Refunded Amount\n#42,100,EUR,paid,false,0';
const ledger = 'Reference,InvoiceNumber,Currency,Total,Description\n#42,INV-42,EUR,100,Tea\n#42,INV-42,EUR,100,Coffee';
const xeroComparison = reconcileShopifyCsv(sale, ledger, {xero:{posting:'per-order',basis:'document'}});
assert.equal(xeroComparison.liveLinked, 1);
assert.equal(xeroComparison.matched, 1);
assert.equal(xeroComparison.documents, 1);
console.log('Example 5. Two Xero lines repeat the invoice total. We counted one invoice for EUR 100.');
