import { test, expect } from '@tideway/fixtures';
import {
  AUTH_FLOW,
  AUTH_RESULT,
  CARDS,
  DAY,
  DECLINES,
  DEFECTS,
  ERROR,
  FAILURE_REASONS,
  INVALID_CARDS,
  THREE_DS,
  TIMELINE_EVENTS as EV,
  VALID_EXPIRY,
  capturePostings,
  card,
  cards,
  ensureCard,
  expectAmounts,
  expectNoFinancialChange,
  expectPostings,
  groupCardNumber,
  knownDefect,
  last4,
  movementOf,
  perTestKey,
  prepare,
  problemOf,
  snapshot,
  statuses,
  type TidewayCustomer,
} from '@tideway/testkit';

// Risk: a card is charged without the issuer's approval, charged twice, or a decline leaves the customer stuck.
// All cards are the simulator's synthetic test fixtures; the issuer and its 3-D Secure server are simulated.

test.describe('saving a card', () => {
  test('a card is stored as a token: brand, last four and expiry only', { tag: ['@cards', '@planted:pan-leak'] }, async ({ customer }) => {
    for (const c of [card('approved', 'VISA'), card('approved', 'MASTERCARD')]) {
      const res = await customer.cards.saveCardRaw(cards.build({ number: groupCardNumber(c.number) }, { variant: { outcome: 'approved', brand: c.brand } }));
      const saved = res.expect(201);
      expect(saved, 'a saved card must never echo the card number, security code or holder name').toEqual({
        id: expect.stringMatching(/^pm_/),
        type: 'CARD',
        brand: c.brand,
        last4: last4(c.number),
        expMonth: VALID_EXPIRY.month,
        expYear: VALID_EXPIRY.year,
      });
      expect(JSON.stringify(res.body)).not.toContain(c.number);
    }
    const listed = JSON.stringify((await customer.cards.listRaw()).expect(200));
    expect(
      CARDS.some(c => listed.includes(c.number)),
      'listing cards must not reveal full numbers',
    ).toBe(false);
  });

  // One invalid value per distinct rule; the type-confusion rows (a number where text is expected, and the reverse) come from the legacy suite.
  const BAD: [string, Record<string, unknown>, string][] = [
    ['fails the Luhn check', { number: INVALID_CARDS.luhnFail }, ERROR.invalidCardNumber],
    ['has a number too short to be a card', { number: INVALID_CARDS.tooShort }, ERROR.invalidCardNumber],
    ['sends the card number as a JSON number', { number: Number(card('approved', 'VISA').number) }, ERROR.invalidCardNumber],
    ['is a real-looking card outside the test set', { number: INVALID_CARDS.realCard }, ERROR.testCardsOnly],
    ['has month 13', { expMonth: 13 }, ERROR.invalidExpiry],
    ['sends the expiry month as text', { expMonth: String(VALID_EXPIRY.month) }, ERROR.invalidExpiry],
    ['has a 2-digit expiry year', { expYear: 30 }, ERROR.invalidExpiry],
    ['has already expired', { expMonth: INVALID_CARDS.expired.month, expYear: INVALID_CARDS.expired.year }, ERROR.cardExpired],
    ['has a 2-digit security code', { cvc: '12' }, ERROR.invalidCvc],
    ['sends the security code as a JSON number', { cvc: 123 }, ERROR.invalidCvc],
    ['has a letter in the security code', { cvc: '12a' }, ERROR.invalidCvc],
    ['has no holder name', { holderName: '' }, ERROR.invalidName],
    ['has markup as the holder name', { holderName: '<img src=x>' }, ERROR.invalidName],
    ['sends an unexpected field', { nickname: 'mine' }, ERROR.unexpectedField],
    ['tries to set itself as the default', { isDefault: true }, ERROR.unexpectedField],
  ];
  for (const [why, change, error] of BAD) {
    test(`a card is refused when it ${why}`, { tag: ['@cards'] }, async ({ customer }) => {
      const r = await customer.cards.saveCardRaw(cards.build(change));
      expect([r.status, problemOf(r).error]).toEqual([422, error]);
      expect(await customer.cards.list(), 'a refused card is not stored').toEqual([]);
    });
  }

  test('the same card twice is a duplicate; after removal it can be saved again; removed cards cannot pay', { tag: ['@cards'] }, async ({ customer }) => {
    const first = (await customer.cards.saveCardRaw(cards.build())).expect(201, 'save card');
    const dup = await customer.cards.saveCardRaw(cards.build());
    expect([dup.status, problemOf(dup).error, problemOf(dup).detail]).toEqual([409, ERROR.cardExists, { id: first.id }]);
    const formatted = await customer.cards.saveCardRaw(cards.build({ number: groupCardNumber(card('approved', 'VISA').number).replaceAll(' ', '-') }));
    expect([formatted.status, problemOf(formatted).error], 'the same card typed with dashes is the same card').toEqual([409, ERROR.cardExists]);
    expect((await customer.cards.deleteRaw(first.id)).expect(200)).toEqual({ deleted: true });
    const { quote, recipient } = await prepare(customer);
    const pay = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: first.id });
    expect([pay.status, problemOf(pay).error]).toEqual([404, ERROR.paymentMethodNotFound]);
    expect((await customer.cards.saveCardRaw(cards.build())).status).toBe(201);
  });

  test(
    'a saved card belongs to one account: another account can neither pay with it, nor see it, nor remove it',
    { tag: ['@cards', '@security'] },
    async ({ tideway, customer }) => {
      const mine = (await customer.cards.saveCardRaw(cards.build())).expect(201, 'save card');
      const other = await tideway.newCustomer();
      const { quote, recipient } = await prepare(other);
      const pay = await other.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: mine.id });
      expect([pay.status, problemOf(pay).error]).toEqual([404, ERROR.paymentMethodNotFound]);
      expect((await other.cards.deleteRaw(mine.id)).status).toBe(404);
      expect(await other.cards.list()).toEqual([]);
      expect(
        (await customer.cards.list()).map(c => c.id),
        'the owner still has the card',
      ).toEqual([mine.id]);
    },
  );

  test(
    'the full card number and security code never appear in any response, error responses included',
    { tag: ['@cards', '@security'] },
    async ({ customer, partner }) => {
      const body = cards.build({ holderName: 'Test Customer' }, { variant: { outcome: 'three_d_secure' } });
      const saved = await customer.cards.saveCardRaw(body);
      const savedText = JSON.stringify(saved.expect(201));
      expect(savedText, 'saving a card echoes the number').not.toContain(body.number);
      expect(savedText).not.toMatch(new RegExp(`cvc|cvv|"${body.cvc}"|holderName|${body.holderName}`, 'i'));
      const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD', card: 'three_d_secure' });
      const started = await customer.transfers.send({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
      const t = await customer.transfers.authenticate(started.id, THREE_DS.code);
      (await partner.failed(t.payoutId!, FAILURE_REASONS.walletInactive)).expect(200, 'partner fails the payout, so the card is refunded');
      const reads: [string, unknown][] = [
        ['payment methods', (await customer.cards.listRaw()).body],
        ['transfers', (await customer.transfers.listRaw()).body],
        ['the transfer', (await customer.transfers.getRaw(t.id)).body],
        ['ledger entries', (await customer.ledger.entriesRaw()).body],
        ['recipients', (await customer.recipients.listRaw()).body],
        ['balances', (await customer.balances.ofAccountRaw(customer.accountId)).body],
        ['saving the same card again (409)', (await customer.cards.saveCardRaw(body)).body],
      ];
      for (const [what, read] of reads) {
        const text = JSON.stringify(read);
        expect(text, `${what} leaks the card number`).not.toContain(body.number);
        expect(text, `${what} leaks part of the card number`).not.toMatch(new RegExp(`${body.number.slice(0, 6)}\\d{6,}`));
        expect(text, `${what} mentions a security code`).not.toMatch(new RegExp(`cvc|cvv|"${body.cvc}"`, 'i'));
      }
    },
  );
});

