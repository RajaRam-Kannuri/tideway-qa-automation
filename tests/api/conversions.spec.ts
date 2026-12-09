import { test, expect } from '@tideway/fixtures';
import {
  ERROR,
  Money,
  conversionPostings,
  expectAmounts,
  expectNoFinancialChange,
  expectPostings,
  expectedQuote,
  fundingLedgerAccount,
  money,
  perTestKey,
  problemOf,
  reconcile,
  reversalPostings,
  snapshot,
} from '@tideway/testkit';

// Risk: money is created or lost when a customer moves value between their own balances, or undoes it.

/** Not yet in ERROR (src/utils/constants/errors.ts): converting an amount other than the quoted one. Tests: this file. */
/** One conversion of 100.00 USD to PHP, and what the oracle says it takes. */
const HUNDRED_USD = money('100.00', 'USD');
const hundredToPhp = () => expectedQuote(HUNDRED_USD, 'PHP');

const CONVERSIONS = [
  { from: 'USD', to: 'JPY', send: '100.00', why: 'two- to zero-decimal' },
  { from: 'USD', to: 'KWD', send: '100.00', why: 'two- to three-decimal' },
  { from: 'JPY', to: 'USD', send: '15000', why: 'zero- to two-decimal' },
  { from: 'KWD', to: 'USD', send: '10.000', why: 'three- to two-decimal, a rounding tie' },
  { from: 'EUR', to: 'USD', send: '250.00', why: 'non-USD send currency, a rounding tie' },
];

