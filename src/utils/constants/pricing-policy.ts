import type { Rounding } from '../money/rounding';

/**
 * Tideway's published pricing rules, pinned as the specification the product is checked against.
 * Source: product documentation and GET /v1/fx/rates on the release under test (2 Dec 2026).
 * A test asserts the product still publishes these, so a price change is never silent.
 */
export const PRICING_POLICY = {
  conversionRounding: 'HALF_EVEN' as Rounding, // converted amount, to the receive currency's minor unit
  transferFeeBps: 50, // 0.50 % of the send amount
  feeRounding: 'HALF_UP' as Rounding,
  feeFloorMinor: { USD: 10, EUR: 10, PHP: 500, INR: 800, JPY: 15, KWD: 30 } as Record<string, number>,
  feeCapMinor: { USD: 2500, EUR: 2500, PHP: 140000, INR: 200000, JPY: 375000, KWD: 7500 } as Record<string, number>,
  maxSendMajor: 1_000_000,
  quoteTtlMs: 60_000,
  /** Fixed-rate mode. Global setup refuses to run against live rates, which would make every exact amount fail. */
  rates: {
    'USD>PHP': '56.4321',
    'USD>JPY': '150.5',
    'JPY>USD': '0.0066445',
    'USD>KWD': '0.30755',
    'KWD>USD': '3.2515',
    'EUR>USD': '1.0837',
    'USD>EUR': '0.9228',
    'USD>INR': '83.4275',
    'INR>USD': '0.0119865',
    'USD>GBP': '0.7895',
  } as Record<string, string>,
  /** Transfers at or above this are held for review (policy mode). */
  reviewThresholdMinor: { USD: 300000 } as Record<string, number>,
};
