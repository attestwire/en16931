export type OutcomeSource = 'peppol' | 'stripe' | 'shopify' | 'woocommerce';
export type OutcomeSignal = 'buyer_accepted' | 'buyer_rejected' | 'marked_paid' | 'payment_failed';
export type Observation =
  | {status: 'duplicate' | 'ignored' | 'full'}
  | {status: 'recorded'; source: 'peppol'; signal: 'buyer_accepted' | 'buyer_rejected'}
  | {status: 'recorded'; source: 'stripe'; signal: 'marked_paid' | 'payment_failed'}
  | {status: 'recorded'; source: 'woocommerce' | 'shopify'; signal: 'marked_paid'};

export interface OutcomeContext {
  /** Set only after checking sender, signature, account and invoice revision in your application. */
  verified: true;
  /** Set only for a genuine production event. */
  live: true;
  /** From the record already linked in your application. */
  expectedId: string | number;
  topic?: 'orders/paid' | 'order.updated';
}

export interface OutcomeTracker {
  record(source: OutcomeSource, event: unknown, options: OutcomeContext): Observation;
  stats(): Record<OutcomeSignal, number>;
  clear(): void;
}

/** One in-memory tracker per account and trading relationship. See adapters/OUTCOMES.md. */
export declare function createOutcomeTracker(): OutcomeTracker;
