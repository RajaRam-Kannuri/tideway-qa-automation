import { expect } from '@playwright/test';
import type { FundingStrategy } from './funding-strategy';
import type { NextAction } from '../../utils/types';

/**
 * Paid by the customer's own bank transfer. Asserts the precondition (nothing booked; the transfer waits for exactly
 * the quoted total under its own reference), then plays the sender's bank: the money arrives.
 */
export const bankTransferFunding: FundingStrategy = {
  method: 'BANK_TRANSFER',
  prepare: async () => ({}),
  complete: async (customer, t, expected) => {
    expect([t.status, t.nextAction], 'a bank-funded transfer waits for the quoted total under its own reference').toEqual([
      'AWAITING_FUNDS',
      {
        type: 'send_bank_transfer' satisfies NextAction,
        reference: t.fundingSource.bankReference,
        amount: expected.debit.toMinorString(),
        currency: expected.debit.currency,
        payBy: expect.any(String),
      },
    ]);
    expect(await customer.ledger.entries(t.id), 'nothing is booked before the bank transfer arrives').toEqual([]);
    return (await customer.sandbox.simulate(t.id, 'funds_received')).expect(200, 'the bank transfer arrives');
  },
};
