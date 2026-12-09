import { test, expect } from '@tideway/fixtures';
import {
  API_PATHS,
  CARD_FEE_EXAMPLE_BPS,
  DEFECTS,
  ERROR,
  FAILURE_REASONS,
  FUNDING_STRATEGIES,
  HEADERS,
  Money,
  PRICING_POLICY,
  REFUND_REASONS,
  THREE_DS,
  TIMELINE_EVENTS,
  capturePostings,
  deliveryPostings,
  expectAmounts,
  expectBalancedPerCurrency,
  expectNoFinancialChange,
  expectPostings,
  expectedDefaultQuote,
  fundingLedgerAccount,
  knownDefect,
  money,
  movementOf,
  perTestKey,
  prepare,
  problemOf,
  reconcile,
  refundPostings,
  sendFunded,
  simulate,
  snapshot,
  startTransfer,
  type FundingMethod,
  type TidewayCustomer,
  type Transfer,
} from '@tideway/testkit';

// Risk: money created, lost or moved twice. These tests compare customer outcomes, not just whether the books balance:
// a refund that keeps the fee still balances (the fee simply stays in revenue), so "reconciled" alone proves little.

/** A send amount as SendSpec takes it ("3500.00"). Candidate for Money itself. */
/** Comfortably above the USD review threshold: 3,500.00 USD is held for review. */
const ABOVE_REVIEW = Money.ofMinor(PRICING_POLICY.reviewThresholdMinor.USD, 'USD').plus(money('500.00', 'USD'));

test.describe('refund after a failed payout', () => {
  /** Which planted defects each funding method's refund catches. A new funding method adds one row here. */
  const TAGS: Record<FundingMethod, string[]> = {
    BALANCE: ['@smoke', '@planted:refund-no-fee'],
    CARD: ['@planted:refund-no-fee', '@planted:card-refund-balance', '@planted:refund-label'],
    BANK_TRANSFER: ['@planted:refund-no-fee', '@planted:refund-label'],
  };
  for (const { method } of FUNDING_STRATEGIES) {
    test(
      `${method}: the customer gets back everything they paid, fee included exactly once, to where it came from`,
      { tag: ['@money', '@refund', ...TAGS[method]] },
      async ({ customer, partner, evidence }) => {
        const quoted = expectedDefaultQuote();
        evidence.describe(
          `Sender pays ${quoted.source.format()} + ${quoted.totalFee.format()} fee by ${method} to a Philippine bank account; the payout partner reports the account closed. ` +
            'Tideway policy: the full amount paid, fees included, goes back to the original payment method.',
        );
        const opening = await customer.balances.available('USD');
        const { transfer: t, expected } = await sendFunded(customer, { funding: method });
        expect(t.status).toBe('SENT_TO_PARTNER');
        (await partner.failed(t.payoutId!, FAILURE_REASONS.recipientAccountClosed)).expect(200, 'partner reports the payout failed');

        const after = await customer.transfers.get(t.id);
        const refundEntry = after.timeline.find(e => e.status === TIMELINE_EVENTS.refunded);
        evidence.note(
          `product reconciliation report says balanced=${(await customer.ledger.reconciliation()).balanced}: a balanced ledger is necessary, not sufficient`,
        );
        // 1. What the customer got back. This is the assertion the release decision rests on.
        expectAmounts(evidence, `refund of ${t.id}`, [
          ['paid by customer', expected.debit, after.sourceDebit],
          ['refunded to customer', expected.debit, after.refundedAmount],
          ['refund shown on the timeline', expected.debit, refundEntry?.detail?.amount],
          ['customer balance after (back to opening; untouched for card and bank)', opening, (await customer.balances.available('USD')).minor],
        ]);
        // 2. Where it went, and that every view says the same.
        expect([after.status, after.refundReason, after.failureReason]).toEqual([
          'REFUNDED',
          REFUND_REASONS.payoutFailed,
          FAILURE_REASONS.recipientAccountClosed,
        ]);
        expect(after.refundedTo, 'the refund must go back to the original funding source').toBe(method);
        expect(refundEntry?.detail?.to, 'the timeline must name the destination the refund actually went to').toBe(after.refundedTo);
        // 3. The books: every capture posting unwound, fee revenue credited once and debited once.
        const entries = await customer.ledger.entries(t.id);
        const m = movementOf(customer.accountId, after);
        expectPostings(evidence, entries, [...capturePostings(m), ...refundPostings(m)], `failed payout ${t.id}`);
        const feeLines = entries
          .filter(e => e.account === 'fee_revenue')
          .map(e => `${e.direction} ${e.amount}`)
          .sort();
        expect(feeLines, 'the fee is booked once and returned once').toEqual([`CREDIT ${expected.totalFee.minor}`, `DEBIT ${expected.totalFee.minor}`]);
        expect(reconcile(entries).nonZeroAccounts, 'after a full refund every ledger account nets to zero').toEqual([]);
      },
    );
  }

  test('a card funding fee is refunded too', { tag: ['@money', '@refund'] }, async ({ tideway, partner, evidence }) => {
    const c = await tideway.newCustomer({ settings: { fundingFeeBps: { CARD: CARD_FEE_EXAMPLE_BPS } } });
    const { transfer, expected } = await startTransfer(c, { funding: 'CARD', fundingBps: CARD_FEE_EXAMPLE_BPS });
    expectAmounts(evidence, 'card payment', [['charged', expected.debit, transfer.sourceDebit]]);
    (await partner.failed(transfer.payoutId!)).expect(200);
    const after = await c.transfers.get(transfer.id);
    expectAmounts(evidence, 'refund', [['refunded to card', expected.debit, after.refundedAmount]]);
    expect(reconcile(await c.ledger.entries(transfer.id)).nonZeroAccounts).toEqual([]);
  });
});

