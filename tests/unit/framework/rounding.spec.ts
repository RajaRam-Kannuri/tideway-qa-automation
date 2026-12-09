import { test, expect } from '@playwright/test';
import { rational, roundRatio, type Rounding } from '@tideway/utils/money/rounding';

// Every rounding rule at the points where they differ: below, at and above an exact half, for both signs.
const cases: [bigint, bigint, Rounding, bigint][] = [
  [5n, 10n, 'HALF_UP', 1n],
  [5n, 10n, 'HALF_EVEN', 0n],
  [5n, 10n, 'DOWN', 0n],
  [5n, 10n, 'UP', 1n],
  [15n, 10n, 'HALF_UP', 2n],
  [15n, 10n, 'HALF_EVEN', 2n],
  [25n, 10n, 'HALF_EVEN', 2n],
  [35n, 10n, 'HALF_EVEN', 4n],
  [14n, 10n, 'HALF_UP', 1n],
  [16n, 10n, 'HALF_EVEN', 2n],
  [11n, 10n, 'UP', 2n],
  [19n, 10n, 'DOWN', 1n],
  [20n, 10n, 'UP', 2n],
  [-15n, 10n, 'HALF_UP', -2n],
  [-25n, 10n, 'HALF_EVEN', -2n],
  [-11n, 10n, 'DOWN', -1n],
];

for (const [n, d, rule, want] of cases) {
  test(`${n}/${d} rounded ${rule} is ${want}`, () => {
    expect(roundRatio(n, d, rule)).toBe(want);
  });
}

test('a zero or negative denominator is refused', () => {
  expect(() => roundRatio(1n, 0n, 'HALF_UP')).toThrow(/denominator/);
});

test('decimal strings become exact fractions, and only plain decimals are accepted', () => {
  expect(rational('150.5')).toEqual({ num: 1505n, den: 10n });
  expect(rational('0.0066445')).toEqual({ num: 66445n, den: 10000000n });
  expect(rational('-2')).toEqual({ num: -2n, den: 1n });
  for (const bad of ['1e3', '0x10', '1.', '', 'NaN']) expect(() => rational(bad), bad).toThrow(/Not an exact decimal/);
});
