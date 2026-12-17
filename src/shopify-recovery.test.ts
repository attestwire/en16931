import { expect, test } from 'vitest';
import {
  shopifyOrdersCsv,
  reconcileShopifyOrders,
  type ShopifyRecoveryOrder,
} from './shopify-recovery.js';
const money = (amount: string, currencyCode = 'EUR') => ({
  presentmentMoney: { amount, currencyCode },
});
const one: ShopifyRecoveryOrder = {
  name: '#001',
  test: false,
  cancelledAt: null,
  displayFinancialStatus: 'PAID',
  totalPriceSet: money('20.00'),
  totalRefundedSet: money('0'),
};
const ledger =
  'Order,Invoice Number,Total,Currency,Type\n#001,I-1,20.00,EUR,Invoice';
test('compares original buyer amounts and cumulative refunds without changing the input', () => {
  const order = Object.freeze({
    ...one,
    displayFinancialStatus: 'PARTIALLY_REFUNDED',
    totalRefundedSet: money('5'),
  });
  const before = reconcileShopifyOrders(
    [order, { ...one, name: '#002' }],
    ledger,
  );
  expect(before.counts).toEqual({ missing_invoice: 1, missing_credit: 1 });
  expect(
    reconcileShopifyOrders([order], ledger + '\n#001,C-1,5.00,EUR,Credit Note')
      .matched,
  ).toBe(1);
});
test('uses exact references and safely quotes a custom prefix', () => {
  const name = 'Shop, "EU" #001';
  const order = { ...one, name };
  expect(
    reconcileShopifyOrders(
      [order],
      ledger.replace('#001', '"Shop, ""EU"" #001"'),
    ).matched,
  ).toBe(1);
  expect(
    reconcileShopifyOrders([one], ledger.replace('#001', '#1')).linked,
  ).toBe(0);
  expect(
    reconcileShopifyOrders([one], ledger.replace('Order,', 'Tag,'), {
      documents: { order: 'Tag' },
    }).linked,
  ).toBe(1);
});
test('excludes test and cancelled orders and flags unknown status', () => {
  expect(
    reconcileShopifyOrders(
      [
        one,
        { ...one, name: '#002', test: true },
        { ...one, name: '#003', cancelledAt: '2026-02-01T12:00:00Z' },
      ],
      ledger,
    ).excluded,
  ).toBe(2);
  expect(
    reconcileShopifyOrders([{ ...one, displayFinancialStatus: null }], ledger)
      .counts.status_unchecked,
  ).toBe(1);
});
test('rejects unsafe references and incomplete money data without silently rounding', () => {
  for (const name of [
    '=cmd',
    '＋SUM()',
    ' \t#001',
    '#001\n#002',
    '@x',
    '\u200b-001',
    '',
  ])
    expect(() => shopifyOrdersCsv([{ ...one, name }])).toThrow();
  for (const bad of [
    money('10.123'),
    money('-10'),
    money('Inf'),
    money('1', 'USD'),
  ])
    expect(() => shopifyOrdersCsv([{ ...one, totalPriceSet: bad }])).toThrow();
  expect(() => shopifyOrdersCsv([])).toThrow();
  expect(() => shopifyOrdersCsv([one, one], 'de')).toThrow(/Bestellung 2/);
  expect(() =>
    shopifyOrdersCsv([{ ...one, cancelledAt: 'invalid' }]),
  ).toThrow();
});