test.describe('idempotent money movement', () => {
  test('an identical retry returns the same transfer and charges once', { tag: ['@money', '@smoke', '@planted:dupe'] }, async ({ customer, evidence }) => {
    const { quote, recipient, expected } = await prepare(customer);
    const opening = await customer.balances.available('USD');
    const first = await customer.transfers.send({ quote, recipientId: recipient.id, key: perTestKey('send-1') });
    const retry = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, key: perTestKey('send-1') });
    expect([retry.status, retry.body.id], 'the retry must return the original transfer, not create another').toEqual([202, first.id]);
    expect((await customer.transfers.list()).map(t => t.id)).toEqual([first.id]);
    expectAmounts(evidence, 'charged once', [['balance', opening.minus(expected.debit), (await customer.balances.available('USD')).minor]]);
    expect(await customer.ledger.entries(first.id)).toHaveLength(capturePostings(movementOf(customer.accountId, first)).length);
  });

  test('ten copies of one request arriving together create one transfer', { tag: ['@money', '@planted:dupe'] }, async ({ customer }) => {
    const COPIES = 10; // as the title says: enough to overlap on the server
    const { quote, recipient } = await prepare(customer);
    const replies = await Promise.all(
      Array.from({ length: COPIES }, () => customer.transfers.sendRaw({ quote, recipientId: recipient.id, key: perTestKey('burst') })),
    );
    expect(new Set(replies.map(r => `${r.status} ${r.body.id}`)).size, 'all copies get the same answer').toBe(1);
    expect(await customer.transfers.list()).toHaveLength(1);
    expect(await customer.ledger.entries(replies[0].body.id)).toHaveLength(capturePostings(movementOf(customer.accountId, replies[0].body)).length);
  });

  test('a different request under the same key is refused and changes nothing', { tag: ['@money'] }, async ({ customer }) => {
    const { quote, recipient } = await prepare(customer);
    await customer.transfers.send({ quote, recipientId: recipient.id, key: perTestKey('once') });
    const before = await snapshot(customer);
    const other = (await prepare(customer, { amount: '50.00' })).quote;
    const changedAmount = await customer.transfers.sendRaw({ quote: other, recipientId: recipient.id, key: perTestKey('once') });
    const changedRef = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, key: perTestKey('once'), reference: 'Rent' });
    expect([changedAmount.status, problemOf(changedAmount).error, changedRef.status, problemOf(changedRef).error]).toEqual([
      409,
      ERROR.idempotencyKeyReused,
      409,
      ERROR.idempotencyKeyReused,
    ]);
    await expectNoFinancialChange(customer, before, 'reusing a key for another request');
    expect((await customer.quotes.get(other.id)).status, 'the refused request did not consume its quote').toBe('QUOTED');
  });

  test('two different requests racing under one key: exactly one is accepted, the other is refused', { tag: ['@money'] }, async ({ customer, evidence }) => {
    // The sequential case above cannot catch a check-then-insert race: both requests see the key as unused and both act.
    const contenders = [await prepare(customer), await prepare(customer, { amount: '50.00' })];
    const opening = await customer.balances.available('USD');
    const replies = await Promise.all(
      contenders.map(p => customer.transfers.sendRaw({ quote: p.quote, recipientId: p.recipient.id, key: perTestKey('race') })),
    );
    const accepted = replies.filter(r => r.status === 202);
    const refused = replies.filter(r => r.status !== 202);
    expect([accepted.length, refused.map(r => [r.status, problemOf(r).error])]).toEqual([1, [[409, ERROR.idempotencyKeyReused]]]);
    const winner = accepted[0].body;
    const won = contenders.find(p => p.quote.id === winner.quoteId);
    expect(won, 'the accepted transfer is one of the two requests').toBeDefined();
    expect(
      (await customer.transfers.list()).map(t => t.id),
      'only the accepted request created a transfer',
    ).toEqual([winner.id]);
    expectAmounts(evidence, 'charged once, for the accepted request only', [
      ['balance', opening.minus(won!.expected.debit), (await customer.balances.available('USD')).minor],
    ]);
    expect(await customer.ledger.entries(winner.id)).toHaveLength(capturePostings(movementOf(customer.accountId, winner)).length);
  });

  test('a key is required on every money movement', async ({ customer }) => {
    const { quote, recipient } = await prepare(customer);
    const r = await customer.transfers.createRaw({ quoteId: quote.id, recipientId: recipient.id, sourceAmount: quote.sourceAmount });
    expect([r.status, problemOf(r).error]).toEqual([400, ERROR.idempotencyKeyRequired]);
  });

  test('keys are scoped to the account: two customers may use the same key', async ({ tideway, customer }) => {
    const other = await tideway.newCustomer();
    for (const c of [customer, other]) {
      const { quote, recipient } = await prepare(c);
      expect((await c.transfers.sendRaw({ quote, recipientId: recipient.id, key: perTestKey('shared-key') })).status).toBe(202);
    }
  });

  test(
    'TW-104: a retry with the same fields in a different JSON order is recognised as the same request',
    { tag: ['@known-defect', DEFECTS.tag('TW-104')] },
    async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      const first = await customer.raw(
        'POST',
        API_PATHS.transfers,
        { quoteId: quote.id, recipientId: recipient.id, sourceAmount: quote.sourceAmount },
        { [HEADERS.idempotencyKey]: perTestKey('reordered') },
      );
      expect(first.status).toBe(202);
      const retry = await customer.raw(
        'POST',
        API_PATHS.transfers,
        { sourceAmount: quote.sourceAmount, recipientId: recipient.id, quoteId: quote.id },
        { [HEADERS.idempotencyKey]: perTestKey('reordered') },
      );
      await knownDefect('TW-104', /idempotency_key_reused/, async () => {
        expect([retry.status, retry.body.id ?? problemOf(retry).error]).toEqual([202, first.body.id]);
      });
    },
  );
});