test.describe('issuer outcome for every test card', () => {
  for (const outcome of ['approved', 'three_ds_frictionless'] as const) {
    test(`${outcome}: charged once, at the quoted total, with no challenge`, { tag: ['@cards', '@money'] }, async ({ customer, evidence }) => {
      const { quote, recipient, expected, paymentMethodId } = await prepare(customer, { funding: 'CARD', card: outcome });
      const balanceBefore = await customer.balances.available('USD');
      const t = await customer.transfers.send({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
      expect([t.status, t.authentication]).toEqual([
        'SENT_TO_PARTNER',
        { flow: outcome === 'approved' ? AUTH_FLOW.notRequested : AUTH_FLOW.frictionless, result: AUTH_RESULT.authenticated },
      ]);
      expect(t.fundingSource, 'the transfer names the card it charged').toEqual({
        type: 'CARD',
        paymentMethodId,
        brand: card(outcome).brand,
        last4: last4(card(outcome).number),
      });
      expect(statuses(t)).toEqual([...(outcome === 'approved' ? [] : [EV.authenticated]), EV.paymentTaken, EV.converted, EV.sentToPartner]);
      expectAmounts(evidence, `card payment ${t.id}`, [
        ['charged to card', expected.debit, t.sourceDebit],
        ['balance unchanged', balanceBefore, (await customer.balances.available('USD')).minor],
      ]);
      expectPostings(evidence, await customer.ledger.entries(t.id), capturePostings(movementOf(customer.accountId, t)), 'card capture');
    });
  }

  for (const d of DECLINES) {
    test(
      `${d.outcome}: declined (retryable ${d.retryable}), nothing charged, no transfer, and the same quote works with another card`,
      { tag: ['@cards'] },
      async ({ customer }) => {
        const { quote, recipient, paymentMethodId: declining } = await prepare(customer, { funding: 'CARD', card: d.outcome });
        const before = await snapshot(customer);
        const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: declining });
        const p = problemOf(r);
        expect([r.status, p.error, p.declineCode, p.retryable]).toEqual([402, ERROR.cardDeclined, d.outcome, d.retryable]);
        await expectNoFinancialChange(customer, before, `a ${d.outcome} decline`);
        expect(await customer.transfers.list()).toEqual([]);
        expect((await customer.quotes.get(quote.id)).status, 'a decline leaves the quote usable').toBe('QUOTED');
        const other = await ensureCard(customer, 'approved');
        const changed = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: other });
        expect(changed.expect(202, 'change payment method').status).toBe('SENT_TO_PARTNER');
      },
    );
  }

  test('a retryable decline is retried with a new idempotency key; the same key replays the decline', { tag: ['@cards'] }, async ({ customer }) => {
    const { quote, recipient, paymentMethodId: flaky } = await prepare(customer, { funding: 'CARD', card: 'processing_error' });
    const pay = (paymentMethodId: string, key: string) =>
      customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId, key });
    const first = await pay(flaky!, perTestKey('pay-1'));
    const replay = await pay(flaky!, perTestKey('pay-1'));
    expect([first.status, replay.status, replay.body]).toEqual([402, 402, first.body]);
    const retry = await pay(flaky!, perTestKey('pay-2'));
    expect([retry.status, problemOf(retry).declineCode], 'the simulated issuer is deterministic: the retry is evaluated afresh and declines again').toEqual([
      402,
      'processing_error',
    ]);
    const changed = await pay(await ensureCard(customer, 'approved'), perTestKey('pay-1'));
    expect([changed.status, problemOf(changed).error], 'one key cannot be reused for a different card').toEqual([409, ERROR.idempotencyKeyReused]);
    expect(await customer.transfers.list(), 'declines and refused replays create no transfer').toEqual([]);
  });

  test('a card that has expired by payment time is declined as expired_card', { tag: ['@cards'] }, async ({ customer }) => {
    const now = new Date(await customer.sandbox.advanceClock(0)); // expiry is judged on the account clock, not the runner's
    const cardId = (await customer.cards.saveCardRaw(cards.build({ expMonth: now.getUTCMonth() + 1, expYear: now.getUTCFullYear() }))).expect(
      201,
      'save card',
    ).id;
    await customer.sandbox.advanceClock(40 * DAY); // past the end of the expiry month, on the account clock
    const { quote, recipient } = await prepare(customer, { funding: 'CARD' });
    const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: cardId });
    expect([r.status, problemOf(r).declineCode]).toEqual([402, 'expired_card']);
  });

  test('ten copies of one card payment arriving together charge the card once', { tag: ['@cards', '@money'] }, async ({ customer, evidence }) => {
    const COPIES = 10; // as the title says: enough to overlap on the server
    const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD' });
    const key = perTestKey('card-burst');
    const replies = await Promise.all(
      Array.from({ length: COPIES }, () => customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId, key })),
    );
    expect(replies.map(r => r.status)).toEqual(Array(COPIES).fill(202));
    expect(new Set(replies.map(r => r.body.id)).size, 'every copy is answered with the one transfer').toBe(1);
    const all = await customer.transfers.list();
    expect(all.map(t => t.id)).toEqual([replies[0].body.id]);
    expectPostings(
      evidence,
      await customer.ledger.entries(all[0].id),
      capturePostings(movementOf(customer.accountId, all[0])),
      'one card capture for ten copies',
    );
  });
});

