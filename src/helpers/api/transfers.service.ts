import { ApiResponse } from '../../lib/http/api-response';
import { ApiService } from '../../lib/http/api-service';
import { HttpSession } from '../../lib/http/http-session';
import { ID_PREFIX } from '../../utils/constants/protocol';
import { idempotencyHeader, newIdempotencyKey } from './idempotency';
import type { FundingMethod } from '../../utils/constants/product';
import type { Quote, Transfer } from '../../utils/types';

/** Anything that wants to see each transfer as it changes: the evidence recorder. */
export type TransferObserver = (t: Transfer) => void;

export interface SendRequest {
  quote: Pick<Quote, 'id' | 'sourceAmount'>;
  recipientId: string;
  /** Default: the balance. CARD needs paymentMethodId. */
  funding?: FundingMethod;
  paymentMethodId?: string;
  reference?: string;
  key?: string;
  /** Extra fields, for tests about how the product treats unexpected input. */
  extra?: Record<string, unknown>;
}

/** POST/GET /v1/transfers and the customer's actions on one transfer: authenticate, cancel, open an investigation. */
export class TransfersService extends ApiService {
  constructor(
    http: HttpSession,
    token: () => string,
    private readonly observe?: TransferObserver,
  ) {
    super(http, token);
  }

  /** The request body exactly as given; `key: undefined` sends no Idempotency-Key header. */
  createRaw(body: unknown, key?: string) {
    return this.watch(this.request<Transfer>('POST', '/v1/transfers', { body, headers: idempotencyHeader(key) }));
  }
  /** The body a client app sends for a SendRequest. */
  static body(req: SendRequest): Record<string, unknown> {
    return {
      quoteId: req.quote.id,
      recipientId: req.recipientId,
      sourceAmount: req.quote.sourceAmount,
      ...(req.paymentMethodId ? { paymentMethodId: req.paymentMethodId } : {}),
      ...(req.funding && req.funding !== 'CARD' ? { fundingMethod: req.funding } : {}),
      ...(req.reference ? { reference: req.reference } : {}),
      ...req.extra,
    };
  }
  sendRaw(req: SendRequest) {
    return this.createRaw(TransfersService.body(req), req.key ?? newIdempotencyKey());
  }
  async send(req: SendRequest): Promise<Transfer> {
    return (await this.sendRaw(req)).expect(202, 'send money');
  }

  getRaw(id: string) {
    return this.watch(this.request<Transfer>('GET', `/v1/transfers/${id}`));
  }
  async get(id: string): Promise<Transfer> {
    return (await this.getRaw(id)).expect(200, `read transfer ${id}`);
  }
  listRaw() {
    return this.request<{ transfers: Transfer[] }>('GET', '/v1/transfers');
  }
  async list(): Promise<Transfer[]> {
    return (await this.listRaw()).expect(200, 'list transfers').transfers;
  }

  /** Answers a 3-D Secure challenge. `code` undefined sends an empty body. */
  authenticateRaw(id: string, code?: string) {
    return this.watch(this.request<Transfer>('POST', `/v1/transfers/${id}/authenticate`, { body: code === undefined ? {} : { code } }));
  }
  async authenticate(id: string, code: string): Promise<Transfer> {
    return (await this.authenticateRaw(id, code)).expect(200, `authenticate transfer ${id}`);
  }
  cancelRaw(id: string) {
    return this.watch(this.request<Transfer>('POST', `/v1/transfers/${id}/cancel`));
  }
  async cancel(id: string): Promise<Transfer> {
    return (await this.cancelRaw(id)).expect(200, `cancel transfer ${id}`);
  }
  investigateRaw(id: string) {
    return this.watch(this.request<Transfer>('POST', `/v1/transfers/${id}/investigation`));
  }

  private async watch(pending: Promise<ApiResponse<Transfer>>) {
    const res = await pending;
    if (res.ok && typeof res.body?.id === 'string' && res.body.id.startsWith(ID_PREFIX.transfer)) this.observe?.(res.body);
    return res;
  }
}
