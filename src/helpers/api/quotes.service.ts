import { ApiService } from '../../lib/http/api-service';
import { Money } from '../../utils/money/money';
import type { FundingMethod } from '../../utils/constants/product';
import type { Quote } from '../../utils/types';

/** POST /v1/fx/quotes, GET /v1/fx/quotes/{id}: a guaranteed price for a send amount. */
export class QuotesService extends ApiService {
  createRaw(body: unknown) {
    return this.request<Quote>('POST', '/v1/fx/quotes', { body });
  }
  async create(source: Money, to: string, fundingMethod?: FundingMethod): Promise<Quote> {
    const res = await this.createRaw({ from: source.currency, to, sourceAmount: source.toMinorString(), ...(fundingMethod ? { fundingMethod } : {}) });
    return res.expect(201, `quote ${source.format()} -> ${to}`);
  }
  getRaw(id: string) {
    return this.request<Quote>('GET', `/v1/fx/quotes/${id}`);
  }
  async get(id: string): Promise<Quote> {
    return (await this.getRaw(id)).expect(200, `read quote ${id}`);
  }
}
