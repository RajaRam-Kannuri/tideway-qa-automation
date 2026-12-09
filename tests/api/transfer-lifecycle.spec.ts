import { test, expect } from '@tideway/fixtures';
import {
  ASYNC_SETTLE_TIMEOUT_MS,
  BANK_TRANSFER_WINDOW_MS,
  ERROR,
  FAILURE_REASONS,
  FUNDING_STRATEGIES,
  JUST_PAST_MS,
  MIN,
  Money,
  PAYOUT_MODE,
  PICKUP_REFERENCE_PATTERN,
  PRICING_POLICY,
  REFERENCE_MAX_LENGTH,
  REFUND_REASONS,
  SIMULATED_EVENTS,
  TERMINAL,
  THREE_DS,
  TIMELINE_EVENTS as EV,
  TRANSITIONS,
  capturePostings,
  deliveryPostings,
  expectAmounts,
  expectNoFinancialChange,
  expectPostings,
  money,
  movementOf,
  prepare,
  problemOf,
  rail,
  refundPostings,
  sendFunded,
  simulate,
  snapshot,
  startTransfer,
  statuses,
  waitForStatus,
  type FundingMethod,
  type SimulatedEvent,
  type TidewayCustomer,
  type Transfer,
  type TransferStatus,
} from '@tideway/testkit';

// Risk: a transfer reaches a state it should not, money moves at the wrong step, or the customer cannot tell where it is.

/** A send amount as SendSpec takes it ("3000.00"). Candidate for Money itself. */
/** The smallest USD transfer compliance holds for review, and one minor unit below it. */
const REVIEW_AT = Money.ofMinor(PRICING_POLICY.reviewThresholdMinor.USD, 'USD');
const REVIEW_JUST_BELOW = REVIEW_AT.minus(Money.ofMinor(1, 'USD'));

const expectChronological = (t: Transfer) => {
  const at = t.timeline.map(e => Date.parse(e.at));
  expect(at, `timeline of ${t.id} must be in time order (account clock)`).toEqual([...at].sort((a, b) => a - b));
};

test('the product publishes the same state machine this suite tests', { tag: ['@smoke'] }, async ({ tideway }) => {
  const cfg = (await tideway.platform.config()).expect(200);
  expect(cfg.transitions).toEqual(TRANSITIONS);
  expect([...cfg.terminalStatuses].sort()).toEqual([...TERMINAL].sort());
});

test('the published configuration labels the demo profile as synthetic and not a licensed bank', { tag: ['@smoke'] }, async ({ tideway }) => {
  const cfg = (await tideway.platform.config()).expect(200);
  expect([cfg.jurisdiction?.demo, cfg.synthetic]).toEqual([true, true]);
  expect(cfg.jurisdiction?.notice).toContain('not a licensed bank');
});

test.describe('each funding method, start to delivery', () => {
  /** What the customer sees on the timeline, per funding method. A new funding method adds one row here. */
  const TIMELINE: Record<FundingMethod, string[]> = {
    BALANCE: [EV.paymentTaken, EV.converted, EV.sentToPartner, EV.delivered],
    CARD: [EV.paymentTaken, EV.converted, EV.sentToPartner, EV.delivered],
    BANK_TRANSFER: [EV.awaitingFunds, EV.fundsReceived, EV.paymentTaken, EV.converted, EV.sentToPartner, EV.delivered],
  };
  for (const { method } of FUNDING_STRATEGIES) {
    test(
      `${method}: paid once at the quoted total, delivered, and the books settle to the partner`,
      { tag: ['@lifecycle', '@money', '@planted:fee-twice', ...(method === 'BALANCE' ? ['@smoke'] : [])] },
      async ({ customer, partner, evidence }) => {
        const opening = await customer.balances.available('USD');
        const { transfer: t, expected } = await sendFunded(customer, { funding: method });
        expect(t.status).toBe('SENT_TO_PARTNER');
        expect((await partner.completed(t.payoutId!)).expect(200)).toEqual({ received: true });
        const done = await customer.transfers.get(t.id);
        expect([done.status, done.statusInfo, statuses(done)]).toEqual(['DELIVERED', { terminal: true, cancellable: false, overdue: false }, TIMELINE[method]]);
        expectChronological(done);
        expectAmounts(evidence, `transfer ${t.id}`, [
          ['total paid', expected.debit, done.sourceDebit],
          ['recipient gets', expected.target, done.targetAmount],
          ['customer balance', method === 'BALANCE' ? opening.minus(expected.debit) : opening, (await customer.balances.available('USD')).minor],
        ]);
        const m = movementOf(customer.accountId, done);
        expectPostings(evidence, await customer.ledger.entries(t.id), [...capturePostings(m), ...deliveryPostings(m)], `transfer ${t.id}`);
      },
    );
  }

  test('a real asynchronous payout: the simulated partner answers on its own and the transfer is delivered', { tag: ['@lifecycle'] }, async ({ tideway }) => {
    const c = await tideway.newCustomer({ settings: { payoutMode: PAYOUT_MODE.auto } });
    const { transfer } = await startTransfer(c);
    expect(transfer.status).toBe('SENT_TO_PARTNER');
    const done = await waitForStatus(c, transfer.id, 'DELIVERED', ASYNC_SETTLE_TIMEOUT_MS); // partner delay is 2.5 s by default
    expect(statuses(done).at(-1)).toBe(EV.delivered);
  });

  test('cash pickup gives the sender a pickup reference to share', { tag: ['@lifecycle'] }, async ({ customer }) => {
    const { transfer } = await startTransfer(customer, { rail: 'PH/CASH_PICKUP' });
    expect([transfer.pickupReference, statuses(transfer)]).toEqual([
      expect.stringMatching(PICKUP_REFERENCE_PATTERN),
      [EV.paymentTaken, EV.converted, EV.sentToPartner, EV.readyForPickup],
    ]);
  });
});

