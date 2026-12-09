/** Vocabulary of the product under test: the closed sets of values its API speaks. */
export type PayoutRail = 'BANK' | 'WALLET' | 'CASH_PICKUP';
export type FundingMethod = 'BALANCE' | 'CARD' | 'BANK_TRANSFER';
export type TransferStatus =
  | 'AWAITING_AUTHENTICATION'
  | 'AWAITING_FUNDS'
  | 'PROCESSING'
  | 'UNDER_REVIEW'
  | 'SENT_TO_PARTNER'
  | 'FAILED'
  | 'DELIVERED'
  | 'REFUNDED'
  | 'CANCELLED'
  | 'EXPIRED';

export const MIN = 60_000;
export const HOUR = 3_600_000;
/** One day in milliseconds. */
export const DAY = 24 * HOUR;

/** The partner webhook's replay window. Contract: X-Signature-Timestamp "Refused if more than 5 minutes from now". */
export const WEBHOOK_TOLERANCE_MS = 5 * MIN;

/** Recipient name length. Contract: RecipientInput.name minLength 2, maxLength 70. */
export const RECIPIENT_NAME_MIN_LENGTH = 2;
export const RECIPIENT_NAME_MAX_LENGTH = 70;
/** Transfer reference. Contract: TransferInput.reference maxLength 35, pattern ^[A-Za-z0-9 .,/-]*$. */
export const REFERENCE_MAX_LENGTH = 35;
export const REFERENCE_PATTERN = /^[A-Za-z0-9 .,/-]*$/;

/**
 * Failed card saves one account makes in a row in the card-testing test. Not from the contract (it names no limit): card
 * networks expect a merchant to throttle repeated failed card attempts well below this many. Tests: api/http-protocol.spec.ts (TW-112).
 */
export const CARD_ATTEMPT_BURST = 20;
