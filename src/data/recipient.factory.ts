import { Factory } from '../lib/factory';
import { rail, type RailTestData } from '../utils/constants/corridors';
import type { PayoutRail } from '../utils/constants/product';

export interface RecipientRequest {
  name: string;
  method: PayoutRail;
  currency: string;
  country: string;
  [field: string]: unknown;
}

/**
 * Valid recipient request bodies, one rail at a time.
 *   recipients.build()                                       PH bank recipient
 *   recipients.build({}, { variant: rail('GB/BANK') })       another rail
 *   recipients.build({ [bad.field]: bad.value }, { variant }) one invalid field
 *   recipients.build({}, { variant, without: ['iban'] })     a field missing
 *   recipients.typed(rail('FR/BANK'))                        fields as a person types them (spaces, dashes, case)
 */
export class RecipientFactory extends Factory<RecipientRequest, RailTestData> {
  protected defaults(r: RailTestData = rail('PH/BANK')): RecipientRequest {
    return { name: 'Maria Santos', method: r.rail, currency: r.currency, country: r.country, ...r.fields };
  }
  typed(r: RailTestData, overrides: Partial<RecipientRequest> = {}): RecipientRequest {
    return this.build({ ...r.typed, ...overrides }, { variant: r });
  }
}

export const recipients = new RecipientFactory();
