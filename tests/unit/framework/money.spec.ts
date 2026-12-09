import { test } from '@playwright/test';
import { expect } from '@tideway/lib/matchers';
import { Money, money, sum } from '@tideway/utils/money/money';
import { registerCurrency } from '@tideway/utils/money/currencies';

// The money type is the foundation of every amount assertion, so it is tested on its own. No product needed.

test.describe('parsing', () => {
  test('exact arithmetic where floating point fails', () => {
    expect(0.1 + 0.2).not.toBe(0.3); // the reason this type exists
    expect(money('0.10', 'USD').plus(money('0.20', 'USD')).equals(money('0.30', 'USD'))).toBe(true);
  });

  test('refuses more decimals than the currency has: a test must never round its own input', () => {
    expect(() => money('100.005', 'USD')).toThrow(/USD has 2 decimals/);
    expect(() => money('100.5', 'JPY')).toThrow(/JPY has 0 decimals/);
    expect(money('1.234', 'KWD').minor).toBe(1234n);
    expect(money('1,000,000.00', 'USD').minor).toBe(100000000n);
  });

  test('refuses an amount on the wire that is not a string of minor units', () => {
    expect(() => Money.fromApi(100.5, 'USD')).toThrow(/string of minor units/);
    expect(() => Money.fromApi(10050, 'USD')).toThrow(/string of minor units/);
    expect(() => Money.fromApi('100.50', 'USD')).toThrow(/string of minor units/);
    expect(Money.fromApi('10050', 'USD').format()).toBe('100.50 USD');
  });

  test('refuses a currency it has no minor-unit rule for, until one is registered', () => {
    expect(() => money('1.00', 'XTS')).toThrow(/No minor-unit rule for currency XTS/);
    registerCurrency('XTS', 2);
    expect(money('1.00', 'XTS').minor).toBe(100n);
  });
});

test.describe('formatting', () => {
  const cases: [Money, string][] = [
    [money('5643.21', 'PHP'), '5,643.21 PHP'],
    [money('0.01', 'USD'), '0.01 USD'],
    [money('150', 'JPY'), '150 JPY'],
    [money('30.755', 'KWD'), '30.755 KWD'],
    [money('-100.50', 'USD'), '-100.50 USD'],
    [Money.zero('EUR'), '0.00 EUR'],
  ];
  for (const [m, text] of cases) {
    test(`${m.toMinorString()} ${m.currency} reads "${text}"`, () => {
      expect(m.format()).toBe(text);
      expect(String(m)).toBe(text);
    });
  }
});

test.describe('arithmetic', () => {
  test('never mixes currencies', () => {
    expect(() => money('1.00', 'USD').plus(money('1.00', 'EUR'))).toThrow(/Currency mismatch/);
    expect(() => money('1.00', 'USD').compare(money('1.00', 'EUR'))).toThrow(/Currency mismatch/);
  });

  test('sums, negates and compares exactly', () => {
    expect(sum([money('0.10', 'USD'), money('0.20', 'USD'), money('0.70', 'USD')], 'USD')).toEqualMoney(money('1.00', 'USD'));
    expect(money('1.00', 'USD').negate().isNegative()).toBe(true);
    expect(money('2.00', 'USD').compare(money('1.99', 'USD'))).toBe(1);
  });

  test('basis points are rounded once, by the rule given', () => {
    expect(money('0.21', 'USD').bps(50, 'HALF_UP')).toEqualMoney(money('0.00', 'USD').plus(Money.ofMinor(0, 'USD')));
    expect(money('21.00', 'USD').bps(50, 'HALF_UP')).toEqualMoney(money('0.11', 'USD')); // 0.105 -> 0.11
    expect(money('21.00', 'USD').bps(50, 'HALF_EVEN')).toEqualMoney(money('0.10', 'USD')); // 0.105 -> 0.10
  });
});

test.describe('conversion', () => {
  test('two decimals to two decimals, exact', () => {
    expect(money('100.00', 'USD').convert('PHP', '56.4321', 'HALF_EVEN')).toEqualMoney(money('5643.21', 'PHP'));
  });

  test('zero-decimal target: the rounding rule decides the yen on an exact half', () => {
    const usd = money('1.00', 'USD');
    expect(usd.convert('JPY', '150.5', 'HALF_UP')).toEqualMoney(money('151', 'JPY'));
    expect(usd.convert('JPY', '150.5', 'HALF_EVEN')).toEqualMoney(money('150', 'JPY'));
    expect(usd.convert('JPY', '150.5', 'DOWN')).toEqualMoney(money('150', 'JPY'));
  });

  test('three-decimal target and zero-decimal source', () => {
    expect(money('100.00', 'USD').convert('KWD', '0.30755', 'HALF_EVEN')).toEqualMoney(money('30.755', 'KWD'));
    expect(money('10000', 'JPY').convert('USD', '0.0066445', 'HALF_UP')).toEqualMoney(money('66.45', 'USD'));
  });

  test('the smallest amount does not make money from nothing', () => {
    expect(money('0.01', 'USD').convert('EUR', '0.0066', 'HALF_EVEN')).toEqualMoney(money('0.00', 'EUR'));
  });

  test('a rate that is not an exact decimal is refused', () => {
    expect(() => money('1.00', 'USD').convert('EUR', '1e-3', 'HALF_EVEN')).toThrow(/Not an exact decimal/);
  });
});

test('toDecimalString gives the plain decimal a request takes: no grouping, no currency, exponent kept', () => {
  expect(Money.ofMinor(123450, 'USD').toDecimalString()).toBe('1234.50');
  expect(Money.ofMinor(1500000, 'KWD').toDecimalString()).toBe('1500.000');
  expect(Money.ofMinor(100000, 'JPY').toDecimalString()).toBe('100000');
  expect(Money.ofMinor(-5, 'USD').toDecimalString()).toBe('-0.05');
});
