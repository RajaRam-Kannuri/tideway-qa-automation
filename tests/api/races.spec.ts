import { test, expect } from '@tideway/fixtures';
import {
  ERROR,
  FAILURE_REASONS,
  JUST_PAST_MS,
  Money,
  PRICING_POLICY,
  REFUND_REASONS,
  THREE_DS,
  TIMELINE_EVENTS as EV,
  capturePostings,
  conversionPostings,
  deliveryPostings,
  expectAmounts,
  expectNoFinancialChange,
  expectBalancedPerCurrency,
  expectPostings,
  expectedDefaultQuote,
  expectedQuote,
  fundingLedgerAccount,
  money,
  movementOf,
  prepare,
  problemOf,
  reconcile,
  refundPostings,
  snapshot,
  startTransfer,
  statuses,
  type ApiResponse,
} from '@tideway/testkit';

// Risk: two things a real client or partner does at nearly the same moment both act on the same money or the same
// transfer. Idempotency-key bursts, duplicate webhooks and same-funds bursts of one kind are in financial-integrity,
// conversions and cards; this file covers races between DIFFERENT operations. Each test fires the operations
// together with Promise.all, accepts only the outcomes the product rules allow, and then checks the end state exactly.

/** "<status> <error code>" for a refusal, "<status> ok" for a success: one line per reply, so a failure shows them all. */
const outcome = (r: ApiResponse<unknown>): string => `${r.status} ${r.ok ? 'ok' : problemOf(r).error}`;
/** How many timeline entries of one kind a transfer has. */
const count = (events: string[], event: string): number => events.filter(e => e === event).length;

