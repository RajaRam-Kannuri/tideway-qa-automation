import { ApiService } from '../../lib/http/api-service';
import type { RecipientRequest } from '../../data/recipient.factory';
import type { Recipient } from '../../utils/types';

/** POST/GET/DELETE /v1/recipients: the people a customer sends money to, and how they are paid. */
export class RecipientsService extends ApiService {
  createRaw(body: unknown) {
    return this.request<Recipient>('POST', '/v1/recipients', { body });
  }
  async create(body: RecipientRequest): Promise<Recipient> {
    return (await this.createRaw(body)).expect(201, `add recipient ${String(body.name)}`);
  }
  listRaw() {
    return this.request<{ recipients: Recipient[] }>('GET', '/v1/recipients');
  }
  async list(): Promise<Recipient[]> {
    return (await this.listRaw()).expect(200, 'list recipients').recipients;
  }
  deleteRaw(id: string) {
    return this.request<unknown>('DELETE', `/v1/recipients/${id}`);
  }
}
