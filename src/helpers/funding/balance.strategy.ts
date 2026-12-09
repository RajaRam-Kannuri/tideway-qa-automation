import type { FundingStrategy } from './funding-strategy';

/** Paid from the customer's own balance: taken at once, nothing to prepare or complete. */
export const balanceFunding: FundingStrategy = {
  method: 'BALANCE',
  prepare: async () => ({}),
  complete: async (_customer, transfer) => transfer,
};