test.describe('concurrency against limited funds', () => {
  test(
    'eight transfers fired together against funds for three: exactly three succeed and the balance never goes below zero',
    { tag: ['@money', '@planted:race'] },
    async ({ tideway, evidence }) => {
      const BURST = 8; // transfers fired together, as the title says
      const AFFORDABLE = 3; // how many the opening balance pays for
      const each = expectedDefaultQuote();
      const fundsForThree = Money.ofMinor(each.debit.minor * BigInt(AFFORDABLE), 'USD');
      const c = await tideway.newCustomer({ balances: [fundsForThree] });
      evidence.note(`opening balance ${fundsForThree.format()}: room for exactly three transfers of ${each.debit.format()}`);
      const prepared = [];
      for (let i = 0; i < BURST; i++) prepared.push(await prepare(c));
      const replies = await Promise.all(prepared.map(p => c.transfers.sendRaw({ quote: p.quote, recipientId: p.recipient.id })));
      const outcomes = replies.map(r => (r.status === 202 ? 'sent' : `${r.status} ${problemOf(r).error}`));
      expect(
        outcomes.filter(o => o === 'sent'),
        `outcomes: ${outcomes.join(', ')}`,
      ).toHaveLength(AFFORDABLE);
      expect(outcomes.filter(o => o !== 'sent').every(o => o === `422 ${ERROR.insufficientFunds}`)).toBe(true);
      expectAmounts(evidence, 'after the burst', [['balance', Money.zero('USD'), (await c.balances.available('USD')).minor]]);
      const entries = await c.ledger.entries();
      expect(entries.filter(e => e.account === fundingLedgerAccount(c.accountId, 'BALANCE') && e.direction === 'DEBIT')).toHaveLength(AFFORDABLE);
      expectBalancedPerCurrency(entries, 'burst');
    },
  );
});

