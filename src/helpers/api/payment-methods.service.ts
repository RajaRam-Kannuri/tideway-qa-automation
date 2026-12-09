import { ApiService } from '../../lib/http/api-service';
import type { CardRequest } from '../../data/card.factory';
import type { Card } from '../../utils/types';

/** POST/GET/DELETE /v1/payment-methods: saved cards. */
export class PaymentMethodsService extends ApiService {
  saveCardRaw(body: unknown) {
    return this.request<Card>('POST', '/v1/payment-methods/cards', { body });
  }
  async saveCard(body: CardRequest): Promise<Card> {
    return (await this.saveCardRaw(body)).expect(201, 'save card');
  }
  listRaw() {
    return this.request<{ paymentMethods: Card[] }>('GET', '/v1/payment-methods');
  }
  async list(): Promise<Card[]> {
    return (await this.listRaw()).expect(200, 'list payment methods').paymentMethods;
  }
  deleteRaw(id: string) {
    return this.request<unknown>('DELETE', `/v1/payment-methods/${id}`);
  }
}
