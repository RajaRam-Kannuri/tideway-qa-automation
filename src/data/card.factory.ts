import { Factory } from '../lib/factory';
import { card, VALID_EXPIRY, type CardBrand, type IssuerOutcome } from '../utils/constants/cards';

/** The parts of a card request that are not about the card itself. Test data (synthetic holder; the sandbox accepts any 3-digit CVC). */
export const CARD_DEFAULTS = { cvc: '737', holderName: 'Test Sender' } as const;

export interface CardRequest {
  number: string;
  expMonth: number;
  expYear: number;
  cvc: string;
  holderName: string;
}
export interface CardVariant {
  outcome: IssuerOutcome;
  brand?: CardBrand;
}

/**
 * Valid card request bodies from the sandbox's published test cards.
 *   cards.build()                                          approved Visa
 *   cards.build({}, { variant: { outcome: 'three_d_secure' } })
 *   cards.build({ cvc: '12' })                             one invalid field
 */
export class CardFactory extends Factory<CardRequest, CardVariant> {
  protected defaults(v: CardVariant = { outcome: 'approved' }): CardRequest {
    return {
      number: card(v.outcome, v.brand).number,
      expMonth: VALID_EXPIRY.month,
      expYear: VALID_EXPIRY.year,
      cvc: CARD_DEFAULTS.cvc,
      holderName: CARD_DEFAULTS.holderName,
    };
  }
}

export const cards = new CardFactory();