test.describe('bank transfer funding', () => {
  test('returned by the bank: cancelled, nothing booked', { tag: ['@lifecycle'] }, async ({ customer }) => {
    const { transfer } = await startTransfer(customer, { funding: 'BANK_TRANSFER' });
    const t = await simulate(customer, transfer.id, 'funds_returned');
    expect([t.status, t.failureReason, statuses(t)]).toEqual([
      'CANCELLED',
      FAILURE_REASONS.fundingReturned,
      [EV.awaitingFunds, EV.fundingFailed, EV.cancelled],
    ]);
    expect(await customer.ledger.entries(t.id)).toEqual([]);
  });

  test('never arrives: expires after 24 hours on the account clock; money arriving later is refused', { tag: ['@lifecycle'] }, async ({ customer }) => {
    const { transfer } = await startTransfer(customer, { funding: 'BANK_TRANSFER' });
    await customer.sandbox.advanceClock(BANK_TRANSFER_WINDOW_MS - MIN);
    expect((await customer.transfers.get(transfer.id)).status).toBe('AWAITING_FUNDS');
    await customer.sandbox.advanceClock(2 * MIN);
    const t = await customer.transfers.get(transfer.id);
    expect([t.status, t.timeline.at(-1)?.detail]).toEqual(['EXPIRED', { charged: false }]);
    const late = await customer.sandbox.simulate(t.id, 'funds_received');
    expect([late.status, problemOf(late).error]).toEqual([409, ERROR.invalidState]);
    expect(await customer.ledger.entries(t.id)).toEqual([]);
  });

  test('funds are applied once: a second arrival for the same transfer is refused', { tag: ['@lifecycle'] }, async ({ customer }) => {
    const { transfer } = await startTransfer(customer, { funding: 'BANK_TRANSFER' });
    await simulate(customer, transfer.id, 'funds_received');
    const before = await snapshot(customer, [transfer.id]);
    expect((await customer.sandbox.simulate(transfer.id, 'funds_received')).status).toBe(409);
    await expectNoFinancialChange(customer, before, 'a second bank arrival', [transfer.id]);
  });
});

