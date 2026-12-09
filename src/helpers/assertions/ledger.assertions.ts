import { expect } from '@playwright/test';
import type { Evidence } from '../../lib/reporting/evidence';
import type { LedgerEntry, Transfer } from '../../utils/types';
import type { TidewayCustomer } from '../api/tideway.api';
import type { MovementAmounts, Posting } from '../../utils/expected/postings';

/** The amounts a transfer moved, read from the product, in the shape the expected postings (oracle/postings.ts) take. */
export function movementOf(accountId: string, t: Transfer): MovementAmounts {
  return {
    accountId,
    funding: t.fundingSource.type,
    source: BigInt(t.sourceAmount),
    fee: BigInt(t.fee.amount),
    debit: BigInt(t.sourceDebit),
    sourceCurrency: t.sourceCurrency,
    target: BigInt(t.targetAmount),
    targetCurrency: t.targetCurrency,
  };
}

const key = (p: { account: string; direction: string; amount: bigint | string; currency: string }) => `${p.account} ${p.direction} ${p.amount} ${p.currency}`;

/** The ledger entries for one reference must be exactly these postings: same count, accounts, directions and amounts. */
export function expectPostings(ev: Evidence, entries: LedgerEntry[], expected: Posting[], context: string): void {
  const actual = entries.map(key).sort();
  const want = expected.map(key).sort();
  ev.note(`${context}: ${entries.length} posting(s) found, ${expected.length} expected`);
  const missing = want.filter(w => {
    const i = actual.indexOf(w);
    if (i < 0) return true;
    actual.splice(i, 1);
    return false;
  });
  expect({ missing, unexpected: actual }, `${context}: ledger postings differ from the expected postings (oracle/postings.ts)`).toEqual({
    missing: [],
    unexpected: [],
  });
}

/** Debits equal credits in every currency, and per-account nets for these entries. */
export function reconcile(entries: LedgerEntry[]) {
  const perCurrency = new Map<string, bigint>();
  const net = new Map<string, bigint>();
  for (const e of entries) {
    const v = BigInt(e.amount) * (e.direction === 'CREDIT' ? 1n : -1n);
    perCurrency.set(e.currency, (perCurrency.get(e.currency) ?? 0n) + v);
    net.set(`${e.account}|${e.currency}`, (net.get(`${e.account}|${e.currency}`) ?? 0n) + v);
  }
  return {
    unbalanced: [...perCurrency].filter(([, v]) => v !== 0n).map(([c, v]) => `${c} off by ${v}`),
    net: (account: string, currency: string) => net.get(`${account}|${currency}`) ?? 0n,
    nonZeroAccounts: [...net].filter(([, v]) => v !== 0n).map(([k, v]) => `${k} ${v}`),
  };
}

export function expectBalancedPerCurrency(entries: LedgerEntry[], context: string): void {
  expect(reconcile(entries).unbalanced, `${context}: debits must equal credits in every currency`).toEqual([]);
}

// ---------------------------------------------------------------- "nothing changed"

export interface FinancialSnapshot {
  balances: Record<string, string>;
  ledger: string[];
  transfers: Record<string, string>;
}

/** Everything money-related the customer owns: balances, every ledger entry, and the state of the given transfers. */
export async function snapshot(c: TidewayCustomer, transferIds: string[] = []): Promise<FinancialSnapshot> {
  const balances = Object.fromEntries(Object.entries(await c.balances.all()).map(([k, v]) => [k, v.toString()]));
  const ledger = (await c.ledger.entries()).map(e => `${e.reference} ${key(e)}`);
  const transfers: Record<string, string> = {};
  for (const id of transferIds) {
    const t = await c.transfers.get(id);
    transfers[id] = `${t.status} after ${t.timeline.length} events, refunded ${t.refundedAmount ?? 'nothing'}`;
  }
  return { balances, ledger, transfers };
}

/** A refused action must leave balances, ledger and transfer state exactly as they were. */
export async function expectNoFinancialChange(c: TidewayCustomer, before: FinancialSnapshot, action: string, transferIds: string[] = []): Promise<void> {
  expect(await snapshot(c, transferIds), `${action} was refused, so balances, ledger and transfer state must be unchanged`).toEqual(before);
}