test.describe('payout events: repeated, late and concurrent', () => {
  async function sentToPartner(c: TidewayCustomer) {
    return (await startTransfer(c)).transfer;
  }

  test('the same event delivered twice is applied once', { tag: ['@webhook'] }, async ({ customer, partner }) => {
    const t = await sentToPartner(customer);
    const evt = partner.newEventId();
    expect((await partner.completed(t.payoutId!, evt)).expect(200)).toEqual({ received: true });
    const before = await snapshot(customer, [t.id]);
    expect((await partner.completed(t.payoutId!, evt)).expect(200)).toEqual({ received: true, duplicate: true });
    await expectNoFinancialChange(customer, before, 'a redelivered event', [t.id]);
    const m = movementOf(customer.accountId, t);
    expect(await customer.ledger.entries(t.id)).toHaveLength([...capturePostings(m), ...deliveryPostings(m)].length);
  });

  test(
    'a failure reported after delivery is ignored: no refund of money the recipient already has',
    { tag: ['@webhook', '@money', '@planted:late-event'] },
    async ({ customer, partner }) => {
      const t = await sentToPartner(customer);
      (await partner.completed(t.payoutId!)).expect(200);
      const before = await snapshot(customer, [t.id]);
      const late = (await partner.failed(t.payoutId!)).expect(200);
      expect(late, 'a failure reported after delivery must be ignored').toEqual({
        received: true,
        ignored: ERROR.transferNotAwaitingPayout,
        status: 'DELIVERED',
      });
      await expectNoFinancialChange(customer, before, 'a late failure after delivery', [t.id]);
    },
  );

  test('a completion reported after a failed payout was refunded is ignored', { tag: ['@webhook', '@money'] }, async ({ customer, partner }) => {
    const t = await sentToPartner(customer);
    (await partner.failed(t.payoutId!)).expect(200);
    const before = await snapshot(customer, [t.id]);
    expect((await partner.completed(t.payoutId!)).expect(200).ignored).toBe(ERROR.transferNotAwaitingPayout);
    await expectNoFinancialChange(customer, before, 'a late completion after refund', [t.id]);
  });

  test(
    'ten copies of a failure event arriving together refund exactly once',
    { tag: ['@webhook', '@money', '@planted:webhook-race'] },
    async ({ customer, partner, evidence }) => {
      const COPIES = 10; // as the title says: enough to overlap on the server
      const opening = await customer.balances.available('USD');
      const t = await sentToPartner(customer);
      const burst = partner.newEventId();
      const replies = await Promise.all(Array.from({ length: COPIES }, () => partner.failed(t.payoutId!, FAILURE_REASONS.recipientAccountClosed, burst)));
      expect(replies.every(r => r.status === 200)).toBe(true);
      expectAmounts(evidence, 'after ten copies', [['balance', opening, (await customer.balances.available('USD')).minor]]);
      const credits = (await customer.ledger.entries(t.id)).filter(
        e => e.account === fundingLedgerAccount(customer.accountId, 'BALANCE') && e.direction === 'CREDIT',
      );
      expect(credits, 'one refund credit to the customer').toHaveLength(1);
    },
  );
});

