import { expect } from '@playwright/test';
import { Evidence } from '../../lib/reporting/evidence';
import { Money } from '../../utils/money/money';
import type { FeeType, Quote } from '../../utils/types';
import type { ExpectedQuote } from '../../utils/expected/pricing';

/**
 * Amount assertions shared by every money test. Each records expected and actual in the evidence before asserting,
 * so a failure report always shows the numbers in currency, never just "false".
 */
export type AmountRow = [label: string, expected: Money, actualMinor: string | bigint | undefined];

/** Compare named amounts; fail once, with every mismatch listed. */
export function expectAmounts(ev: Evidence, context: string, rows: AmountRow[]): void {
  const mismatches: string[] = [];
  for (const [label, want, got] of rows) {
    const actual = got === undefined ? '(missing)' : Money.ofMinor(got, want.currency).format();
    ev.amount(`${context}: ${label}`, want.format(), actual);
    if (actual !== want.format()) mismatches.push(`${label}: expected ${want.format()}, actual ${actual}`);
  }
  expect(mismatches, `${context}\n  ${mismatches.join('\n  ')}`).toEqual([]);
}

/** A quote must show exactly what the independent oracle says, field by field. */
export function expectQuoteMatches(ev: Evidence, q: Quote, want: ExpectedQuote, context = `quote ${want.source.format()} -> ${want.target.currency}`): void {
  const fee = (type: FeeType) => q.feeBreakdown?.find(f => f.type === type)?.amount;
  expectAmounts(ev, context, [
    ['you send', want.source, q.sourceAmount],
    ['recipient gets', want.target, q.targetCredit],
    ['transfer fee', want.transferFee, fee('TRANSFER_FEE')],
    ['funding fee', want.fundingFee, fee('FUNDING_FEE')],
    ['total fee', want.totalFee, q.fee.amount],
    ['total you pay', want.debit, q.sourceDebit],
  ]);
}
