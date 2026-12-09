import { test, expect } from '@tideway/fixtures';
import {
  CARD_FEE_EXAMPLE_BPS,
  CORRIDOR_PRICING,
  DEFAULT_SEND,
  DEFECTS,
  ERROR,
  FEE_EDGES,
  FUNDING_FEE_EXAMPLES,
  GOLDEN,
  JUST_PAST_MS,
  Money,
  PRICING_POLICY,
  ROUNDING_TIES,
  cards,
  ensureCard,
  expectAmounts,
  expectNoFinancialChange,
  expectQuoteMatches,
  expectedQuote,
  knownDefect,
  money,
  prepare,
  problemOf,
  publishedRate,
  snapshot,
  type TidewayApi,
  type WorkedExample,
} from '@tideway/testkit';

// Risk: the customer is charged, or the recipient receives, a different amount than the published rules give.
// Every expected amount here is a literal from the hand-worked tables AND is recomputed by the independent oracle.

type Evidence = Parameters<typeof expectAmounts>[0];

const QUOTE_TTL_MS = PRICING_POLICY.quoteTtlMs;
/** The default send amount, for tests that requote it themselves. */
const defaultSend = () => money(DEFAULT_SEND.amount, DEFAULT_SEND.currency);

const funded = {
  balances: [money('1000000.00', 'USD'), money('2000000', 'JPY'), money('2000.000', 'KWD'), money('5000.00', 'EUR'), money('100000.00', 'INR')],
};

async function expectWorkedExample(t: { tideway: TidewayApi; evidence: Evidence }, ex: WorkedExample) {
  const c = await t.tideway.newCustomer(funded);
  const q = await c.quotes.create(Money.ofMinor(ex.send, ex.from), ex.to);
  const literal = { gets: Money.ofMinor(ex.gets, ex.to), fee: Money.ofMinor(ex.fee, ex.from), pays: Money.ofMinor(ex.pays, ex.from) };
  t.evidence.note(`worked example: ${ex.why}`);
  expectAmounts(t.evidence, `hand-worked ${Money.ofMinor(ex.send, ex.from).format()} -> ${ex.to}`, [
    ['recipient gets', literal.gets, q.targetCredit],
    ['fee', literal.fee, q.fee.amount],
    ['total you pay', literal.pays, q.sourceDebit],
  ]);
  expectQuoteMatches(t.evidence, q, expectedQuote(Money.ofMinor(ex.send, ex.from), ex.to));
  expect(q.rate).toBe(PRICING_POLICY.rates[`${ex.from}>${ex.to}`]);
}

test('the product publishes exactly the pricing rules this suite checks against', { tag: ['@smoke', '@money'] }, async ({ tideway }) => {
  const r = (await tideway.platform.rates()).expect(200);
  expect(r.rateSource).toEqual({ source: 'fixed' });
  expect(Object.fromEntries(r.pairs.map((p: any) => [`${p.from}>${p.to}`, p.rate]))).toEqual(PRICING_POLICY.rates);
  expect(r.policy).toMatchObject({
    conversionRounding: PRICING_POLICY.conversionRounding,
    feeBps: PRICING_POLICY.transferFeeBps,
    feeRounding: PRICING_POLICY.feeRounding,
    feeOn: 'SOURCE',
    feeMin: PRICING_POLICY.feeFloorMinor,
    feeMax: PRICING_POLICY.feeCapMinor,
  });
  expect([r.maxSourceMajor, r.quoteTtlMs]).toEqual([PRICING_POLICY.maxSendMajor, PRICING_POLICY.quoteTtlMs]);
});

