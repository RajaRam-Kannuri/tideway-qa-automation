/** The transfer state machine as the product documents it: every allowed move; anything not listed must be refused. */

import type { TransferStatus } from './product';
import type { Settings } from '../types';

export const TRANSITIONS: Record<TransferStatus, TransferStatus[]> = {
  AWAITING_AUTHENTICATION: ['PROCESSING', 'CANCELLED', 'EXPIRED'],
  AWAITING_FUNDS: ['PROCESSING', 'CANCELLED', 'EXPIRED'],
  PROCESSING: ['UNDER_REVIEW', 'SENT_TO_PARTNER', 'REFUNDED'],
  UNDER_REVIEW: ['SENT_TO_PARTNER', 'REFUNDED'],
  SENT_TO_PARTNER: ['DELIVERED', 'FAILED'],
  FAILED: ['REFUNDED'],
  DELIVERED: [],
  REFUNDED: [],
  CANCELLED: [],
  EXPIRED: [],
};
export const TERMINAL: TransferStatus[] = ['DELIVERED', 'REFUNDED', 'CANCELLED', 'EXPIRED'];

/** The simulated third-party events, and the one state each is valid in. */
export const SIMULATED_EVENTS = {
  funds_received: 'AWAITING_FUNDS',
  funds_returned: 'AWAITING_FUNDS',
  review_approved: 'UNDER_REVIEW',
  review_rejected: 'UNDER_REVIEW',
  dispatch: 'PROCESSING',
  payout_completed: 'SENT_TO_PARTNER',
  payout_failed: 'SENT_TO_PARTNER',
} as const;
export type SimulatedEvent = keyof typeof SIMULATED_EVENTS;

/** The partner's webhook event types. Contract: components.schemas.PayoutEvent.type. */
export const PAYOUT_EVENTS = { completed: 'payout.completed', failed: 'payout.failed' } as const;
export type PayoutEvent = (typeof PAYOUT_EVENTS)[keyof typeof PAYOUT_EVENTS];

/**
 * Transfer.failureReason values (a free string in the contract; the set is pinned by the tests). The partner sends
 * the first two as the `reason` of a payout.failed event; the product sets the others itself.
 */
export const FAILURE_REASONS = {
  recipientAccountClosed: 'RECIPIENT_ACCOUNT_CLOSED', // tests: partner payout.failed reason, echoed as failureReason
  walletInactive: 'WALLET_INACTIVE', // tests: partner payout.failed reason (cards.spec.ts)
  fundingReturned: 'FUNDING_RETURNED', // tests: bank transfer returned before it was paid (transfer-lifecycle.spec.ts)
  authenticationFailed: 'AUTHENTICATION_FAILED', // tests: 3-D Secure attempts used up (cards.spec.ts)
} as const;
export type FailureReason = (typeof FAILURE_REASONS)[keyof typeof FAILURE_REASONS];

/** Transfer.refundReason values. Contract: components.schemas.Transfer.refundReason enum. */
export const REFUND_REASONS = {
  payoutFailed: 'PAYOUT_FAILED',
  reviewRejected: 'REVIEW_REJECTED',
  cancelledBySender: 'CANCELLED_BY_SENDER',
} as const;
export type RefundReason = (typeof REFUND_REASONS)[keyof typeof REFUND_REASONS];

/**
 * Transfer.timeline[].status values. The contract types it as a free string; this set is what the tests observe.
 * Some share a name with a TransferStatus (SENT_TO_PARTNER, DELIVERED, ...): a timeline entry records the move.
 */
export const TIMELINE_EVENTS = {
  authenticationRequired: 'AUTHENTICATION_REQUIRED', // tests: cards.spec.ts
  authenticated: 'AUTHENTICATED', // tests: cards.spec.ts
  authenticationFailed: 'AUTHENTICATION_FAILED', // tests: cards.spec.ts
  awaitingFunds: 'AWAITING_FUNDS', // tests: transfer-lifecycle.spec.ts
  fundsReceived: 'FUNDS_RECEIVED', // tests: transfer-lifecycle.spec.ts
  fundingFailed: 'FUNDING_FAILED', // tests: transfer-lifecycle.spec.ts
  paymentTaken: 'PAYMENT_TAKEN', // tests
  converted: 'CONVERTED', // tests
  underReview: 'UNDER_REVIEW', // tests: transfer-lifecycle.spec.ts
  reviewCleared: 'REVIEW_CLEARED', // tests: transfer-lifecycle.spec.ts
  sentToPartner: 'SENT_TO_PARTNER', // tests
  readyForPickup: 'READY_FOR_PICKUP', // tests: cash pickup (transfer-lifecycle.spec.ts)
  delivered: 'DELIVERED', // tests
  cancellationRequested: 'CANCELLATION_REQUESTED', // tests: transfer-lifecycle.spec.ts
  cancelled: 'CANCELLED', // tests
  refunded: 'REFUNDED', // tests
} as const;
export type TimelineStatus = (typeof TIMELINE_EVENTS)[keyof typeof TIMELINE_EVENTS];

/** Transfer.authentication.flow and .result. Contract: components.schemas.Transfer.authentication enums. */
export const AUTH_FLOW = { notRequested: 'NOT_REQUESTED', frictionless: 'FRICTIONLESS', challenge: 'CHALLENGE' } as const;
export const AUTH_RESULT = { authenticated: 'AUTHENTICATED', pending: 'PENDING', failed: 'FAILED' } as const;

/** A cash pickup reference: "PU-" and nine digits. Tests: transfer-lifecycle.spec.ts (the contract types it as a string). */
export const PICKUP_REFERENCE_PATTERN = /^PU-\d{9}$/;

/** How the sandbox partner answers. Contract: POST /v1/test-data/settings summary (auto, auto-fail, manual). */
export const PAYOUT_MODE = { auto: 'auto', autoFail: 'auto-fail', manual: 'manual' } as const satisfies Record<string, NonNullable<Settings['payoutMode']>>;

/** Settings every new test account gets: the test plays the partner itself. Test data (tideway.api.ts, ui.fixture.ts). */
export const DEFAULT_ACCOUNT_SETTINGS: Readonly<Settings> = { payoutMode: PAYOUT_MODE.manual };
