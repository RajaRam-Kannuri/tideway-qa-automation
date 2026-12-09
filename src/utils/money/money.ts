import { exponentOf } from './currencies';
import { Rounding, rational, roundRatio } from './rounding';

/**
 * An exact amount of one currency, held as an integer count of minor units. Immutable.
 *
 *   Money.of('100.50', 'USD')      from a decimal a person would write; refuses more decimals than the currency has
 *   Money.ofMinor(10050n, 'USD')   from minor units
 *   Money.fromApi('10050', 'USD')  from an API field: a string of digits only. A JSON number is refused, because a
 *                                  float on the wire is itself a defect even when it happens to look right.
 *
 * toString() is the form a reader sees in a failure message and on the page: "1,234.50 USD".
 */
export class Money {
  private constructor(
    readonly minor: bigint,
    readonly currency: string,
  ) {}

  static of(decimal: string, currency: string): Money {
    const exp = exponentOf(currency);
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal.replace(/,/g, '').trim());
    if (!m) throw new Error(`Not an amount: "${decimal}"`);
    const frac = m[3] ?? '';
    if (frac.length > exp) throw new Error(`${currency} has ${exp} decimals; "${decimal}" has ${frac.length}. A test must never round its own input.`);
    return new Money(BigInt(m[2] + frac.padEnd(exp, '0')) * (m[1] ? -1n : 1n), currency);
  }

  static ofMinor(minor: bigint | number | string, currency: string): Money {
    exponentOf(currency);
    if (typeof minor === 'number' && !Number.isSafeInteger(minor)) throw new Error(`Minor units must be an integer, got ${minor}`);
    return new Money(BigInt(minor), currency);
  }

  static fromApi(value: unknown, currency: string): Money {
    if (typeof value !== 'string' || !/^-?\d+$/.test(value)) {
      throw new Error(`Amount on the wire must be a string of minor units, got ${JSON.stringify(value)} (${typeof value})`);
    }
    return Money.ofMinor(value, currency);
  }

  static zero(currency: string): Money {
    return Money.ofMinor(0n, currency);
  }

  get exponent(): number {
    return exponentOf(this.currency);
  }

  plus(other: Money): Money {
    this.same(other);
    return new Money(this.minor + other.minor, this.currency);
  }
  minus(other: Money): Money {
    this.same(other);
    return new Money(this.minor - other.minor, this.currency);
  }
  negate(): Money {
    return new Money(-this.minor, this.currency);
  }
  isZero(): boolean {
    return this.minor === 0n;
  }
  isNegative(): boolean {
    return this.minor < 0n;
  }
  equals(other: Money): boolean {
    return this.currency === other.currency && this.minor === other.minor;
  }
  compare(other: Money): -1 | 0 | 1 {
    this.same(other);
    return this.minor < other.minor ? -1 : this.minor > other.minor ? 1 : 0;
  }

  /** This amount times basis points (1 bp = 0.01 %), rounded once. */
  bps(basisPoints: number | bigint, rule: Rounding): Money {
    return new Money(roundRatio(this.minor * BigInt(basisPoints), 10_000n, rule), this.currency);
  }

  /** Converted at a decimal rate into another currency: one exact fraction, rounded once to the target's minor unit. */
  convert(to: string, rate: string, rule: Rounding): Money {
    const r = rational(rate);
    const n = this.minor * r.num * 10n ** BigInt(exponentOf(to));
    const d = r.den * 10n ** BigInt(this.exponent);
    return new Money(roundRatio(n, d, rule), to);
  }

  /** Minor units as the API sends them: "10050". */
  toMinorString(): string {
    return this.minor.toString();
  }

  /** The decimal amount as a request takes it, no grouping or currency: "1234.50". */
  toDecimalString(): string {
    return this.format().replace(/,/g, '').split(' ')[0];
  }

  /** "1,234.50 USD" */
  format(): string {
    const d = this.exponent;
    const neg = this.minor < 0n;
    const s = (neg ? -this.minor : this.minor).toString().padStart(d + 1, '0');
    const whole = d ? s.slice(0, -d) : s;
    return `${neg ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${d ? '.' + s.slice(-d) : ''} ${this.currency}`;
  }

  toString(): string {
    return this.format();
  }
  toJSON(): string {
    return this.format();
  }

  private same(other: Money) {
    if (other.currency !== this.currency) throw new Error(`Currency mismatch: ${this.currency} vs ${other.currency}`);
  }
}

/** Shorthand for Money.of. */
export const money = (decimal: string, currency: string): Money => Money.of(decimal, currency);

export function sum(amounts: Money[], currency: string): Money {
  return amounts.reduce((a, b) => a.plus(b), Money.zero(currency));
}