test('every quoted amount matches the independent Python calculation, to the minor unit', { tag: ['@smoke', '@money', '@golden'] }, async ({ customer }) => {
  for (const g of GOLDEN) {
    const res = await customer.quotes.createRaw({ from: g.from, to: g.to, sourceAmount: g.source });
    expect(res.status, `${g.from} to ${g.to} ${g.source}: ${JSON.stringify(res.body)}`).toBe(201);
    const q = res.body;
    expect(
      { rate: q.rate, fee: q.fee.amount, debit: q.sourceDebit, target: q.targetCredit },
      `${g.from} to ${g.to}, ${g.source} minor units: ${g.why}`,
    ).toEqual({
      rate: g.rate,
      fee: g.fee,
      debit: g.debit,
      target: g.target,
    });
  }
});

test.describe('quote amounts by corridor, across zero-, two- and three-decimal currencies', () => {
  for (const ex of CORRIDOR_PRICING) {
    const smoke = ex.from === 'USD' && ex.to === 'JPY';

    test(
      `${Money.ofMinor(ex.send, ex.from).format()} -> ${ex.to}: ${ex.why}`,
      { tag: smoke ? ['@smoke', '@money'] : ['@money'] },
      async ({ tideway, evidence }) => {
        await expectWorkedExample({ tideway, evidence }, ex);
      },
    );
  }
});

test.describe('rounding ties use half-even on the converted amount', () => {
  for (const ex of ROUNDING_TIES) {
    test(`${Money.ofMinor(ex.send, ex.from).format()} -> ${ex.to}: ${ex.why}`, { tag: ['@money', '@planted:float'] }, async ({ tideway, evidence }) => {
      await expectWorkedExample({ tideway, evidence }, ex);
    });
  }
});

test.describe('fee floor, cap and half-up rounding at their edges', () => {
  for (const ex of FEE_EDGES) {
    test(`${Money.ofMinor(ex.send, ex.from).format()} -> ${ex.to}: ${ex.why}`, { tag: ['@money'] }, async ({ tideway, evidence }) => {
      await expectWorkedExample({ tideway, evidence }, ex);
    });
  }
});