test.describe('3-D Secure challenge', () => {
  async function challenged(customer: TidewayCustomer) {
    const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD', card: 'three_d_secure' });
    const t = await customer.transfers.send({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
    return { t, cardId: paymentMethodId!, quote };
  }

  test(
    'nothing is charged while the challenge is open; the right code charges once and sends',
    { tag: ['@cards', '@smoke', '@money'] },
    async ({ customer, evidence }) => {
      const { t } = await challenged(customer);
      expect([t.status, t.nextAction, t.authentication]).toEqual([
        'AWAITING_AUTHENTICATION',
        { type: 'three_d_secure', attemptsLeft: THREE_DS.maxAttempts, expiresAt: expect.any(String) },
        { flow: AUTH_FLOW.challenge, result: AUTH_RESULT.pending },
      ]);
      expect(t.payoutId, 'no payout may exist before authentication').toBeNull();
      expect(await customer.ledger.entries(t.id), 'no money moves before authentication').toEqual([]);
      const done = (await customer.transfers.authenticateRaw(t.id, THREE_DS.code)).expect(200);
      expect([done.status, done.authentication]).toEqual(['SENT_TO_PARTNER', { flow: AUTH_FLOW.challenge, result: AUTH_RESULT.authenticated }]);
      expect(statuses(done)).toEqual([EV.authenticationRequired, EV.authenticated, EV.paymentTaken, EV.converted, EV.sentToPartner]);
      expectPostings(evidence, await customer.ledger.entries(t.id), capturePostings(movementOf(customer.accountId, done)), 'capture after challenge');
      const again = await customer.transfers.authenticateRaw(t.id, THREE_DS.code);
      expect([again.status, problemOf(again).error]).toEqual([409, ERROR.notAwaitingAuthentication]);
    },
  );

  test('three wrong codes cancel the payment and the card is never charged', { tag: ['@cards'] }, async ({ customer }) => {
    const { t } = await challenged(customer);
    // Every wrong code but the last leaves one attempt fewer: 2, then 1.
    for (let left = THREE_DS.maxAttempts - 1; left > 0; left--) {
      const r = await customer.transfers.authenticateRaw(t.id, THREE_DS.wrongCode);
      expect([r.status, problemOf(r).error, problemOf(r).attemptsLeft, problemOf(r).status]).toEqual([
        422,
        ERROR.authenticationFailed,
        left,
        'AWAITING_AUTHENTICATION',
      ]);
    }
    const last = await customer.transfers.authenticateRaw(t.id, THREE_DS.wrongCode);
    expect([last.status, problemOf(last).attemptsLeft, problemOf(last).status]).toEqual([422, 0, 'CANCELLED']);
    const after = await customer.transfers.get(t.id);
    expect([after.status, after.failureReason, after.timeline.at(-1)]).toEqual([
      'CANCELLED',
      FAILURE_REASONS.authenticationFailed,
      { status: EV.cancelled, at: expect.any(String), detail: { by: 'ISSUER', charged: false } },
    ]);
    expect(statuses(after)).toEqual([EV.authenticationRequired, EV.authenticationFailed, EV.cancelled]);
    expect(await customer.ledger.entries(t.id)).toEqual([]);
    expect((await customer.transfers.authenticateRaw(t.id, THREE_DS.code)).status, 'the right code after cancellation').toBe(409);
  });

  test('a malformed or missing code is rejected without using up an attempt', { tag: ['@cards', '@planted:3ds-skip'] }, async ({ customer }) => {
    const { t } = await challenged(customer);
    // The last two are not text at all: the wire carries whatever the client sends.
    for (const code of [undefined, '', THREE_DS.code.slice(0, -1), 'abcdef', Number(THREE_DS.code), null] as unknown as (string | undefined)[]) {
      const r = await customer.transfers.authenticateRaw(t.id, code);
      expect([r.status, problemOf(r).error], `code ${JSON.stringify(code)} must not authenticate`).toEqual([422, ERROR.invalidCode]);
    }
    expect((await customer.transfers.get(t.id)).nextAction?.attemptsLeft).toBe(THREE_DS.maxAttempts);
    expect(await customer.ledger.entries(t.id)).toEqual([]);
  });

  test('an unanswered challenge expires after 10 minutes on the account clock; the code then no longer works', { tag: ['@cards'] }, async ({ customer }) => {
    const { t } = await challenged(customer);
    await customer.sandbox.advanceClock(THREE_DS.windowMs - 5_000);
    expect((await customer.transfers.get(t.id)).status).toBe('AWAITING_AUTHENTICATION');
    await customer.sandbox.advanceClock(10_000);
    const expired = await customer.transfers.get(t.id);
    expect([expired.status, expired.timeline.at(-1)?.detail]).toEqual(['EXPIRED', { charged: false }]);
    expect((await customer.transfers.authenticateRaw(t.id, THREE_DS.code)).status).toBe(409);
    expect(await customer.ledger.entries(t.id)).toEqual([]);
  });

  test('only the account that started the payment can answer its challenge', { tag: ['@cards'] }, async ({ tideway, customer }) => {
    const { t } = await challenged(customer);
    const other = await tideway.newCustomer();
    expect((await other.transfers.authenticateRaw(t.id, THREE_DS.code)).status).toBe(404);
    expect((await customer.transfers.get(t.id)).status).toBe('AWAITING_AUTHENTICATION');
  });

  test('after a failed challenge the customer can start again with a new quote and another card', { tag: ['@cards'] }, async ({ customer }) => {
    const { t } = await challenged(customer);
    for (let i = 0; i < THREE_DS.maxAttempts; i++) await customer.transfers.authenticateRaw(t.id, THREE_DS.wrongCode);
    const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD', card: 'approved' });
    const ok = await customer.transfers.send({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
    expect(ok.status).toBe('SENT_TO_PARTNER');
    expect((await customer.transfers.get(t.id)).status, 'the failed attempt stays cancelled').toBe('CANCELLED');
  });
});

test('TW-003: a card removed while its payment awaits verification is not charged', { tag: ['@known-defect', DEFECTS.tag('TW-003')] }, async ({ customer }) => {
  const { quote, recipient, paymentMethodId: cardId } = await prepare(customer, { funding: 'CARD', card: 'three_d_secure' });
  const t = await customer.transfers.send({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: cardId });
  (await customer.cards.deleteRaw(cardId!)).expect(200, 'customer removes the card mid-challenge');
  const r = await customer.transfers.authenticateRaw(t.id, THREE_DS.code);
  const entries = await customer.ledger.entries(t.id);
  await knownDefect('TW-003', /withdrew this card/, async () => {
    expect(r.status, 'the customer withdrew this card, so the challenge must not capture a payment').not.toBe(200);
    expect(entries, 'the customer withdrew this card, so nothing may be booked against it').toEqual([]);
  });
});