test.describe('reconciliation across a mixed day of business', () => {
  test(
    'every transfer reconciles per currency, the customer balance equals the ledger, and the product report agrees',
    { tag: ['@money', '@ledger'] },
    async ({ tideway, partner, evidence }) => {
      const c = await tideway.newCustomer({ balances: [money('20000.00', 'USD')] });
      const opening = await c.balances.available('USD');
      const delivered = async (t: Transfer) => {
        (await partner.completed(t.payoutId!)).expect(200, 'setup: partner delivers');
        return t;
      };
      const failed = async (t: Transfer) => {
        (await partner.failed(t.payoutId!)).expect(200, 'setup: partner fails');
        return t;
      };
      const scenarios: [string, () => Promise<Transfer>][] = [
        ['balance, delivered', async () => delivered((await startTransfer(c)).transfer)],
        ['balance, failed', async () => failed((await startTransfer(c, { rail: 'IN/WALLET', amount: '250.00' })).transfer)],
        ['card, delivered', async () => delivered((await startTransfer(c, { funding: 'CARD', rail: 'GB/BANK' })).transfer)],
        ['card, failed', async () => failed((await startTransfer(c, { funding: 'CARD', rail: 'FR/BANK', amount: '75.25' })).transfer)],
        ['bank, delivered', async () => delivered((await sendFunded(c, { funding: 'BANK_TRANSFER', rail: 'DE/BANK' })).transfer)],
        [
          'bank, returned',
          async () => {
            const t = (await startTransfer(c, { funding: 'BANK_TRANSFER' })).transfer;
            await simulate(c, t.id, 'funds_returned');
            return t;
          },
        ],
        [
          'review, rejected',
          async () => {
            const t = (await startTransfer(c, { amount: ABOVE_REVIEW.toDecimalString(), rail: 'PH/WALLET' })).transfer;
            await simulate(c, t.id, 'review_rejected');
            return t;
          },
        ],
        [
          'cancelled after payment',
          async () => {
            (await c.sandbox.settings({ dispatchMode: 'hold' })).expect(200, 'setup: hold dispatch');
            const t = (await startTransfer(c, { rail: 'IN/BANK' })).transfer;
            (await c.sandbox.settings({ dispatchMode: 'instant' })).expect(200, 'setup: resume dispatch');
            await c.transfers.cancel(t.id);
            return t;
          },
        ],
        ['still with the partner', async () => (await startTransfer(c, { rail: 'ES/BANK', amount: '10.01' })).transfer],
      ];
      const done: Transfer[] = [];
      for (const [, run] of scenarios) done.push(await run());

      const all = await c.ledger.entries();
      const report = await c.ledger.reconciliation();
      let expectedBalance = opening.minor;
      for (const t0 of done) {
        const t = await c.transfers.get(t0.id);
        const entries = all.filter(e => e.reference === t.id);
        const m = movementOf(c.accountId, t);
        expectBalancedPerCurrency(entries, `transfer ${t.id} (${t.status})`);
        const want =
          t.status === 'DELIVERED'
            ? [...capturePostings(m), ...deliveryPostings(m)]
            : t.status === 'REFUNDED'
              ? [...capturePostings(m), ...refundPostings(m)]
              : t.status === 'SENT_TO_PARTNER'
                ? capturePostings(m)
                : [];
        expectPostings(evidence, entries, want, `transfer ${t.id} (${t.status}, ${t.fundingSource.type})`);
        if (t.fundingSource.type === 'BALANCE' && ['DELIVERED', 'SENT_TO_PARTNER'].includes(t.status)) expectedBalance -= m.debit;
      }
      expectAmounts(evidence, 'end of day', [
        ['customer balance', Money.ofMinor(expectedBalance, 'USD'), (await c.balances.available('USD')).minor],
        ['balance per ledger', Money.ofMinor(expectedBalance, 'USD'), opening.minor + reconcile(all).net(fundingLedgerAccount(c.accountId, 'BALANCE'), 'USD')],
      ]);
      const mine = reconcile(all);
      expect(report.balanced).toBe(true);
      expect(
        report.accounts
          .filter(a => a.net !== '0')
          .map(a => `${a.account}|${a.currency} ${a.net}`)
          .sort(),
        'the product report must match an independent recount',
      ).toEqual(mine.nonZeroAccounts.sort());
    },
  );
});

test('refused actions on a finished transfer leave the money where it is', { tag: ['@money'] }, async ({ customer, partner }) => {
  const t = (await startTransfer(customer)).transfer;
  (await partner.completed(t.payoutId!)).expect(200);
  const before = await snapshot(customer, [t.id]);
  const attempts = await Promise.all([
    customer.transfers.cancelRaw(t.id),
    customer.transfers.authenticateRaw(t.id, THREE_DS.code),
    customer.sandbox.simulate(t.id, 'payout_failed'),
    customer.sandbox.simulate(t.id, 'dispatch'),
  ]);
  expect(attempts.map(r => r.status)).toEqual([409, 409, 409, 409]);
  await expectNoFinancialChange(customer, before, 'commands against a delivered transfer', [t.id]);
});
