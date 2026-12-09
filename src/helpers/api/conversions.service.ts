import { ApiService } from '../../lib/http/api-service';
import { idempotencyHeader, newIdempotencyKey } from './idempotency';
import type { Conversion, Quote } from '../../utils/types';

/** POST /v1/fx/conversions and their reversal: moving money between the customer's own currency balances. */
export class ConversionsService extends ApiService {
  /** `key: null` sends no Idempotency-Key header, for the test that the product requires one. */
  createRaw(body: unknown, key: string | null = newIdempotencyKey()) {
    return this.request<Conversion>('POST', '/v1/fx/conversions', { body, headers: idempotencyHeader(key) });
  }
  async create(quote: Pick<Quote, 'id' | 'sourceAmount'>, key?: string): Promise<Conversion> {
    return (await this.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount }, key)).expect(201, `convert with quote ${quote.id}`);
  }
  reverseRaw(conversionId: string, key: string | null = newIdempotencyKey()) {
    return this.request<Conversion>('POST', `/v1/fx/conversions/${conversionId}/reversal`, { headers: idempotencyHeader(key) });
  }
  async reverse(conversionId: string, key?: string): Promise<Conversion> {
    return (await this.reverseRaw(conversionId, key)).expect(201, `reverse conversion ${conversionId}`);
  }
}