test.describe('rounding sweep and rounding abuse', () => {
  test('every amount from 1 to 400 minor units matches the oracle on four pairs', { tag: ['@money', '@rounding'] }, async ({ customer }) => {
    // A float-rounding defect is wrong only on exact ties: about 1 amount in 100. Nobody checks 1,600 quotes by hand.
    const pairs: [string, string][] = [
      ['USD', 'JPY'],
      ['JPY', 'USD'],
      ['USD', 'KWD'],
      ['EUR', 'USD'],
    ];
    const LARGEST_MINOR = 400; // every amount from 1 minor unit up to this, as the title says
    const BATCH = 50; // quotes in flight at once: keeps the sweep fast without flooding the sandbox
    const wrong: string[] = [];
    let checked = 0;
    for (const [from, to] of pairs) {
      for (let start = 1; start <= LARGEST_MINOR; start += BATCH) {
        await Promise.all(
          Array.from({ length: BATCH }, async (_, i) => {
            const source = Money.ofMinor(start + i, from);
            const want = expectedQuote(source, to);
            const res = await customer.quotes.createRaw({ from, to, sourceAmount: source.toMinorString() });
            checked++;
            if (want.target.isZero()) {
              if (res.status !== 422) wrong.push(`${source.format()} -> ${to}: dust accepted`);
              return;
            }
            if (res.status !== 201) return void wrong.push(`${source.format()} -> ${to}: status ${res.status}`);
            const q = res.body;
            if (q.targetCredit !== want.target.toMinorString()) wrong.push(`${source.format()} -> ${to}: got ${q.targetCredit}, want ${want.target.minor}`);
            if (q.fee.amount !== want.totalFee.toMinorString()) wrong.push(`${source.format()} fee: got ${q.fee.amount}, want ${want.totalFee.minor}`);
            if (q.sourceDebit !== want.debit.toMinorString()) wrong.push(`${source.format()} debit: got ${q.sourceDebit}, want ${want.debit.minor}`);
          }),
        );
      }
    }
    expect(checked).toBe(pairs.length * LARGEST_MINOR);
    expect(wrong, `${wrong.length} of ${checked} amounts are wrong`).toEqual([]);
  });

  test('splitting an amount into 200 small conversions never beats one conversion', { tag: ['@money', '@rounding'] }, async ({ tideway }) => {
    // Salami slicing: rounding in the customer's favour on every small conversion adds up.
    const SLICES = 200; // as the title says: 200 conversions of 1.00 against one of 200.00
    const BATCH = 20; // quotes requested at once before converting them one by one
    const opening = money('1000.00', 'USD');
    const whole = await tideway.newCustomer({ balances: [opening] });
    const split = await tideway.newCustomer({ balances: [opening] });
    await whole.conversions.create(await whole.quotes.create(money('200.00', 'USD'), 'JPY'));
    for (let i = 0; i < SLICES; i += BATCH) {
      const quotes = await Promise.all(Array.from({ length: BATCH }, () => split.quotes.create(money('1.00', 'USD'), 'JPY')));
      for (const q of quotes) await split.conversions.create(q);
    }
    const gotWhole = await whole.balances.available('JPY');
    const gotSplit = await split.balances.available('JPY');
    const paidWhole = opening.minus(await whole.balances.available('USD'));
    const paidSplit = opening.minus(await split.balances.available('USD'));
    expect(gotSplit.minor <= gotWhole.minor, `split got ${gotSplit.format()}, whole got ${gotWhole.format()}`).toBe(true);
    expect(paidSplit.minor >= paidWhole.minor, `split paid ${paidSplit.format()}, whole paid ${paidWhole.format()}`).toBe(true);
  });

  test('a round trip never returns more than was put in', { tag: ['@money', '@rounding'] }, async ({ tideway }) => {
    // The EUR float covers the fee on the way back, so the whole converted amount can return.
    const c = await tideway.newCustomer({ balances: [money('1000.00', 'USD'), money('50.00', 'EUR')] });
    for (const amount of ['1.00', '3.33', '10.01', '99.99', '250.00']) {
      const usdBefore = await c.balances.available('USD');
      const eurBefore = await c.balances.available('EUR');
      const out = await c.conversions.create(await c.quotes.create(money(amount, 'USD'), 'EUR'));
      await c.conversions.create(await c.quotes.create(Money.fromApi(out.targetCredit, 'EUR'), 'USD'));
      expect((await c.balances.available('USD')).minor < usdBefore.minor, `USD after a round trip of ${amount}`).toBe(true);
      expect((await c.balances.available('EUR')).minor < eurBefore.minor, `EUR after a round trip of ${amount}`).toBe(true);
    }
  });
});

test.describe('send limits', () => {
  const maxMinor = (currency: string) => money(String(PRICING_POLICY.maxSendMajor), currency).toMinorString();
  const LIMITS = [
    { currency: 'USD', to: 'PHP', max: maxMinor('USD'), why: '1,000,000.00 USD' },
    { currency: 'JPY', to: 'USD', max: maxMinor('JPY'), why: '1,000,000 JPY' },
    { currency: 'KWD', to: 'USD', max: maxMinor('KWD'), why: '1,000,000.000 KWD' },
  ];
  for (const l of LIMITS) {
    test(`${l.why} is accepted; one minor unit more is refused`, { tag: ['@money'] }, async ({ customer }) => {
      const atMax = await customer.quotes.createRaw({ from: l.currency, to: l.to, sourceAmount: l.max });
      const over = await customer.quotes.createRaw({ from: l.currency, to: l.to, sourceAmount: (BigInt(l.max) + 1n).toString() });
      expect(atMax.status).toBe(201);
      expect([over.status, problemOf(over).error, problemOf(over).detail]).toEqual([422, ERROR.limitExceeded, { maxSourceAmount: l.max }]);
    });
  }

  for (const dust of [
    { send: '1', from: 'INR', to: 'USD', why: '0.01 INR is 0.00012 USD' },
    { send: '1', from: 'KWD', to: 'USD', why: '0.001 KWD is 0.0033 USD' },
  ]) {
    test(`an amount that converts to less than one minor unit is refused: ${dust.why}`, async ({ customer }) => {
      const r = await customer.quotes.createRaw({ from: dust.from, to: dust.to, sourceAmount: dust.send });
      expect([r.status, problemOf(r).error]).toEqual([422, ERROR.amountTooSmall]);
    });
  }
});