test.describe('one quote, two spenders', () => {
  test(
    'one quote sent as two transfers with different keys at once: exactly one is accepted, the other refused as already used, charged once',
    { tag: ['@money', '@race'] },
    async ({ customer, evidence }) => {
      // A double-tapped "Pay" that generated a fresh idempotency key per tap: idempotency cannot help, the quote must.
      const { quote, recipient, expected } = await prepare(customer);
      const opening = await customer.balances.available('USD');
      const replies = await Promise.all([
        customer.transfers.sendRaw({ quote, recipientId: recipient.id }),
        customer.transfers.sendRaw({ quote, recipientId: recipient.id }),
      ]);
      expect(replies.map(outcome).sort(), 'one transfer per quote').toEqual(['202 ok', `409 ${ERROR.quoteAlreadyUsed}`]);
      const winner = replies.find(r => r.status === 202)!.body;
      expect((await customer.transfers.list()).map(t => t.id)).toEqual([winner.id]);
      expect((await customer.quotes.get(quote.id)).status).toBe('USED');
      expectAmounts(evidence, 'charged once', [
        ['charged', expected.debit, winner.sourceDebit],
        ['balance', opening.minus(expected.debit), (await customer.balances.available('USD')).minor],
      ]);
      expectPostings(evidence, await customer.ledger.entries(winner.id), capturePostings(movementOf(customer.accountId, winner)), `transfer ${winner.id}`);
      expectBalancedPerCurrency(await customer.ledger.entries(), 'whole account');
    },
  );

  test(
    'one quote spent by a transfer and a conversion at once: exactly one succeeds, the other is refused, money moves once',
    { tag: ['@money', '@race'] },
    async ({ customer, evidence }) => {
      const { quote, recipient, expected } = await prepare(customer);
      const opening = await customer.balances.all();
      const [transfer, conversion] = await Promise.all([
        customer.transfers.sendRaw({ quote, recipientId: recipient.id }),
        customer.conversions.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount }),
      ]);
      const outcomes = [outcome(transfer), outcome(conversion)];
      expect(
        [
          ['202 ok', `409 ${ERROR.quoteAlreadyUsed}`],
          [`409 ${ERROR.quoteAlreadyUsed}`, '201 ok'],
        ],
        `transfer, conversion: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      const winnerId = transfer.ok ? transfer.body.id : (conversion.body as { id: string }).id;
      const target = expected.target.currency;
      const entries = await customer.ledger.entries();
      expect([...new Set(entries.map(e => e.reference))], 'only the operation that won the quote booked anything').toEqual([winnerId]);
      const bal = await customer.balances.all();
      expectAmounts(evidence, `quote ${quote.id} spent once`, [
        ['USD balance', Money.ofMinor(opening.USD, 'USD').minus(expected.debit), bal.USD],
        [`${target} balance (credited only if the conversion won)`, transfer.ok ? Money.zero(target) : expected.target, bal[target] ?? 0n],
      ]);
      expectBalancedPerCurrency(entries, 'whole account');
    },
  );
});

test.describe('two different operations against funds for one', () => {
  test(
    'a transfer and a conversion fired together against funds for one: exactly one succeeds, never overdrawn, ledger balanced',
    { tag: ['@money', '@race'] },
    async ({ tideway, evidence }) => {
      // Two code paths (send money, convert) debiting one balance: a check-then-debit race in either lets both pass.
      const each = expectedDefaultQuote();
      const c = await tideway.newCustomer({ balances: [each.debit] });
      evidence.note(`opening balance ${each.debit.format()}: exactly one ${each.source.format()} operation (plus ${each.totalFee.format()} fee) fits`);
      const { quote, recipient } = await prepare(c);
      const convQuote = await c.quotes.create(each.source, each.target.currency);
      const [transfer, conversion] = await Promise.all([
        c.transfers.sendRaw({ quote, recipientId: recipient.id }),
        c.conversions.createRaw({ quoteId: convQuote.id, sourceAmount: convQuote.sourceAmount }),
      ]);
      const outcomes = [outcome(transfer), outcome(conversion)];
      expect(
        [
          ['202 ok', `422 ${ERROR.insufficientFunds}`],
          [`422 ${ERROR.insufficientFunds}`, '201 ok'],
        ],
        `transfer, conversion: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      const bal = await c.balances.all();
      expectAmounts(evidence, 'after the race', [
        ['USD balance', Money.zero('USD'), bal.USD],
        [`${each.target.currency} balance`, transfer.ok ? Money.zero(each.target.currency) : each.target, bal[each.target.currency] ?? 0n],
      ]);
      const entries = await c.ledger.entries();
      const winnerId = transfer.ok ? transfer.body.id : (conversion.body as { id: string }).id;
      expectPostings(
        evidence,
        entries,
        transfer.ok
          ? capturePostings(movementOf(c.accountId, transfer.body))
          : conversionPostings({
              accountId: c.accountId,
              source: each.source.minor,
              fee: each.totalFee.minor,
              debit: each.debit.minor,
              sourceCurrency: each.source.currency,
              target: each.target.minor,
              targetCurrency: each.target.currency,
            }),
        `the only booked operation, ${winnerId}`,
      );
      expectBalancedPerCurrency(entries, 'whole account');
    },
  );
});