test.describe('converting between own balances', () => {
  for (const cv of CONVERSIONS) {
    test(
      `${cv.send} ${cv.from} -> ${cv.to} (${cv.why}): balances move by exactly the quoted amounts, with five postings`,
      { tag: ['@money', '@planted:fee-twice'] },
      async ({ tideway, evidence }) => {
        const opening = money(cv.from === 'JPY' ? '50000' : cv.from === 'KWD' ? '100.000' : '1000.00', cv.from);
        const c = await tideway.newCustomer({ balances: [opening] });
        const want = expectedQuote(money(cv.send, cv.from), cv.to);
        const q = await c.quotes.create(want.source, cv.to);
        const conv = await c.conversions.create(q);
        const bal = await c.balances.all();
        expectAmounts(evidence, `conversion ${conv.id}`, [
          ['taken from balance', want.debit, conv.sourceDebit],
          ['credited', want.target, conv.targetCredit],
          [`${cv.from} balance after`, opening.minus(want.debit), bal[cv.from]],
          [`${cv.to} balance after`, want.target, bal[cv.to]],
        ]);
        expectPostings(
          evidence,
          await c.ledger.entries(conv.id),
          conversionPostings({
            accountId: c.accountId,
            source: want.source.minor,
            fee: want.totalFee.minor,
            debit: want.debit.minor,
            sourceCurrency: cv.from,
            target: want.target.minor,
            targetCurrency: cv.to,
          }),
          `conversion ${conv.id}`,
        );
      },
    );
  }

  test('a balance one minor unit short of amount plus fee is refused, with nothing booked', { tag: ['@money'] }, async ({ tideway }) => {
    const required = hundredToPhp().debit; // 100.00 + 0.50 fee = 100.50 needed
    const available = required.minus(Money.ofMinor(1, 'USD'));
    const c = await tideway.newCustomer({ balances: [available] });
    const q = await c.quotes.create(HUNDRED_USD, 'PHP');
    const before = await snapshot(c);
    const r = await c.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount });
    expect([r.status, problemOf(r).error, problemOf(r).detail]).toEqual([
      422,
      ERROR.insufficientFunds,
      { available: available.toMinorString(), required: required.toMinorString() },
    ]);
    await expectNoFinancialChange(c, before, 'a conversion the balance cannot cover');
  });

  test('a balance exactly equal to amount plus fee converts and leaves zero', { tag: ['@money'] }, async ({ tideway }) => {
    const c = await tideway.newCustomer({ balances: [hundredToPhp().debit] });
    const q = await c.quotes.create(HUNDRED_USD, 'PHP');
    await c.conversions.create(q);
    expect((await c.balances.available('USD')).minor).toBe(0n);
  });

  test('the client cannot set its own rate, fee or account on a conversion', async ({ tideway, customer }) => {
    const q = await customer.quotes.create(money('100.00', 'USD'), 'PHP');
    const before = await snapshot(customer);
    const rate = await customer.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount, rate: '99' });
    const other = await tideway.newCustomer();
    const account = await customer.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount, accountId: other.accountId });
    expect([rate.status, problemOf(rate).error, problemOf(rate).detail, account.status]).toEqual([422, ERROR.unexpectedField, ['rate'], 403]);
    await expectNoFinancialChange(customer, before, 'a conversion with client-supplied terms');
  });

  test(
    'the client cannot set the credited amount, fee or debit, nor convert an amount other than the one quoted',
    { tag: ['@money'] },
    async ({ customer }) => {
      const q = await customer.quotes.create(money('100.00', 'USD'), 'PHP');
      const before = await snapshot(customer);
      const outcomes: string[] = [];
      for (const extra of [{ targetCredit: '99999999' }, { fee: '0' }, { sourceDebit: '1' }]) {
        const r = await customer.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount, ...extra });
        outcomes.push(`${JSON.stringify(extra)} -> ${r.status} ${problemOf(r).error} ${JSON.stringify(problemOf(r).detail)}`);
      }
      const otherAmount = await customer.conversions.createRaw({ quoteId: q.id, sourceAmount: money('1.00', 'USD').toMinorString() });
      outcomes.push(`sourceAmount 100 -> ${otherAmount.status} ${problemOf(otherAmount).error}`);
      expect(outcomes).toEqual([
        `{"targetCredit":"99999999"} -> 422 ${ERROR.unexpectedField} ["targetCredit"]`,
        `{"fee":"0"} -> 422 ${ERROR.unexpectedField} ["fee"]`,
        `{"sourceDebit":"1"} -> 422 ${ERROR.unexpectedField} ["sourceDebit"]`,
        `sourceAmount 100 -> 422 ${ERROR.amountMismatch}`,
      ]);
      await expectNoFinancialChange(customer, before, 'a conversion with client-supplied amounts');
    },
  );

  test('balances above 2^53 minor units stay exact to the last unit', { tag: ['@money', '@planted:precision'] }, async ({ tideway }) => {
    const huge = 9007199254740993n; // 2^53 + 1: the first integer a JavaScript number cannot hold
    const c = await tideway.newCustomer({ balances: [Money.ofMinor(huge, 'USD')] });
    expect((await c.balances.available('USD')).minor, 'opening balance must be stored exactly').toBe(huge);
    const one = expectedQuote(money('1.00', 'USD'), 'JPY'); // 1.00 USD plus 0.10 fee
    const q = await c.quotes.create(one.source, 'JPY');
    await c.conversions.create(q);
    const left = huge - one.debit.minor;
    expect((await c.balances.available('USD')).minor, `after converting 1.00 USD plus 0.10 fee: ${Money.ofMinor(left, 'USD').format()}`).toBe(left);
  });

  test('25 conversions in a row: balances always equal opening plus the ledger', { tag: ['@money', '@planted:drift'] }, async ({ tideway }) => {
    const ROUNDS = 25; // as the title says
    const opening = money('100.00', 'USD');
    const one = expectedQuote(money('1.00', 'USD'), 'JPY'); // 1.10 USD out, 150 JPY in
    const c = await tideway.newCustomer({ balances: [opening] });
    for (let n = 1; n <= ROUNDS; n++) {
      const q = await c.quotes.create(one.source, 'JPY');
      (await c.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount })).expect(201, `conversion ${n}`);
    }
    const bal = await c.balances.all();
    const books = reconcile(await c.ledger.entries());
    const out = BigInt(ROUNDS) * one.debit.minor;
    const into = BigInt(ROUNDS) * one.target.minor;
    expect({ USD: bal.USD, JPY: bal.JPY }, '25 x (1.10 USD out, 150 JPY in)').toEqual({ USD: opening.minor - out, JPY: into });
    const own = fundingLedgerAccount(c.accountId, 'BALANCE');
    expect({ USD: books.net(own, 'USD'), JPY: books.net(own, 'JPY') }, 'ledger nets must equal the balance movement').toEqual({ USD: -out, JPY: into });
  });
});

