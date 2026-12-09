import { problemOf } from './problem';
import type { Recipient } from '../utils/types';
import type { TidewayCustomer } from './api/tideway.api';
import { rail } from '../utils/constants/corridors';
import type { IssuerOutcome } from '../utils/constants/cards';
import { cards } from '../data/card.factory';
import { recipients } from '../data/recipient.factory';
import { ERROR } from '../utils/constants/errors';

/**
 * Get-or-create setup steps. The product rightly refuses duplicates, and a test may prepare several transfers on one
 * account, so setup asks for "a recipient on this rail" rather than "a new recipient".
 */
export async function ensureRecipient(c: TidewayCustomer, railKey: string): Promise<Recipient> {
  const res = await c.recipients.createRaw(recipients.build({}, { variant: rail(railKey) }));
  if (res.status === 409 && problemOf(res).error === ERROR.recipientExists) {
    const id = problemOf(res).detail?.id as string;
    return (await c.recipients.list()).find(r => r.id === id)!;
  }
  return res.expect(201, `add ${railKey} recipient`);
}

export async function ensureCard(c: TidewayCustomer, outcome: IssuerOutcome): Promise<string> {
  const res = await c.cards.saveCardRaw(cards.build({}, { variant: { outcome } }));
  if (res.status === 409 && problemOf(res).error === ERROR.cardExists) return problemOf(res).detail?.id as string;
  return res.expect(201, `save ${outcome} test card`).id;
}