test.describe('cancellation racing other events', () => {
  test(
    'cancel sent twice at once while processing: both answered REFUNDED, refunded exactly once, one entry each on the timeline',
    { tag: ['@money', '@race', '@lifecycle'] },
    async ({ tideway, evidence }) => {
      const c = await tideway.newCustomer({ settings: { dispatchMode: 'hold' } });
      const opening = await c.balances.available('USD');
      const { transfer, expected } = await startTransfer(c);
      expect(transfer.status, 'setup: payment taken, held before hand-off').toBe('PROCESSING');
      const replies = await Promise.all([c.transfers.cancelRaw(transfer.id), c.transfers.cancelRaw(transfer.id)]);
      expect(
        replies.map(r => `${r.status} ${r.body.status}`),
        'the contract: repeating the call returns the same result',
      ).toEqual(['200 REFUNDED', '200 REFUNDED']);
      const after = await c.transfers.get(transfer.id);
      const events = statuses(after);
      expect([after.status, after.refundReason, count(events, EV.cancellationRequested), count(events, EV.refunded)]).toEqual([
        'REFUNDED',
        REFUND_REASONS.cancelledBySender,
        1,
        1,
      ]);
      expectAmounts(evidence, `cancelled twice at once ${after.id}`, [
        ['refunded', expected.debit, after.refundedAmount],
        ['balance back to opening', opening, (await c.balances.available('USD')).minor],
      ]);
      const m = movementOf(c.accountId, after);
      expectPostings(evidence, await c.ledger.entries(after.id), [...capturePostings(m), ...refundPostings(m)], 'one capture, one refund');
    },
  );

  test(
    'cancel racing the hand-off to the partner: exactly one wins, and money and timeline agree with the winner',
    { tag: ['@money', '@race', '@lifecycle'] },
    async ({ tideway, evidence }) => {
      const c = await tideway.newCustomer({ settings: { dispatchMode: 'hold' } });
      const opening = await c.balances.available('USD');
      const { transfer, expected } = await startTransfer(c);
      expect(transfer.status, 'setup: payment taken, held before hand-off').toBe('PROCESSING');
      const [cancel, dispatch] = await Promise.all([c.transfers.cancelRaw(transfer.id), c.sandbox.simulate(transfer.id, 'dispatch')]);
      const outcomes = [outcome(cancel), outcome(dispatch)];
      expect(
        [
          ['200 ok', `409 ${ERROR.invalidState}`],
          [`409 ${ERROR.notCancellable}`, '200 ok'],
        ],
        `cancel, dispatch: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      const cancelled = cancel.ok;
      const after = await c.transfers.get(transfer.id);
      const events = statuses(after);
      expect([after.status, count(events, EV.refunded), count(events, EV.sentToPartner), after.payoutId === null]).toEqual(
        cancelled ? ['REFUNDED', 1, 0, true] : ['SENT_TO_PARTNER', 0, 1, false],
      );
      expectAmounts(evidence, `${cancelled ? 'cancel' : 'hand-off'} won`, [
        ['balance', cancelled ? opening : opening.minus(expected.debit), (await c.balances.available('USD')).minor],
      ]);
      const m = movementOf(c.accountId, after);
      expectPostings(evidence, await c.ledger.entries(after.id), cancelled ? [...capturePostings(m), ...refundPostings(m)] : capturePostings(m), 'ledger');
    },
  );

  for (const result of ['completed', 'failed'] as const) {
    test(
      `cancel racing a payout-${result} webhook: the cancel is refused once handed off, the partner result is applied once`,
      { tag: ['@money', '@race', '@webhook'] },
      async ({ customer, partner, evidence }) => {
        const opening = await customer.balances.available('USD');
        const { transfer, expected } = await startTransfer(customer);
        expect(transfer.status, 'setup: with the partner').toBe('SENT_TO_PARTNER');
        const [cancel, webhook] = await Promise.all([
          customer.transfers.cancelRaw(transfer.id),
          result === 'completed' ? partner.completed(transfer.payoutId!) : partner.failed(transfer.payoutId!, FAILURE_REASONS.recipientAccountClosed),
        ]);
        expect([outcome(cancel), webhook.status, webhook.body]).toEqual([`409 ${ERROR.notCancellable}`, 200, { received: true }]);
        const after = await customer.transfers.get(transfer.id);
        const events = statuses(after);
        const delivered = result === 'completed';
        expect([
          after.status,
          after.refundReason ?? null,
          count(events, EV.cancellationRequested),
          count(events, delivered ? EV.delivered : EV.refunded),
        ]).toEqual([delivered ? 'DELIVERED' : 'REFUNDED', delivered ? null : REFUND_REASONS.payoutFailed, 0, 1]);
        expectAmounts(evidence, `payout ${result}`, [
          ['balance', delivered ? opening.minus(expected.debit) : opening, (await customer.balances.available('USD')).minor],
        ]);
        const m = movementOf(customer.accountId, after);
        expectPostings(
          evidence,
          await customer.ledger.entries(after.id),
          [...capturePostings(m), ...(delivered ? deliveryPostings(m) : refundPostings(m))],
          `payout ${result} with a cancel in flight`,
        );
      },
    );
  }
});

test.describe('3-D Secure races', () => {
  test(
    'cancel racing the correct 3-D Secure code: exactly one wins; a cancelled payment is never charged',
    { tag: ['@cards', '@money', '@race'] },
    async ({ customer, evidence }) => {
      const { transfer, expected } = await startTransfer(customer, { funding: 'CARD', card: 'three_d_secure' });
      expect(transfer.status, 'setup: challenge open').toBe('AWAITING_AUTHENTICATION');
      const [cancel, auth] = await Promise.all([customer.transfers.cancelRaw(transfer.id), customer.transfers.authenticateRaw(transfer.id, THREE_DS.code)]);
      const outcomes = [outcome(cancel), outcome(auth)];
      expect(
        [
          ['200 ok', `409 ${ERROR.notAwaitingAuthentication}`],
          [`409 ${ERROR.notCancellable}`, '200 ok'],
        ],
        `cancel, authenticate: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      const cancelled = cancel.ok;
      const after = await customer.transfers.get(transfer.id);
      const events = statuses(after);
      expect([after.status, count(events, EV.cancelled), count(events, EV.paymentTaken)]).toEqual(cancelled ? ['CANCELLED', 1, 0] : ['SENT_TO_PARTNER', 0, 1]);
      const entries = await customer.ledger.entries(after.id);
      expectPostings(
        evidence,
        entries,
        cancelled ? [] : capturePostings(movementOf(customer.accountId, after)),
        cancelled ? 'cancel won: nothing charged' : 'code won: one capture',
      );
      expectAmounts(evidence, 'card charge', [['charged to card', cancelled ? Money.zero('USD') : expected.debit, cancelled ? 0n : after.sourceDebit]]);
    },
  );

  test(
    'the correct code submitted twice at once (double tap): one authenticates, the other is refused, the card is charged once',
    { tag: ['@cards', '@money', '@race'] },
    async ({ customer, evidence }) => {
      const { transfer } = await startTransfer(customer, { funding: 'CARD', card: 'three_d_secure' });
      expect(transfer.status, 'setup: challenge open').toBe('AWAITING_AUTHENTICATION');
      const replies = await Promise.all([
        customer.transfers.authenticateRaw(transfer.id, THREE_DS.code),
        customer.transfers.authenticateRaw(transfer.id, THREE_DS.code),
      ]);
      expect(replies.map(outcome).sort()).toEqual(['200 ok', `409 ${ERROR.notAwaitingAuthentication}`]);
      const after = await customer.transfers.get(transfer.id);
      const events = statuses(after);
      expect([after.status, count(events, EV.authenticated), count(events, EV.paymentTaken), count(events, EV.sentToPartner)]).toEqual([
        'SENT_TO_PARTNER',
        1,
        1,
        1,
      ]);
      expectPostings(evidence, await customer.ledger.entries(after.id), capturePostings(movementOf(customer.accountId, after)), 'one capture for two codes');
    },
  );
});

test.describe('setup removed while a transfer is being created', () => {
  test(
    'a card removed while a payment with it is being sent: either the payment is refused with nothing charged, or it was charged once before removal',
    { tag: ['@cards', '@money', '@race'] },
    async ({ customer, evidence }) => {
      const { quote, recipient, paymentMethodId, expected } = await prepare(customer, { funding: 'CARD' });
      const [send, removal] = await Promise.all([
        customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId }),
        customer.cards.deleteRaw(paymentMethodId!),
      ]);
      const outcomes = [outcome(send), outcome(removal)];
      expect(
        [
          ['202 ok', '200 ok'],
          [`404 ${ERROR.paymentMethodNotFound}`, '200 ok'],
        ],
        `send, remove card: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      expect(await customer.cards.list(), 'the card is gone either way').toEqual([]);
      const sent = send.ok;
      const transfers = await customer.transfers.list();
      expect(transfers.map(t => t.status)).toEqual(sent ? ['SENT_TO_PARTNER'] : []);
      const entries = await customer.ledger.entries();
      expectPostings(evidence, entries, sent ? capturePostings(movementOf(customer.accountId, transfers[0])) : [], sent ? 'charged once' : 'nothing charged');
      expectAmounts(evidence, 'card charge', [['charged to card', sent ? expected.debit : Money.zero('USD'), sent ? transfers[0].sourceDebit : 0n]]);
      expect((await customer.quotes.get(quote.id)).status, 'a refused send leaves the quote usable').toBe(sent ? 'USED' : 'QUOTED');
    },
  );

  test(
    'a recipient deleted while a transfer to them is being sent: either refused with nothing charged, or sent once with the recipient snapshot kept',
    { tag: ['@recipients', '@money', '@race'] },
    async ({ customer, evidence }) => {
      const { quote, recipient, expected } = await prepare(customer);
      const opening = await customer.balances.available('USD');
      const [send, removal] = await Promise.all([
        customer.transfers.sendRaw({ quote, recipientId: recipient.id }),
        customer.recipients.deleteRaw(recipient.id),
      ]);
      const outcomes = [outcome(send), outcome(removal)];
      expect(
        [
          ['202 ok', '200 ok'],
          [`404 ${ERROR.recipientNotFound}`, '200 ok'],
        ],
        `send, delete recipient: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      expect((await customer.recipients.list()).map(r => r.id)).not.toContain(recipient.id);
      const sent = send.ok;
      const transfers = await customer.transfers.list();
      expect(transfers.map(t => [t.status, t.recipient?.id])).toEqual(sent ? [['SENT_TO_PARTNER', recipient.id]] : []);
      expectAmounts(evidence, 'after the race', [
        ['balance', sent ? opening.minus(expected.debit) : opening, (await customer.balances.available('USD')).minor],
      ]);
      expectBalancedPerCurrency(await customer.ledger.entries(), 'whole account');
    },
  );
});

