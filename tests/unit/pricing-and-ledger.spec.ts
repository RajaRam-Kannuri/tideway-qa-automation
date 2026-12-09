import { test, expect } from '@tideway/fixtures';
import { Money, PRICING_POLICY, conversionPostings, expectBalancedPerCurrency, expectPostings, expectedQuote, money, type LedgerEntry } from '@tideway/testkit';

// The Tideway-specific checks from the original money-rounding suite: properties of the published pricing policy, and
// the ledger verifier catching the ledger mistakes it exists to catch. Generic Money and rounding behaviour is tested
// by the core's own suite. No product needed.

test.describe('money cannot be created by rounding under the published pricing', () => {
  for (const [pair, rate] of Object.entries(PRICING_POLICY.rates)) {
    const [from, to] = pair.split('>');

    test(
      `${from} to ${to} at ${rate}: no amount up to 2,000 minor units delivers more than the exact value of what the customer paid`,
      { tag: ['@money'] },
      () => {
        const created: string[] = [];
        for (let minor = 1; minor <= 2000; minor++) {
          const q = expectedQuote(Money.ofMinor(minor, from), to);
          const paidValue = q.debit.convert(to, rate, 'DOWN');
          if (q.target.minor > paidValue.minor)
            created.push(`${q.source.format()} pays ${q.debit.format()}, worth ${paidValue.format()}, gets ${q.target.format()}`);
        }
        // Splitting a payment into many 1-unit conversions could otherwise harvest the rounding (salami slicing).
        expect(created, 'the fee must always outweigh the rounding gain').toEqual([]);
      },
    );
  }
});

test.describe('the ledger verifier', () => {
  const account = 'customer:unit-test-account';
  const quote = expectedQuote(money('100.00', 'USD'), 'PHP');
  const movement = {
    accountId: 'unit-test-account',
    source: quote.source.minor,
    fee: quote.totalFee.minor,
    debit: quote.debit.minor,
    sourceCurrency: 'USD',
    target: quote.target.minor,
    targetCurrency: 'PHP',
  };
  const entry = (acc: string, direction: LedgerEntry['direction'], amount: Money): LedgerEntry => ({
    account: acc,
    direction,
    amount: amount.toMinorString(),
    currency: amount.currency,
    reference: 'conv_unit',
  });
  const good: LedgerEntry[] = [
    entry(account, 'DEBIT', money('100.50', 'USD')),
    entry('fx_position', 'CREDIT', money('100.00', 'USD')),
    entry('fee_revenue', 'CREDIT', money('0.50', 'USD')),
    entry('fx_position', 'DEBIT', money('5643.21', 'PHP')),
    entry(account, 'CREDIT', money('5643.21', 'PHP')),
  ];

  test('accepts the five postings of a correct conversion', { tag: ['@money'] }, ({ evidence }) => {
    expectBalancedPerCurrency(good, 'a correct conversion');
    expectPostings(evidence, good, conversionPostings(movement), 'a correct conversion');
  });

  test('catches a ledger that is one cent out', { tag: ['@money'] }, () => {
    const bad = good.map(x => (x.account === 'fee_revenue' ? entry('fee_revenue', 'CREDIT', money('0.49', 'USD')) : x));
    expect(() => expectBalancedPerCurrency(bad, 'one cent out')).toThrow(/debits must equal credits/);
  });

  test('catches a customer credited one centavo too much', { tag: ['@money'] }, ({ evidence }) => {
    const bad = good.map(x => (x.currency === 'PHP' ? entry(x.account, x.direction, money('5643.22', 'PHP')) : x));
    expect(() => expectPostings(evidence, bad, conversionPostings(movement), 'one centavo over')).toThrow(/ledger postings differ/);
  });

  test('catches a fee booked twice, even though the ledger still balances', { tag: ['@money'] }, ({ evidence }) => {
    const bad = [...good, entry(account, 'DEBIT', money('0.50', 'USD')), entry('fee_revenue', 'CREDIT', money('0.50', 'USD'))];
    expectBalancedPerCurrency(bad, 'fee booked twice');
    expect(() => expectPostings(evidence, bad, conversionPostings(movement), 'fee booked twice')).toThrow(/ledger postings differ/);
  });
});
