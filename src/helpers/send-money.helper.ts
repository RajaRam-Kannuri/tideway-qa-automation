import { expect } from '@playwright/test';
import { money } from '../utils/money/money';
import { step } from '../lib/step';
import type { Quote, Recipient, Transfer } from '../utils/types';
import type { TidewayCustomer } from './api/tideway.api';
import { DEFAULT_RAIL_KEY, rail } from '../utils/constants/corridors';
import type { IssuerOutcome } from '../utils/constants/cards';
import type { SimulatedEvent } from '../utils/constants/lifecycle';
import type { FundingMethod, TransferStatus } from '../utils/constants/product';
import { expectedQuote, type ExpectedQuote } from '../utils/expected/pricing';
import { fundingStrategy } from './funding';
import { ensureRecipient } from './setup.helper';
import { DEFAULT_SEND } from '../data/defaults';
import { ASYNC_SETTLE_TIMEOUT_MS, POLL_INTERVALS_MS } from '../utils/constants/timing';

/**
 * The send-money journey as business actions. Each is one reported step, so a failure names the step, not a line
 * of plumbing; tests read as intent: `const { transfer } = await startTransfer(customer, { funding: 'CARD' })`.
 */
export interface SendSpec {
  /** Corridor/rail key from the reference data. Default: DEFAULT_RAIL_KEY. */
  rail?: string;
  /** Send amount, in `sourceCurrency`. Default: DEFAULT_SEND.amount. */
  amount?: string;
  /** Currency the customer sends from. Default: DEFAULT_SEND.currency. */
  sourceCurrency?: string;
  /** Default BALANCE. */
  funding?: FundingMethod;
  /** For CARD: the sandbox issuer behaviour. Default "approved". */
  card?: IssuerOutcome;
  /** The account's funding fee for this method, so the oracle prices the same as the product. */
  fundingBps?: number;
  reference?: string;
}

export interface Prepared {
  recipient: Recipient;
  quote: Quote;
  funding: FundingMethod;
  paymentMethodId?: string;
  expected: ExpectedQuote;
}
export interface Started extends Prepared {
  transfer: Transfer;
}

/** Recipient, payment method and quote: everything up to "Review and pay". */
export function prepare(c: TidewayCustomer, spec: SendSpec = {}): Promise<Prepared> {
  const r = rail(spec.rail ?? DEFAULT_RAIL_KEY);
  const funding = spec.funding ?? 'BALANCE';
  const source = money(spec.amount ?? DEFAULT_SEND.amount, spec.sourceCurrency ?? DEFAULT_SEND.currency);
  return step(`Prepare ${source.format()} to ${r.key} by ${funding}`, async () => {
    const recipient = await ensureRecipient(c, r.key);
    const { paymentMethodId } = await fundingStrategy(funding).prepare(c, { card: spec.card });
    const quote = await c.quotes.create(source, r.currency, funding);
    return { recipient, quote, funding, paymentMethodId, expected: expectedQuote(source, r.currency, { fundingBps: spec.fundingBps }) };
  });
}

/** Quote, recipient, payment method, then send. Returns the transfer as the API first reports it. */
export async function startTransfer(c: TidewayCustomer, spec: SendSpec = {}): Promise<Started> {
  const p = await prepare(c, spec);
  const transfer = await step('Confirm and pay', () =>
    c.transfers.send({ quote: p.quote, recipientId: p.recipient.id, funding: p.funding, paymentMethodId: p.paymentMethodId, reference: spec.reference }),
  );
  return { ...p, transfer };
}

/** Start a transfer and complete its funding (authenticate the card, receive the bank transfer). */
export async function sendFunded(c: TidewayCustomer, spec: SendSpec = {}): Promise<Started> {
  const s = await startTransfer(c, spec);
  const transfer = await step(`Complete ${s.funding} funding`, () => fundingStrategy(s.funding).complete(c, s.transfer, s.expected));
  return { ...s, transfer };
}

/** The customer's bank transfer arrives; a no-op for other methods, so table-driven tests call it for every row. */
export function fundIfBankTransfer(c: TidewayCustomer, t: Transfer, expected: ExpectedQuote): Promise<Transfer> {
  return t.fundingSource.type === 'BANK_TRANSFER' ? fundingStrategy('BANK_TRANSFER').complete(c, t, expected) : Promise.resolve(t);
}

/** Plays a third party (bank, reviewer, hand-off, partner) and returns the transfer after it. */
export async function simulate(c: TidewayCustomer, id: string, event: SimulatedEvent, reason?: string): Promise<Transfer> {
  return (await c.sandbox.simulate(id, event, reason)).expect(200, `simulate ${event}`);
}

/**
 * Bounded polling for a REAL asynchronous transition (e.g. the sandbox partner answering after its delay).
 * Never used for something the test itself controls: those are driven synchronously.
 */
export async function waitForStatus(c: TidewayCustomer, id: string, status: TransferStatus, timeoutMs = ASYNC_SETTLE_TIMEOUT_MS): Promise<Transfer> {
  let last: Transfer | undefined;
  await expect
    .poll(
      async () => {
        last = await c.transfers.get(id);
        return last.status;
      },
      { message: `transfer ${id} should reach ${status} within ${timeoutMs} ms`, timeout: timeoutMs, intervals: POLL_INTERVALS_MS },
    )
    .toBe(status);
  return last!;
}

export const statuses = (t: Transfer): string[] => t.timeline.map(e => e.status);