test.describe('malformed amounts are refused, never coerced', () => {
  const BAD: [string, unknown][] = [
    ['zero', '0'],
    ['negative', '-100'],
    ['leading zero', '0100'],
    ['decimal point', '100.00'],
    ['fraction', '1.5'],
    ['space', ' 100'],
    ['exponent', '1e3'],
    ['empty', ''],
    ['JSON number', 100],
    ['missing', undefined],
    ['19 digits', '1000000000000000000'],
    ['full-width digits', '１００'],
    // from the original suite: inputs a lenient parser would coerce
    ['JSON float', 100.5],
    ['plus sign', '+100'],
    ['trailing space', '100 '],
    ['hexadecimal', '0x64'],
    ['double zero', '00'],
    ['null', null],
    ['boolean', true],
    ['array', []],
    ['object', {}],
    ['Arabic-Indic digits', '١٠٠'],
  ];
  for (const [why, value] of BAD) {
    test(`a sourceAmount that is ${why} (${JSON.stringify(value)}) is refused as invalid_amount`, async ({ customer }) => {
      const r = await customer.quotes.createRaw({ from: 'USD', to: 'PHP', ...(value === undefined ? {} : { sourceAmount: value }) });
      expect([r.status, problemOf(r).error]).toEqual([422, ERROR.invalidAmount]);
    });
  }
});

test.describe('only published pairs can be quoted', () => {
  const PAIRS: [string, string, string][] = [
    ['PHP', 'USD', ERROR.unsupportedPair],
    ['GBP', 'USD', ERROR.unsupportedPair],
    ['USD', 'SGD', ERROR.unsupportedPair],
    ['EUR', 'PHP', ERROR.unsupportedPair],
    ['USD', 'USD', ERROR.sameCurrency],
    ['USD', 'XYZ', ERROR.unsupportedCurrency],
    ['usd', 'php', ERROR.unsupportedCurrency],
  ];
  for (const [from, to, error] of PAIRS) {
    test(`${from} -> ${to} is refused as ${error}`, async ({ customer }) => {
      const r = await customer.quotes.createRaw({ from, to, sourceAmount: '10000' });
      expect([r.status, problemOf(r).error]).toEqual([422, error]);
    });
  }

  test('an unknown funding method is refused', async ({ customer }) => {
    const r = await customer.quotes.createRaw({ from: 'USD', to: 'PHP', sourceAmount: '10000', fundingMethod: 'CRYPTO' });
    expect([r.status, problemOf(r).error]).toEqual([422, ERROR.invalidFundingMethod]);
  });
});

