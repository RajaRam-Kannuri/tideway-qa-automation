import { ApiService } from '../../lib/http/api-service';
import { Money } from '../../utils/money/money';

interface BalanceBody {
  currency: string;
  available: string;
}

/** GET /v1/accounts/{id}/balances[/{currency}]. Bound to one customer; other accounts are reachable for access-control tests. */
export class BalancesService extends ApiService {
  constructor(
    http: ConstructorParameters<typeof ApiService>[0],
    token: () => string,
    private readonly accountId: string,
  ) {
    super(http, token);
  }

  /** Any account's balances, as this customer: for the tests that one customer cannot read another's. */
  ofAccountRaw(accountId: string, currency?: string) {
    return this.request<{ balances: BalanceBody[] } & BalanceBody>('GET', `/v1/accounts/${accountId}/balances${currency ? '/' + currency : ''}`);
  }
  async available(currency: string): Promise<Money> {
    const body = (await this.ofAccountRaw(this.accountId, currency)).expect(200, `read ${currency} balance`);
    return Money.fromApi(body.available, currency);
  }
  /** Every currency balance, in minor units. */
  async all(): Promise<Record<string, bigint>> {
    const body = (await this.ofAccountRaw(this.accountId)).expect(200, 'read balances');
    return Object.fromEntries(body.balances.map(b => [b.currency, BigInt(b.available)]));
  }
}
