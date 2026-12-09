import { DAY, MIN } from './product';

export type IssuerOutcome =
  | 'approved'
  | 'three_ds_frictionless'
  | 'three_d_secure'
  | 'authentication_failed'
  | 'authentication_unavailable'
  | 'generic_decline'
  | 'insufficient_funds'
  | 'expired_card'
  | 'processing_error';

/** Card brands. Contract: components.schemas.PaymentMethod.brand enum. */
export type CardBrand = 'VISA' | 'MASTERCARD';

/** The simulator's published test cards and how its issuer must answer each. Synthetic: none is a real card. */
export const CARDS: { number: string; brand: CardBrand; outcome: IssuerOutcome }[] = [
  { number: '4242424242424242', brand: 'VISA', outcome: 'approved' },
  { number: '5555555555554444', brand: 'MASTERCARD', outcome: 'approved' },
  { number: '4000000000003055', brand: 'VISA', outcome: 'three_ds_frictionless' },
  { number: '4000000000003220', brand: 'VISA', outcome: 'three_d_secure' },
  { number: '4000000000003097', brand: 'VISA', outcome: 'authentication_failed' },
  { number: '4000000000003139', brand: 'VISA', outcome: 'authentication_unavailable' },
  { number: '4000000000000002', brand: 'VISA', outcome: 'generic_decline' },
  { number: '4000000000009995', brand: 'VISA', outcome: 'insufficient_funds' },
  { number: '4000000000000069', brand: 'VISA', outcome: 'expired_card' },
  { number: '4000000000000119', brand: 'VISA', outcome: 'processing_error' },
];
export const card = (outcome: IssuerOutcome, brand?: CardBrand) => {
  const c = CARDS.find(x => x.outcome === outcome && (!brand || x.brand === brand));
  if (!c) throw new Error(`No test card for ${outcome}`);
  return c;
};
export const DECLINES: { outcome: IssuerOutcome; retryable: boolean }[] = [
  { outcome: 'authentication_failed', retryable: false },
  { outcome: 'authentication_unavailable', retryable: true },
  { outcome: 'generic_decline', retryable: false },
  { outcome: 'insufficient_funds', retryable: false },
  { outcome: 'expired_card', retryable: false },
  { outcome: 'processing_error', retryable: true },
];

/** An expiry as the card form takes it: "MM/YY". UI format (tests: e2e/pay-by-card.spec.ts). */
export const expiryText = (month: number, year: number): string => `${String(month).padStart(2, '0')}/${String(year).slice(-2)}`;

/** A card expiry safely in the future whatever year the suite runs in. Test data. */
export const VALID_EXPIRY = { month: 12, year: new Date().getUTCFullYear() + 5 } as const;
export const VALID_EXPIRY_TEXT = expiryText(VALID_EXPIRY.month, VALID_EXPIRY.year);

/**
 * The sandbox's 3-D Secure rules (GET /v1/test-data/fixtures publishes the code). Two distinct wrong codes, because
 * the API tests and the browser tests each use their own.
 */
export const THREE_DS = { code: '123456', wrongCode: '000000', otherWrongCode: '999999', maxAttempts: 3, windowMs: 10 * MIN };

/** Card numbers and expiries the product must refuse. Test data (tests: api/cards.spec.ts, e2e/pay-by-card.spec.ts). */
export const INVALID_CARDS = {
  luhnFail: '4242424242424241', // the approved Visa with its check digit changed: invalid_card_number
  tooShort: '4242', // invalid_card_number
  realCard: '4111111111111111', // passes Luhn but is outside the sandbox's set: test_cards_only
  expired: { month: 1, year: 2020 }, // card_expired
  expiredText: expiryText(1, 2020), // "01/20", the same expiry as the card form takes it
} as const;

/** The last four digits, as the product shows a saved card (contract: PaymentMethod.last4). */
export const last4 = (number: string): string => number.slice(-4);

/** A card number as a person types it, in groups of four: "4242 4242 4242 4242". */
export const groupCardNumber = (number: string): string => number.replace(/(\d{4})(?=\d)/g, '$1 ');

/** How long a bank-funded transfer waits for the customer's money. */
export const BANK_TRANSFER_WINDOW_MS = DAY;
