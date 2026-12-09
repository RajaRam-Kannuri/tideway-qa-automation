import type { TidewayCustomer } from '../api/tideway.api';
import type { Transfer } from '../../utils/types';
import type { IssuerOutcome } from '../../utils/constants/cards';
import type { ExpectedQuote } from '../../utils/expected/pricing';
import type { FundingMethod } from '../../utils/constants/product';

/**
 * How one funding method behaves, so lifecycle and refund tests can iterate over every method with one table.
 *
 * Adding a funding method (e.g. open banking): implement this interface in a new file, register it in index.ts,
 * add its ledger account to domain/oracle/postings.ts. Table-driven tests over FUNDING_STRATEGIES then cover
 * pay, complete, cancel and refund-to-source for it with no new test code.
 */
export interface FundingOptions {
  /** For CARD: which sandbox issuer behaviour the saved card has. */
  card?: IssuerOutcome;
}

export interface FundingStrategy {
  readonly method: FundingMethod;
  /** Whatever must exist before paying (a saved card). Returns the request fields it contributes. */
  prepare(customer: TidewayCustomer, opts: FundingOptions): Promise<{ paymentMethodId?: string }>;
  /** Moves a just-created transfer past funding. A no-op for methods that take the money at once. */
  complete(customer: TidewayCustomer, transfer: Transfer, expected: ExpectedQuote): Promise<Transfer>;
}
