import type { FundingMethod } from '../../utils/constants/product';
import { balanceFunding } from './balance.strategy';
import { bankTransferFunding } from './bank-transfer.strategy';
import { cardFunding } from './card.strategy';
import type { FundingStrategy } from './funding-strategy';

export * from './funding-strategy';

/** Every funding method the product supports. Table-driven tests iterate over this list. */
export const FUNDING_STRATEGIES: readonly FundingStrategy[] = [balanceFunding, cardFunding, bankTransferFunding];

export function fundingStrategy(method: FundingMethod): FundingStrategy {
  const s = FUNDING_STRATEGIES.find(f => f.method === method);
  if (!s) throw new Error(`No funding strategy registered for ${method}`);
  return s;
}
