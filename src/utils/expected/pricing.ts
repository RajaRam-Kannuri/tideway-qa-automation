import { Money } from '../money/money';
import { PRICING_POLICY } from '../constants/pricing-policy';

/**
 * The independent pricing oracle: expected quote amounts from the published rules, in exact rational arithmetic
 * (core Money: bigint minor units, one rounding per step). It shares no code with the product. Hand-computed literal
 * tables (worked-examples.ts) and the Python reference (scripts/golden.py) check this oracle in turn.
 */
export interface ExpectedQuote {
  source: Money;
  target: Money;
  transferFee: Money;
  fundingFee: Money;
  totalFee: Money;
  debit: Money;
}

export function transferFee(source: Money): Money {
  let fee = source.bps(PRICING_POLICY.transferFeeBps, PRICING_POLICY.feeRounding);
  const floor = PRICING_POLICY.feeFloorMinor[source.currency];
  const cap = PRICING_POLICY.feeCapMinor[source.currency];
  if (floor !== undefined && fee.minor < BigInt(floor)) fee = Money.ofMinor(floor, source.currency);
  if (cap !== undefined && fee.minor > BigInt(cap)) fee = Money.ofMinor(cap, source.currency);
  return fee;
}

/** A funding-method fee in basis points: rounded half-up, no floor or cap (published rule for funding fees). */
export function fundingFee(source: Money, bps: number): Money {
  return source.bps(bps, PRICING_POLICY.feeRounding);
}

export function convertAmount(source: Money, to: string, rate: string): Money {
  return source.convert(to, rate, PRICING_POLICY.conversionRounding);
}

export function publishedRate(from: string, to: string): string {
  const rate = PRICING_POLICY.rates[`${from}>${to}`];
  if (!rate) throw new Error(`No published rate for ${from}>${to}`);
  return rate;
}

export function expectedQuote(source: Money, to: string, opts: { rate?: string; fundingBps?: number } = {}): ExpectedQuote {
  const rate = opts.rate ?? publishedRate(source.currency, to);
  const tf = transferFee(source);
  const ff = fundingFee(source, opts.fundingBps ?? 0);
  const totalFee = tf.plus(ff);
  return { source, target: convertAmount(source, to, rate), transferFee: tf, fundingFee: ff, totalFee, debit: source.plus(totalFee) };
}