test.describe('compliance review', () => {
  test('the review threshold is exact: 2,999.99 USD goes straight out, 3,000.00 USD is held', { tag: ['@lifecycle'] }, async ({ tideway }) => {
    const c = await tideway.newCustomer({ balances: [money('10000.00', 'USD')] });
    expect((await startTransfer(c, { amount: REVIEW_JUST_BELOW.toDecimalString() })).transfer.status).toBe('SENT_TO_PARTNER');
    expect((await startTransfer(c, { amount: REVIEW_AT.toDecimalString() })).transfer.status).toBe('UNDER_REVIEW');
  });

  test('cleared: sent to the partner; the payment was taken once, before review', { tag: ['@lifecycle'] }, async ({ customer, evidence }) => {
    const { transfer } = await startTransfer(customer, { amount: REVIEW_AT.toDecimalString() });
    expect(statuses(transfer)).toEqual([EV.paymentTaken, EV.converted, EV.underReview]);
    const t = await simulate(customer, transfer.id, 'review_approved');
    expect([t.status, statuses(t).slice(-2)]).toEqual(['SENT_TO_PARTNER', [EV.reviewCleared, EV.sentToPartner]]);
    expectPostings(evidence, await customer.ledger.entries(t.id), capturePostings(movementOf(customer.accountId, t)), 'held then cleared');
  });

  for (const funding of ['BALANCE', 'CARD'] as const) {
    test(
      `rejected (${funding}): refunded in full, fee included, to where the money came from`,
      { tag: ['@lifecycle', '@money'] },
      async ({ customer, evidence }) => {
        const opening = await customer.balances.available('USD');
        const { transfer, expected } = await startTransfer(customer, { amount: REVIEW_AT.toDecimalString(), funding });
        const t = await simulate(customer, transfer.id, 'review_rejected');
        expect([t.status, t.refundReason, t.refundedTo]).toEqual(['REFUNDED', REFUND_REASONS.reviewRejected, funding]);
        expectAmounts(evidence, `rejected ${t.id}`, [
          ['refunded', expected.debit, t.refundedAmount],
          ['balance', opening, (await customer.balances.available('USD')).minor],
        ]);
        const m = movementOf(customer.accountId, t);
        expectPostings(evidence, await customer.ledger.entries(t.id), [...capturePostings(m), ...refundPostings(m)], `rejected ${t.id}`);
      },
    );
  }
});

test.describe('sender cancellation', () => {
  test('before payment (bank transfer not yet sent, card challenge open): cancelled, nothing charged', { tag: ['@lifecycle'] }, async ({ customer }) => {
    const bank = (await startTransfer(customer, { funding: 'BANK_TRANSFER' })).transfer;
    const card = (await startTransfer(customer, { funding: 'CARD', card: 'three_d_secure' })).transfer;
    for (const t of [bank, card]) {
      const c = await customer.transfers.cancel(t.id);
      expect([c.status, c.timeline.at(-1)?.detail]).toEqual(['CANCELLED', { by: 'SENDER', charged: false }]);
      expect(await customer.ledger.entries(t.id)).toEqual([]);
    }
    expect((await customer.transfers.authenticateRaw(card.id, THREE_DS.code)).status, 'a cancelled challenge cannot be completed').toBe(409);
  });

  for (const where of ['PROCESSING', 'UNDER_REVIEW'] as const) {
    test(
      `after payment, while ${where}: refunded in full, fee included; asking twice changes nothing`,
      { tag: ['@lifecycle', '@money'] },
      async ({ tideway, evidence }) => {
        const c = await tideway.newCustomer({ settings: where === 'PROCESSING' ? { dispatchMode: 'hold' } : { reviewMode: 'always' } });
        const opening = await c.balances.available('USD');
        const { transfer, expected } = await startTransfer(c);
        expect(transfer.status).toBe(where);
        const t = await c.transfers.cancel(transfer.id);
        expect([t.status, t.refundReason, statuses(t).slice(-2)]).toEqual([
          'REFUNDED',
          REFUND_REASONS.cancelledBySender,
          [EV.cancellationRequested, EV.refunded],
        ]);
        expectAmounts(evidence, `cancelled ${t.id}`, [
          ['refunded', expected.debit, t.refundedAmount],
          ['balance', opening, (await c.balances.available('USD')).minor],
        ]);
        const before = await snapshot(c, [t.id]);
        expect((await c.transfers.cancel(t.id)).status).toBe('REFUNDED');
        await expectNoFinancialChange(c, before, 'cancelling twice', [t.id]);
      },
    );
  }

  test('after hand-off to the partner: refused, nothing changes', { tag: ['@lifecycle'] }, async ({ customer, partner }) => {
    const { transfer } = await startTransfer(customer);
    const expectRefused = async (step: string) => {
      const before = await snapshot(customer, [transfer.id]);
      const r = await customer.transfers.cancelRaw(transfer.id);
      expect([r.status, problemOf(r).error], `cancel ${step}`).toEqual([409, ERROR.notCancellable]);
      await expectNoFinancialChange(customer, before, `cancelling ${step}`, [transfer.id]);
    };
    await expectRefused('with the partner');
    (await partner.completed(transfer.payoutId!)).expect(200);
    await expectRefused('delivered');
  });
});

