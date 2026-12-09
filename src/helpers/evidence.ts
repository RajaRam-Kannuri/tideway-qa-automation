import type { TrackedEntity } from '../lib/reporting/evidence';
import type { Transfer } from '../utils/types';

/** A transfer as failure evidence: what funded it, what it debited and refunded, and its timeline on the account clock. */
export function transferEntity(t: Transfer): TrackedEntity {
  const refund = t.refundedAmount ? `, refunded ${t.refundedAmount} ${t.sourceCurrency} minor units to ${t.refundedTo}` : '';
  return {
    id: t.id,
    kind: 'Transfer',
    status: t.status,
    summary: `funded by ${t.fundingSource?.type ?? '?'}, debit ${t.sourceDebit} ${t.sourceCurrency} minor units, payout ${t.payoutId ?? 'none'}${refund}`,
    timeline: (t.timeline ?? []).map(e => ({ at: e.at, event: e.status, ...(e.detail ? { detail: e.detail } : {}) })),
  };
}