test.describe('quote expiry boundary', () => {
  const QUOTE_TTL_MS = PRICING_POLICY.quoteTtlMs;

  test(
    'once the account clock reaches expiresAt, a transfer and a conversion fired together on quotes of that age are both refused as expired, nothing charged',
    { tag: ['@money', '@race'] },
    async ({ customer }) => {
      // Contract: "The rate and amounts are locked until expiresAt". Both endpoints must apply the same rule at the same moment.
      const { quote, recipient, expected } = await prepare(customer);
      const convQuote = await customer.quotes.create(expected.source, expected.target.currency);
      await customer.sandbox.advanceClock(QUOTE_TTL_MS); // the account clock also runs in real time, so the quotes are at least this old
      const before = await snapshot(customer);
      const [transfer, conversion] = await Promise.all([
        customer.transfers.sendRaw({ quote, recipientId: recipient.id }),
        customer.conversions.createRaw({ quoteId: convQuote.id, sourceAmount: convQuote.sourceAmount }),
      ]);
      expect([outcome(transfer), outcome(conversion)], 'transfer, conversion').toEqual([`422 ${ERROR.quoteExpired}`, `422 ${ERROR.quoteExpired}`]);
      expect([(await customer.quotes.get(quote.id)).status, (await customer.quotes.get(convQuote.id)).status]).toEqual(['EXPIRED', 'EXPIRED']);
      await expectNoFinancialChange(customer, before, 'spending quotes at their expiry');
    },
  );

  test(
    'a send racing the clock past the quote expiry: either accepted and charged at the quoted price, or refused as expired with nothing charged',
    { tag: ['@money', '@race'] },
    async ({ customer, evidence }) => {
      const { quote, recipient, expected } = await prepare(customer);
      const opening = await customer.balances.available('USD');
      await customer.sandbox.advanceClock(QUOTE_TTL_MS - JUST_PAST_MS);
      const [r] = await Promise.all([customer.transfers.sendRaw({ quote, recipientId: recipient.id }), customer.sandbox.advanceClock(JUST_PAST_MS * 2)]);
      expect(['202 ok', `422 ${ERROR.quoteExpired}`], `send: ${outcome(r)}`).toContain(outcome(r));
      expect((await customer.quotes.get(quote.id)).status, 'the quote ends USED if it was honoured, EXPIRED if not').toBe(r.ok ? 'USED' : 'EXPIRED');
      const transfers = await customer.transfers.list();
      expect(transfers.map(t => t.status)).toEqual(r.ok ? ['SENT_TO_PARTNER'] : []);
      expectAmounts(evidence, 'quoted price honoured, or nothing taken', [
        ['charged', r.ok ? expected.debit : Money.zero('USD'), r.ok ? transfers[0].sourceDebit : 0n],
        ['balance', r.ok ? opening.minus(expected.debit) : opening, (await customer.balances.available('USD')).minor],
      ]);
      const charged = r.ok ? capturePostings(movementOf(customer.accountId, transfers[0])) : [];
      expectPostings(evidence, await customer.ledger.entries(), charged, r.ok ? 'one capture' : 'a refused send books nothing');
    },
  );
});