test.describe('a transfer later than promised', () => {
  for (const key of ['PH/WALLET', 'GB/BANK', 'DE/BANK']) {
    test(
      `${key}: becomes overdue after its availability window, can be traced once, and moves no money`,
      { tag: ['@lifecycle'] },
      async ({ customer, partner }) => {
        const r = rail(key);
        const { transfer } = await startTransfer(customer, { rail: key });
        const early = await customer.transfers.investigateRaw(transfer.id);
        expect([early.status, problemOf(early).error]).toEqual([409, ERROR.notEligible]);
        await customer.sandbox.advanceClock(r.availabilityMs + JUST_PAST_MS);
        const late = await customer.transfers.get(transfer.id);
        expect([late.status, late.statusInfo.overdue]).toEqual(['SENT_TO_PARTNER', true]);
        const before = await snapshot(customer, []);
        const opened = (await customer.transfers.investigateRaw(transfer.id)).expect(201);
        expect(opened.investigation).toEqual({ caseId: expect.stringMatching(/^case_/), status: 'OPEN', openedAt: expect.any(String) });
        const again = (await customer.transfers.investigateRaw(transfer.id)).expect(200);
        expect([again.investigation?.caseId, again.payoutId], 'one case, and no second payout').toEqual([opened.investigation!.caseId, transfer.payoutId]);
        await expectNoFinancialChange(customer, before, 'opening a trace');
        (await partner.completed(transfer.payoutId!)).expect(200, 'the late result still arrives');
        expect((await customer.transfers.get(transfer.id)).status).toBe('DELIVERED');
      },
    );
  }
});

test.describe('what the client may not decide', () => {
  test(
    'a reference that is too long, not text, or carries markup or SQL is refused, and nothing moves',
    { tag: ['@lifecycle', '@security'] },
    async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      const before = await snapshot(customer);
      for (const reference of ['x'.repeat(REFERENCE_MAX_LENGTH + 1), 'DROP TABLE; --', '<b>hi</b>', 42]) {
        const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, extra: { reference } });
        expect(problemOf(r).error, String(reference)).toBe(ERROR.invalidReference);
      }
      await expectNoFinancialChange(customer, before, 'sending with an invalid reference');
      expect(await customer.transfers.list()).toEqual([]);
    },
  );

  test(
    'the client cannot set the amount, fee, status or account of a transfer, and nothing moves',
    { tag: ['@lifecycle', '@security'] },
    async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      const before = await snapshot(customer);
      for (const extra of [{ targetAmount: '99999999' }, { fee: '0' }, { status: 'DELIVERED' }, { accountId: customer.accountId }]) {
        const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, extra });
        expect(r.status, JSON.stringify(extra)).toBe(422);
      }
      await expectNoFinancialChange(customer, before, 'sending with client-chosen amounts or state');
      expect(await customer.transfers.list()).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------- every event in every state

/** Puts a fresh transfer into the given state using only product actions and test controls. */
async function transferIn(c: TidewayCustomer, state: TransferStatus, partnerDelivers: (payoutId: string) => Promise<unknown>): Promise<Transfer> {
  const bank = () => startTransfer(c, { funding: 'BANK_TRANSFER' }).then(s => s.transfer);
  switch (state) {
    case 'AWAITING_FUNDS':
      return bank();
    case 'AWAITING_AUTHENTICATION':
      return (await startTransfer(c, { funding: 'CARD', card: 'three_d_secure' })).transfer;
    case 'PROCESSING': {
      (await c.sandbox.settings({ dispatchMode: 'hold' })).expect(200, 'setup: hold dispatch');
      const t = (await startTransfer(c)).transfer;
      (await c.sandbox.settings({ dispatchMode: 'instant' })).expect(200, 'setup: resume dispatch');
      return t;
    }
    case 'UNDER_REVIEW':
      return (await startTransfer(c, { amount: REVIEW_AT.toDecimalString() })).transfer;
    case 'SENT_TO_PARTNER':
      return (await startTransfer(c)).transfer;
    case 'DELIVERED': {
      const t = (await startTransfer(c)).transfer;
      await partnerDelivers(t.payoutId!);
      return c.transfers.get(t.id);
    }
    case 'REFUNDED': {
      const t = await transferIn(c, 'PROCESSING', partnerDelivers);
      return c.transfers.cancel(t.id);
    }
    case 'CANCELLED': {
      const t = await bank();
      return c.transfers.cancel(t.id);
    }
    case 'EXPIRED': {
      const t = await bank();
      await c.sandbox.advanceClock(BANK_TRANSFER_WINDOW_MS + JUST_PAST_MS);
      return c.transfers.get(t.id);
    }
    default:
      throw new Error(`cannot hold a transfer in ${state}: it moves on at once`);
  }
}

