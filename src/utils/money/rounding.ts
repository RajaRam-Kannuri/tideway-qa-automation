/** Rounding of exact fractions. Everything is integer arithmetic on bigint: no floating point anywhere. */
export type Rounding = 'HALF_EVEN' | 'HALF_UP' | 'DOWN' | 'UP';

/** n / d rounded to an integer under `rule`. Works for negative n; d must be positive. */
export function roundRatio(n: bigint, d: bigint, rule: Rounding): bigint {
  if (d <= 0n) throw new Error('roundRatio: denominator must be positive');
  if (n < 0n) return -roundRatio(-n, d, rule === 'UP' ? 'UP' : rule === 'DOWN' ? 'DOWN' : rule);
  const whole = n / d;
  const rem = n % d;
  if (rem === 0n) return whole;
  switch (rule) {
    case 'DOWN':
      return whole;
    case 'UP':
      return whole + 1n;
    case 'HALF_UP':
      return rem * 2n >= d ? whole + 1n : whole;
    case 'HALF_EVEN': {
      const twice = rem * 2n;
      if (twice < d) return whole;
      if (twice > d) return whole + 1n;
      return whole % 2n === 0n ? whole : whole + 1n;
    }
  }
}

/** A decimal string as an exact fraction: "150.5" -> 1505/10. Refuses exponents and anything that is not a plain decimal. */
export function rational(decimal: string): { num: bigint; den: bigint } {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal.trim());
  if (!m) throw new Error(`Not an exact decimal: "${decimal}"`);
  const frac = m[3] ?? '';
  const num = BigInt(m[2] + frac) * (m[1] ? -1n : 1n);
  return { num, den: 10n ** BigInt(frac.length) };
}