test.describe('idempotent and concurrent conversions', () => {
  test('a retry with the same key and body converts once and replays the first answer', { tag: ['@money'] }, async ({ tideway, evidence }) => {
    const opening = money('500.00', 'USD');
    const c = await tideway.newCustomer({ balances: [opening] });
    const q = await c.quotes.create(HUNDRED_USD, 'PHP');
    const first = await c.conversions.create(q, perTestKey('convert-once'));
    const retry = await c.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount }, perTestKey('convert-once'));
    expect([retry.status, retry.body.id], 'the retry must return the original conversion').toEqual([201, first.id]);
    expect((await c.ledger.entries()).filter(e => e.account === fundingLedgerAccount(c.accountId, 'BALANCE') && e.direction === 'DEBIT')).toHaveLength(1);
    expectAmounts(evidence, 'charged once', [['USD balance', opening.minus(hundredToPhp().debit), (await c.balances.available('USD')).minor]]);
  });

  test('ten copies of one conversion sent at once convert exactly once', { tag: ['@money'] }, async ({ tideway, evidence }) => {
    const COPIES = 10; // as the title says: enough to overlap on the server
    const opening = money('500.00', 'USD');
    const c = await tideway.newCustomer({ balances: [opening] });
    const q = await c.quotes.create(HUNDRED_USD, 'PHP');
    const replies = await Promise.all(
      Array.from({ length: COPIES }, () => c.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount }, perTestKey('burst'))),
    );
    expect(replies.map(r => r.status)).toEqual(Array(COPIES).fill(201));
    expect(new Set(replies.map(r => r.body.id)).size, 'all ten answers must describe the same conversion').toBe(1);
    expectAmounts(evidence, 'after ten copies', [['USD balance', opening.minus(hundredToPhp().debit), (await c.balances.available('USD')).minor]]);
  });

  test('a key is required, cannot be reused for a different conversion, and is scoped to the account', { tag: ['@money'] }, async ({ tideway }) => {
    const a = await tideway.newCustomer({ balances: [money('500.00', 'USD')] });
    const b = await tideway.newCustomer({ balances: [money('500.00', 'USD')] });
    const qa = await a.quotes.create(money('10.00', 'USD'), 'PHP');
    const qa2 = await a.quotes.create(money('20.00', 'USD'), 'PHP');
    const qb = await b.quotes.create(money('10.00', 'USD'), 'PHP');
    const key = perTestKey('shared');

    const noKey = await a.conversions.createRaw({ quoteId: qa.id, sourceAmount: qa.sourceAmount }, null);
    const first = await a.conversions.createRaw({ quoteId: qa.id, sourceAmount: qa.sourceAmount }, key);
    const before = await snapshot(a);
    const reused = await a.conversions.createRaw({ quoteId: qa2.id, sourceAmount: qa2.sourceAmount }, key);
    const otherAccount = await b.conversions.createRaw({ quoteId: qb.id, sourceAmount: qb.sourceAmount }, key);
    expect([noKey.status, problemOf(noKey).error, first.status, reused.status, problemOf(reused).error, otherAccount.status]).toEqual([
      400,
      ERROR.idempotencyKeyRequired,
      201,
      409,
      ERROR.idempotencyKeyReused,
      201,
    ]);
    await expectNoFinancialChange(a, before, 'reusing a key for another conversion');
    expect((await a.quotes.get(qa2.id)).status, 'the refused conversion did not consume its quote').toBe('QUOTED');
  });

  test(
    'twenty conversions fired at once against funds for one: exactly one succeeds and the balance never goes below zero',
    { tag: ['@money'] },
    async ({ tideway, evidence }) => {
      const BURST = 20; // conversions fired at once, as the title says
      const opening = money('100.00', 'USD');
      const each = expectedQuote(money('60.00', 'USD'), 'PHP');
      const c = await tideway.newCustomer({ balances: [opening] });
      const quotes = await Promise.all(Array.from({ length: BURST }, () => c.quotes.create(each.source, 'PHP')));
      const replies = await Promise.all(quotes.map(q => c.conversions.createRaw({ quoteId: q.id, sourceAmount: q.sourceAmount })));
      const outcomes = replies.map(r => (r.status === 201 ? 'converted' : `${r.status} ${problemOf(r).error}`));
      expect(
        outcomes.filter(o => o === 'converted'),
        `outcomes: ${outcomes.join(', ')}`,
      ).toHaveLength(1); // only one 60.30 fits in 100.00
      expect(outcomes.filter(o => o !== 'converted')).toEqual(Array(BURST - 1).fill(`422 ${ERROR.insufficientFunds}`));
      expectAmounts(evidence, 'after the burst', [['USD balance', opening.minus(each.debit), (await c.balances.available('USD')).minor]]);
      expect((await c.ledger.entries()).filter(e => e.account === fundingLedgerAccount(c.accountId, 'BALANCE') && e.direction === 'DEBIT')).toHaveLength(1);
    },
  );
});