/** Where each allowed event leaves the transfer (an event may pass through several states, e.g. FAILED -> REFUNDED). */
const LANDS_IN: Record<SimulatedEvent, TransferStatus> = {
  funds_received: 'SENT_TO_PARTNER',
  funds_returned: 'CANCELLED',
  review_approved: 'SENT_TO_PARTNER',
  review_rejected: 'REFUNDED',
  dispatch: 'SENT_TO_PARTNER',
  payout_completed: 'DELIVERED',
  payout_failed: 'REFUNDED',
};
/** States a transfer only passes through: FAILED moves on to REFUNDED at once, so no test can hold a transfer there. */
const TRANSIENT: TransferStatus[] = ['FAILED'];
/** Every published state a transfer can be held in, in the order TRANSITIONS lists them. */
const OBSERVABLE = (Object.keys(TRANSITIONS) as TransferStatus[]).filter(s => !TRANSIENT.includes(s));

test.describe('state machine: every simulated event in every state', () => {
  for (const state of OBSERVABLE) {
    test(
      `from ${state}: allowed events follow the published transitions, all others are refused with nothing changed`,
      { tag: ['@lifecycle', '@state-machine'] },
      async ({ tideway, partner }) => {
        const c = await tideway.newCustomer({ balances: [money('100000.00', 'USD')] });
        const deliver = async (id: string) => (await partner.completed(id)).expect(200);
        const events = Object.keys(SIMULATED_EVENTS) as SimulatedEvent[];
        for (const event of events.filter(e => SIMULATED_EVENTS[e] === state)) {
          const t = await transferIn(c, state, deliver);
          expect(t.status, `setup for ${state}`).toBe(state);
          const r = await c.sandbox.simulate(t.id, event);
          expect([r.status, r.body.status], `${event} from ${state}`).toEqual([200, LANDS_IN[event]]);
          expect(TRANSITIONS[state].length, `${state} must have an exit for ${event}`).toBeGreaterThan(0);
          expectChronological(r.body);
        }
        for (const event of events.filter(e => SIMULATED_EVENTS[e] !== state)) {
          const t = await transferIn(c, state, deliver);
          expect(t.status, `setup for ${state}`).toBe(state);
          const before = await snapshot(c, [t.id]);
          const r = await c.sandbox.simulate(t.id, event);
          expect([r.status, problemOf(r).error], `${event} from ${state} must be refused`).toEqual([409, ERROR.invalidState]);
          await expectNoFinancialChange(c, before, `${event} from ${state}`, [t.id]);
        }
      },
    );
  }

  test(
    'no command or partner event, fired together, can move a finished transfer',
    { tag: ['@lifecycle', '@state-machine', '@money'] },
    async ({ customer, partner }) => {
      const delivered = (await startTransfer(customer, { amount: '20.00' })).transfer;
      (await partner.completed(delivered.payoutId!)).expect(200, 'setup: partner delivers');
      const refunded = (await startTransfer(customer, { amount: '20.00' })).transfer;
      (await partner.failed(refunded.payoutId!)).expect(200, 'setup: partner fails');
      const cancelled = await customer.transfers.cancel((await startTransfer(customer, { funding: 'BANK_TRANSFER', amount: '20.00' })).transfer.id);
      const challenged = (await startTransfer(customer, { funding: 'CARD', card: 'three_d_secure', amount: '20.00' })).transfer;
      await customer.sandbox.advanceClock(THREE_DS.windowMs + JUST_PAST_MS);
      const finished: [string, TransferStatus][] = [
        [delivered.id, 'DELIVERED'],
        [refunded.id, 'REFUNDED'],
        [cancelled.id, 'CANCELLED'],
        [challenged.id, 'EXPIRED'],
      ];
      const ids = finished.map(([id]) => id);
      expect(await Promise.all(ids.map(async id => (await customer.transfers.get(id)).status)), 'setup: one transfer in each terminal state').toEqual(
        finished.map(([, s]) => s),
      );
      const before = await snapshot(customer, ids);

      const payoutIds = [delivered.payoutId!, refunded.payoutId!];
      await Promise.all([
        ...ids.flatMap(id => [
          ...(Object.keys(SIMULATED_EVENTS) as SimulatedEvent[]).map(e => customer.sandbox.simulate(id, e)),
          customer.transfers.authenticateRaw(id, THREE_DS.code),
          customer.transfers.investigateRaw(id),
          customer.transfers.cancelRaw(id),
        ]),
        ...payoutIds.flatMap(p => [partner.completed(p), partner.completed(p), partner.failed(p), partner.failed(p)]),
      ]);

      await expectNoFinancialChange(customer, before, 'every command and partner event against a finished transfer', ids);
    },
  );
});