test.describe('rate lock, expiry and single use', () => {
  test(
    'a quoted rate is locked: a later rate change does not reach the quote, a new quote uses the new rate',
    { tag: ['@money'] },
    async ({ customer, evidence }) => {
      const NEW_RATE = '60.0'; // any rate other than the published one
      const { quote, recipient, expected } = await prepare(customer);
      const to = expected.target.currency;
      (await customer.sandbox.setRate(DEFAULT_SEND.currency, to, NEW_RATE)).expect(200, 'move the market');
      expect(await customer.quotes.get(quote.id)).toMatchObject({
        rate: publishedRate(DEFAULT_SEND.currency, to),
        targetCredit: expected.target.toMinorString(),
        status: 'QUOTED',
      });
      const t = await customer.transfers.send({ quote, recipientId: recipient.id });
      expectAmounts(evidence, 'transfer at the locked rate', [['recipient gets', expected.target, t.targetAmount]]);
      const fresh = await customer.quotes.create(defaultSend(), to);
      expectQuoteMatches(evidence, fresh, expectedQuote(defaultSend(), to, { rate: NEW_RATE }));
    },
  );

  test('a quote is usable 59 s after issue, on the account clock', async ({ customer }) => {
    const { quote, recipient } = await prepare(customer);
    await customer.sandbox.advanceClock(QUOTE_TTL_MS - JUST_PAST_MS);
    expect((await customer.quotes.get(quote.id)).status).toBe('QUOTED');
    expect((await customer.transfers.sendRaw({ quote, recipientId: recipient.id })).status).toBe(202);
  });

  test('an expired quote is refused and nothing is charged', { tag: ['@planted:expiry'] }, async ({ customer }) => {
    const { quote, recipient } = await prepare(customer);
    await customer.sandbox.advanceClock(QUOTE_TTL_MS + JUST_PAST_MS / 2); // 0.5 s past the 60 s guarantee
    expect((await customer.quotes.get(quote.id)).status).toBe('EXPIRED');
    const before = await snapshot(customer);
    const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id });
    expect([r.status, problemOf(r).error], 'a quote 0.5 s past its guarantee must be refused').toEqual([422, ERROR.quoteExpired]);
    await expectNoFinancialChange(customer, before, 'sending on an expired quote');
  });

  test(
    'expiry is exact to the millisecond: a conversion is accepted at 59.0 s and refused from 60.001 s on',
    { tag: ['@money'] },
    async ({ tideway, evidence }) => {
      const opening = money('500.00', 'USD');
      const send = money('10.00', 'USD');
      const c = await tideway.newCustomer({ balances: [opening] });
      // The age of each quote when it is converted: just inside the TTL, 1 ms past it, then further past it.
      const ages = [
        QUOTE_TTL_MS - JUST_PAST_MS,
        QUOTE_TTL_MS + 1,
        QUOTE_TTL_MS + 1 + JUST_PAST_MS / 2,
        QUOTE_TTL_MS + 1 + JUST_PAST_MS / 2 + 10 * JUST_PAST_MS,
      ];
      const quotes = await Promise.all(ages.map(() => c.quotes.create(send, 'PHP')));
      const outcomes: string[] = [];
      let elapsed = 0;
      for (let i = 0; i < ages.length; i++) {
        await c.sandbox.advanceClock(ages[i] - elapsed);
        elapsed = ages[i];
        const r = await c.conversions.createRaw({ quoteId: quotes[i].id, sourceAmount: quotes[i].sourceAmount });
        outcomes.push(`${elapsed} ms: ${r.status} ${r.ok ? 'converted' : problemOf(r).error}`);
      }
      expect(outcomes, 'each quote converted at its age on the account clock').toEqual(
        ages.map(age => (age <= QUOTE_TTL_MS ? `${age} ms: 201 converted` : `${age} ms: 422 ${ERROR.quoteExpired}`)),
      );
      expectAmounts(evidence, 'only the honoured quote moved money', [
        ['USD balance', opening.minus(expectedQuote(send, 'PHP').debit), (await c.balances.available('USD')).minor],
      ]);
    },
  );

  test('a quote is used once: a second conversion or a transfer on it is refused with nothing charged', async ({ customer }) => {
    const { quote, recipient } = await prepare(customer);
    expect((await customer.conversions.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount })).status).toBe(201);
    expect((await customer.quotes.get(quote.id)).status).toBe('USED');
    const before = await snapshot(customer);
    const again = await customer.conversions.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount });
    const transfer = await customer.transfers.sendRaw({ quote, recipientId: recipient.id });
    expect([again.status, problemOf(again).error, transfer.status, problemOf(transfer).error]).toEqual([
      409,
      ERROR.quoteAlreadyUsed,
      409,
      ERROR.quoteAlreadyUsed,
    ]);
    await expectNoFinancialChange(customer, before, 'reusing a quote');
  });

  test('a quote belongs to the account that asked for it', async ({ tideway, customer }) => {
    const { quote } = await prepare(customer);
    const other = await tideway.newCustomer();
    const r = await other.quotes.getRaw(quote.id);
    const use = await other.conversions.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount });
    expect([r.status, use.status]).toEqual([404, 404]);
  });
});