test.describe('conversion reversal racing a spend', () => {
  test(
    'a reversal and a transfer spending the converted funds, fired together: exactly one succeeds and no balance goes below zero',
    { tag: ['@money', '@race'] },
    async ({ tideway, evidence }) => {
      // EUR -> USD, then the customer both undoes it and sends the USD away. Only one can have the converted dollars.
      const opening = money('1000.00', 'EUR');
      const conv = expectedQuote(money('500.00', 'EUR'), 'USD');
      const c = await tideway.newCustomer({ balances: [opening] });
      const converted = await c.conversions.create(await c.quotes.create(conv.source, 'USD'));
      const spend = expectedDefaultQuote(); // the default send spends some, not all, of the converted dollars
      const { quote, recipient } = await prepare(c);
      const before = await c.balances.all();
      expectAmounts(evidence, 'setup', [
        ['EUR after conversion', opening.minus(conv.debit), before.EUR],
        ['USD after conversion', conv.target, before.USD],
      ]);
      const [reversal, transfer] = await Promise.all([c.conversions.reverseRaw(converted.id), c.transfers.sendRaw({ quote, recipientId: recipient.id })]);
      const outcomes = [outcome(reversal), outcome(transfer)];
      expect(
        [
          ['201 ok', `422 ${ERROR.insufficientFunds}`],
          [`422 ${ERROR.insufficientFunds}`, '202 ok'],
        ],
        `reversal, transfer: ${outcomes.join(', ')}`,
      ).toContainEqual(outcomes);
      const reversed = reversal.ok;
      const bal = await c.balances.all();
      expectAmounts(evidence, reversed ? 'reversal won' : 'transfer won', [
        ['EUR balance', reversed ? opening : opening.minus(conv.debit), bal.EUR],
        ['USD balance', reversed ? Money.zero('USD') : conv.target.minus(spend.debit), bal.USD ?? 0n],
      ]);
      const entries = await c.ledger.entries();
      expectBalancedPerCurrency(entries, 'whole account');
      const own = fundingLedgerAccount(c.accountId, 'BALANCE');
      expect(
        { EUR: reconcile(entries).net(own, 'EUR'), USD: reconcile(entries).net(own, 'USD') },
        'the customer ledger account moved exactly as the balances did',
      ).toEqual({ EUR: bal.EUR - opening.minor, USD: bal.USD ?? 0n });
      expect(await c.transfers.list()).toHaveLength(reversed ? 0 : 1);
    },
  );
});
