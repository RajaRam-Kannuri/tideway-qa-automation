import type { FundingMethod } from '../constants/product';

/**
 * The double-entry postings each money movement must produce, written from the product's ledger documentation.
 * One posting = "<ledger account> <DEBIT|CREDIT> <amount> <currency>". Tests compare the exact multiset, so a missing,
 * extra or wrong-sized posting fails with the difference listed.
 */
export interface Posting {
  account: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: bigint;
  currency: string;
}

export interface MovementAmounts {
  accountId: string;
  funding: FundingMethod;
  source: bigint;
  fee: bigint;
  debit: bigint;
  sourceCurrency: string;
  target: bigint;
  targetCurrency: string;
}

/** Where the customer's money comes from, and therefore where a refund must go back to. */
export function fundingLedgerAccount(accountId: string, funding: FundingMethod): string {
  return funding === 'CARD' ? 'card_acquirer' : funding === 'BANK_TRANSFER' ? 'bank_clearing' : `customer:${accountId}`;
}

const p = (account: string, direction: Posting['direction'], amount: bigint, currency: string): Posting => ({ account, direction, amount, currency });
const nonZero = (ps: Posting[]) => ps.filter(x => x.amount > 0n);

/** Payment taken and converted; the recipient amount is owed to the recipient through payout clearing. */
export function capturePostings(m: MovementAmounts): Posting[] {
  return nonZero([
    p(fundingLedgerAccount(m.accountId, m.funding), 'DEBIT', m.debit, m.sourceCurrency),
    p('fx_position', 'CREDIT', m.source, m.sourceCurrency),
    p('fee_revenue', 'CREDIT', m.fee, m.sourceCurrency),
    p('fx_position', 'DEBIT', m.target, m.targetCurrency),
    p('payout_clearing', 'CREDIT', m.target, m.targetCurrency),
  ]);
}

/** Partner confirmed: clearing is settled to the partner. */
export function deliveryPostings(m: MovementAmounts): Posting[] {
  return [p('payout_clearing', 'DEBIT', m.target, m.targetCurrency), p('partner_settlement', 'CREDIT', m.target, m.targetCurrency)];
}

/** Full refund to the original funding source: every capture posting reversed, the fee included exactly once. */
export function refundPostings(m: MovementAmounts): Posting[] {
  return nonZero([
    p('payout_clearing', 'DEBIT', m.target, m.targetCurrency),
    p('fx_position', 'CREDIT', m.target, m.targetCurrency),
    p('fx_position', 'DEBIT', m.source, m.sourceCurrency),
    p('fee_revenue', 'DEBIT', m.fee, m.sourceCurrency),
    p(fundingLedgerAccount(m.accountId, m.funding), 'CREDIT', m.debit, m.sourceCurrency),
  ]);
}

export function conversionPostings(m: Omit<MovementAmounts, 'funding'>): Posting[] {
  const c = `customer:${m.accountId}`;
  return nonZero([
    p(c, 'DEBIT', m.debit, m.sourceCurrency),
    p('fx_position', 'CREDIT', m.source, m.sourceCurrency),
    p('fee_revenue', 'CREDIT', m.fee, m.sourceCurrency),
    p('fx_position', 'DEBIT', m.target, m.targetCurrency),
    p(c, 'CREDIT', m.target, m.targetCurrency),
  ]);
}

export function reversalPostings(m: Omit<MovementAmounts, 'funding'>): Posting[] {
  const c = `customer:${m.accountId}`;
  return nonZero([
    p(c, 'CREDIT', m.debit, m.sourceCurrency),
    p('fx_position', 'DEBIT', m.source, m.sourceCurrency),
    p('fee_revenue', 'DEBIT', m.fee, m.sourceCurrency),
    p('fx_position', 'CREDIT', m.target, m.targetCurrency),
    p(c, 'DEBIT', m.target, m.targetCurrency),
  ]);
}