test.describe('funding fees and requoting', () => {
  test('a card funding fee is its own fee line, half-up, and part of the total', { tag: ['@money'] }, async ({ tideway, evidence }) => {
    const c = await tideway.newCustomer({ settings: { fundingFeeBps: { CARD: CARD_FEE_EXAMPLE_BPS } } });
    for (const ex of FUNDING_FEE_EXAMPLES) {
      const q = await c.quotes.create(Money.ofMinor(ex.send, 'USD'), 'PHP', 'CARD');
      expect(q.fundingMethod).toBe('CARD');
      expectQuoteMatches(evidence, q, expectedQuote(Money.ofMinor(ex.send, 'USD'), 'PHP', { fundingBps: CARD_FEE_EXAMPLE_BPS }), `card quote ${ex.why}`);
      expect(q.sourceDebit).toBe(ex.pays);
    }
    const balanceQuote = await c.quotes.create(defaultSend(), 'PHP', 'BALANCE');
    expectQuoteMatches(evidence, balanceQuote, expectedQuote(defaultSend(), 'PHP'), 'balance quote carries no card fee');
  });

  test(
    'when the funding fee changes after quoting, the payment is refused until the customer sees a new quote',
    { tag: ['@money'] },
    async ({ tideway, evidence }) => {
      const NEW_CARD_FEE_BPS = 200; // 2.00 %: any card fee other than the one quoted
      const c = await tideway.newCustomer();
      const { quote, recipient, paymentMethodId } = await prepare(c, { funding: 'CARD' });
      (await c.sandbox.settings({ fundingFeeBps: { CARD: NEW_CARD_FEE_BPS } })).expect(200, 'card fee changes to 2.00 %');
      const before = await snapshot(c);
      const stale = await c.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
      expect([stale.status, problemOf(stale).error]).toEqual([422, ERROR.requoteRequired]);
      await expectNoFinancialChange(c, before, 'paying a quote priced before the fee changed');

      const expected = expectedQuote(defaultSend(), 'PHP', { fundingBps: NEW_CARD_FEE_BPS });
      const requote = await c.quotes.create(defaultSend(), 'PHP', 'CARD');
      expectQuoteMatches(evidence, requote, expected, 'requote at 2.00 %');
      const t = await c.transfers.send({ quote: requote, recipientId: recipient.id, funding: 'CARD', paymentMethodId });
      expectAmounts(evidence, 'card charged the requoted total', [['total paid', expected.debit, t.sourceDebit]]);
    },
  );

  test('a quote priced for one funding method cannot be paid with a method that costs more', async ({ tideway }) => {
    const c = await tideway.newCustomer({ settings: { fundingFeeBps: { CARD: CARD_FEE_EXAMPLE_BPS } } });
    const { quote, recipient } = await prepare(c, { funding: 'BALANCE' });
    const card = await c.cards.saveCard(cards.build());
    const r = await c.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId: card.id });
    expect([r.status, problemOf(r).error]).toEqual([422, ERROR.requoteRequired]);
  });
});

test(
  "TW-102: a transfer's fee breakdown names the funding method actually used",
  { tag: ['@money', '@known-defect', DEFECTS.tag('TW-102')] },
  async ({ customer }) => {
    const { quote, recipient } = await prepare(customer, { funding: 'BALANCE' }); // priced for BALANCE
    const paymentMethodId = await ensureCard(customer, 'approved');
    const t = (await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId })).expect(
      202,
      'paid by CARD: accepted, both fees are 0 bps',
    );
    const fundingLine = t.feeBreakdown.find(f => f.type === 'FUNDING_FEE');
    await knownDefect('TW-102', /fee breakdown says/, async () => {
      expect(fundingLine?.fundingMethod, `paid by ${t.fundingSource.type} but the fee breakdown says ${fundingLine?.fundingMethod}`).toBe(t.fundingSource.type);
    });
  },
);
