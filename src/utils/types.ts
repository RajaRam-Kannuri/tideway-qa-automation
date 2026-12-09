import type { FundingMethod, PayoutRail, TransferStatus } from './constants/product';

/**
 * Tideway's resources as the tests read them, typed from the published contract.
 * Amounts are minor-unit strings, exactly as the API sends them. */
/** A line of a quote's fee breakdown. Contract: Quote.feeBreakdown[].type. */
export type FeeType = 'TRANSFER_FEE' | 'FUNDING_FEE';

/** What the customer must do next on a transfer. Contract: Transfer.nextAction (three_d_secure, send_bank_transfer). */
export type NextAction = 'three_d_secure' | 'send_bank_transfer';

export interface Quote {
  id: string;
  status: 'QUOTED' | 'USED' | 'EXPIRED';
  from: string;
  to: string;
  rate: string;
  rateType: string;
  sourceAmount: string;
  sourceDebit: string;
  targetCredit: string;
  fundingMethod: FundingMethod;
  fee: { amount: string; currency: string };
  feeBreakdown: { type: FeeType; amount: string; currency: string; fundingMethod?: FundingMethod }[];
  expiresAt: string;
}
export interface Recipient {
  id: string;
  name: string;
  method: PayoutRail;
  currency: string;
  country: string;
  corridorId: string;
  accountMasked: string;
}
export interface Card {
  id: string;
  type: 'CARD';
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}
export interface TimelineEvent {
  status: string;
  at: string;
  detail?: Record<string, any>;
}
export interface Transfer {
  id: string;
  status: TransferStatus;
  createdAt: string;
  updatedAt: string;
  quoteId: string;
  rate: string;
  sourceAmount: string;
  sourceDebit: string;
  sourceCurrency: string;
  targetAmount: string;
  targetCurrency: string;
  fee: { amount: string; currency: string };
  feeBreakdown: Quote['feeBreakdown'];
  recipient: { id: string; name: string; method: string; country: string; accountMasked: string };
  payoutMethod: PayoutRail;
  reference: string | null;
  payoutId: string | null;
  timeline: TimelineEvent[];
  fundingSource: { type: FundingMethod; paymentMethodId?: string; brand?: string; last4?: string; bankReference?: string };
  expectedAvailability: { label: string; expectedBy?: string };
  statusInfo: { terminal: boolean; cancellable: boolean; overdue: boolean };
  authentication?: { flow: string; result: string };
  /** Present while the transfer waits on the customer; `type` says what for, the other fields depend on it. */
  nextAction?: { type: NextAction; [field: string]: any };
  pickupReference?: string;
  failureReason?: string;
  refundedAmount?: string;
  refundedTo?: FundingMethod;
  refundReason?: string;
  investigation?: { caseId: string; status: string; openedAt: string };
}
export interface Conversion {
  id: string;
  status: string;
  quoteId: string;
  rate: string;
  sourceDebit: string;
  sourceCurrency: string;
  targetCredit: string;
  targetCurrency: string;
  fee: { amount: string; currency: string };
}
export interface LedgerEntry {
  account: string;
  currency: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: string;
  reference: string;
}
export interface Reconciliation {
  balanced: boolean;
  currencies: { currency: string; debits: string; credits: string; balanced: boolean }[];
  accounts: { account: string; currency: string; net: string }[];
}
export interface Settings {
  payoutMode?: 'auto' | 'auto-fail' | 'manual';
  fundingMode?: 'auto' | 'auto-fail' | 'manual';
  dispatchMode?: 'instant' | 'hold';
  reviewMode?: 'policy' | 'always' | 'never';
  fundingFeeBps?: Partial<Record<FundingMethod, number>>;
}

/** Tideway's error envelope. Optional fields appear only on the errors that carry them. */
export interface Problem {
  error: string;
  message?: string;
  field?: string;
  declineCode?: string;
  attemptsLeft?: number;
  retryable?: boolean;
  detail?: any;
  [extra: string]: unknown;
}
