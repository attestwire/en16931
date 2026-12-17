import {
  reconcileShopifyCsv,
  RecoveryCsvError,
  type RecoveryOptions,
  type RecoveryReport,
} from './recovery-csv.js';

interface RecoveryMoneyBag {
  presentmentMoney: { amount: string; currencyCode: string };
}

/** Shopify Admin GraphQL Order fields for checking an invoice register.
 * Fetch every page for one store and period. Use the buyer's currency for both money bags.
 * Refunds are cumulative as of the query, including later refunds on those orders. */
export interface ShopifyRecoveryOrder {
  name: string;
  test: boolean;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  totalPriceSet: RecoveryMoneyBag;
  totalRefundedSet: RecoveryMoneyBag;
}

/** Convert Shopify GraphQL orders into input for reconcileShopifyCsv. No network or storage.
 * Requires distinct references, matching currencies and amounts with at most two decimals.
 * An unsafe spreadsheet formula prefix fails the entire conversion to preserve exact joins. */
export function shopifyOrdersCsv(
  orders: readonly ShopifyRecoveryOrder[],
  locale: 'en' | 'de' = 'en',
): string {
  const stop = (en: string, de: string): never => {
    throw new RecoveryCsvError('shopify_order', locale === 'de' ? de : en);
  };
  if (!Array.isArray(orders) || !orders.length || orders.length > 25000)
    stop(
      'Choose a period with 1 to 25,000 Shopify orders.',
      'Wählen Sie einen Zeitraum mit 1 bis 25.000 Shopify-Bestellungen.',
    );
  const seen = new Set<string>();
  const lines = [
    'Name,Total,Currency,Financial Status,Refunded Amount,Test,Cancelled at',
  ];
  const money = (v: unknown) =>
    typeof v === 'string' && /^\d{1,12}(?:\.\d{1,2})?$/.test(v);
  for (const [index, row] of orders.entries()) {
    const n = index + 1;
    const total = row?.totalPriceSet?.presentmentMoney;
    const refund = row?.totalRefundedSet?.presentmentMoney;
    const name = row?.name;
    if (
      typeof name !== 'string' ||
      !name ||
      name !== name.trim() ||
      name.length > 128 ||
      /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(name) ||
      /^[\s\p{Cf}]*[=+@-]/u.test(name.normalize('NFKC')) ||
      seen.has(name)
    )
      stop(
        `Check order ${n}. Each order needs a unique reference that is safe to open in a spreadsheet.`,
        `Prüfen Sie Bestellung ${n}. Jede Bestellnummer muss eindeutig und für Tabellen geeignet sein.`,
      );
    seen.add(name);
    if (
      !money(total?.amount) ||
      !money(refund?.amount) ||
      typeof total?.currencyCode !== 'string' ||
      !/^[A-Z]{3}$/.test(total.currencyCode) ||
      refund?.currencyCode !== total.currencyCode
    )
      stop(
        `Check order ${n}. Use the same buyer currency and up to two decimal places for the total and refund.`,
        `Prüfen Sie Bestellung ${n}. Verwenden Sie für Betrag und Erstattung dieselbe Käuferwährung und höchstens zwei Nachkommastellen.`,
      );
    if (
      typeof row.test !== 'boolean' ||
      !(
        row.cancelledAt === null ||
        (typeof row.cancelledAt === 'string' &&
          Number.isFinite(Date.parse(row.cancelledAt)))
      ) ||
      !(
        row.displayFinancialStatus === null ||
        (typeof row.displayFinancialStatus === 'string' &&
          /^[A-Z_]{1,64}$/.test(row.displayFinancialStatus))
      )
    )
      stop(
        `Check the payment, cancellation and test status of order ${n}.`,
        `Prüfen Sie Zahlungs-, Storno- und Teststatus von Bestellung ${n}.`,
      );
    const status = (row.displayFinancialStatus ?? 'UNKNOWN').replace(/_/g, ' ');
    lines.push(
      [
        `"${name.replace(/"/g, '""')}"`,
        total.amount,
        total.currencyCode,
        status,
        refund.amount,
        String(row.test),
        row.cancelledAt === null ? '' : new Date(row.cancelledAt).toISOString(),
      ].join(','),
    );
  }
  return lines.join('\r\n');
}

/** Compare a complete page set with one row per issued document or an explicit Xero export.
 * Supply the exact same order numbers and gross amounts in the buyer's currency.
 * A finding describes these inputs only. Verify source records before reissuing. */
export function reconcileShopifyOrders(
  orders: readonly ShopifyRecoveryOrder[],
  ledgerCsv: string,
  options: Pick<RecoveryOptions, 'documents' | 'locale' | 'xero'> = {},
): RecoveryReport {
  return reconcileShopifyCsv(
    shopifyOrdersCsv(orders, options.locale),
    ledgerCsv,
    { documents: options.documents, locale: options.locale, xero: options.xero },
  );
}