test.describe('reversing a conversion', () => {
  test(
    'a reversal returns exactly what was taken, fee included, and takes back exactly what was given',
    { tag: ['@money', '@smoke'] },
    async ({ tideway, evidence }) => {
      const opening = money('1000.00', 'USD');
      const c = await tideway.newCustomer({ balances: [opening] });
      const want = expectedQuote(HUNDRED_USD, 'KWD');
      const conv = await c.conversions.create(await c.quotes.create(want.source, 'KWD'));
      const rev = await c.conversions.reverse(conv.id);
      expect(rev).toMatchObject({
        status: 'REVERSED',
        conversionId: conv.id,
        sourceCredit: want.debit.minor.toString(),
        targetDebit: want.target.minor.toString(),
      });
      const bal = await c.balances.all();
      expectAmounts(evidence, 'after reversal', [
        ['USD balance', opening, bal.USD],
        ['KWD balance', Money.zero('KWD'), bal.KWD],
      ]);
      expectPostings(
        evidence,
        await c.ledger.entries(rev.id),
        reversalPostings({
          accountId: c.accountId,
          source: want.source.minor,
          fee: want.totalFee.minor,
          debit: want.debit.minor,
          sourceCurrency: 'USD',
          target: want.target.minor,
          targetCurrency: 'KWD',
        }),
        `reversal ${rev.id}`,
      );
      expect(reconcile(await c.ledger.entries()).nonZeroAccounts, 'conversion plus reversal nets every ledger account to zero').toEqual([]);
      expect((await c.quotes.get(conv.quoteId)).status).toBe('USED');
    },
  );

  test('a conversion can be reversed once; a retry with the same key replays, a new key is refused', async ({ customer }) => {
    const conv = await customer.conversions.create(await customer.quotes.create(money('100.00', 'USD'), 'JPY'));
    const key = perTestKey('reverse-once');
    const first = await customer.conversions.reverse(conv.id, key);
    const before = await snapshot(customer);
    const replay = await customer.conversions.reverseRaw(conv.id, key);
    const again = await customer.conversions.reverseRaw(conv.id);
    expect([replay.status, replay.body.id, again.status, problemOf(again).error]).toEqual([201, first.id, 409, ERROR.alreadyReversed]);
    await expectNoFinancialChange(customer, before, 'reversing twice');
  });

  test('a reversal is refused once the converted money has been spent', { tag: ['@money'] }, async ({ tideway }) => {
    const c = await tideway.newCustomer({ balances: [money('1000.00', 'USD')] });
    const conv = await c.conversions.create(await c.quotes.create(money('100.00', 'USD'), 'JPY'));
    const spend = await c.quotes.create(money('14000', 'JPY'), 'USD');
    (await c.conversions.createRaw({ quoteId: spend.id, sourceAmount: spend.sourceAmount })).expect(201, 'spend most of the 15,050 JPY');
    const before = await snapshot(c);
    const r = await c.conversions.reverseRaw(conv.id);
    expect([r.status, problemOf(r).error]).toEqual([422, ERROR.insufficientFunds]);
    await expectNoFinancialChange(c, before, 'reversing a spent conversion');
  });

  test("one customer cannot reverse another customer's conversion", { tag: ['@security', '@money'] }, async ({ tideway, customer }) => {
    const conv = await customer.conversions.create(await customer.quotes.create(money('100.00', 'USD'), 'PHP'));
    const intruder = await tideway.newCustomer();
    const before = await snapshot(customer);
    const r = await intruder.conversions.reverseRaw(conv.id);
    expect(r.status).toBe(404);
    expect(await intruder.ledger.entries(conv.id)).toEqual([]);
    await expectNoFinancialChange(customer, before, "another customer reversing this customer's conversion");
  });
});
