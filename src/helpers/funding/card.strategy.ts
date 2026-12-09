import { THREE_DS } from '../../utils/constants/cards';
import { ensureCard } from '../setup.helper';
import type { FundingStrategy } from './funding-strategy';

/** Paid by a saved card. A card that the issuer challenges is authenticated with the sandbox's correct code. */
export const cardFunding: FundingStrategy = {
  method: 'CARD',
  prepare: async (customer, opts) => ({ paymentMethodId: await ensureCard(customer, opts.card ?? 'approved') }),
  complete: async (customer, transfer) =>
    transfer.status === 'AWAITING_AUTHENTICATION' ? customer.transfers.authenticate(transfer.id, THREE_DS.code) : transfer,
};
