import { HttpSession } from '../../lib/http/http-session';
import type { Money } from '../../utils/money/money';
import { DEFAULT_OPENING_BALANCES } from '../../data/defaults';
import { DEFAULT_ACCOUNT_SETTINGS } from '../../utils/constants/lifecycle';
import { HEADERS, JSON_CONTENT_TYPE } from '../../utils/constants/protocol';
import { SETTINGS } from '../../lib/settings';
import { createEnvironment, type AccountHandle, type SandboxControls, type TidewayEnvironment } from '../environment';
import { BalancesService } from './balances.service';
import { ConversionsService } from './conversions.service';
import { LedgerService } from './ledger.service';
import type { Settings } from '../../utils/types';
import { PaymentMethodsService } from './payment-methods.service';
import { PayoutPartner } from './payout-partner';
import { PlatformService } from './platform.service';
import { QuotesService } from './quotes.service';
import { RecipientsService } from './recipients.service';
import { TransfersService, type TransferObserver } from './transfers.service';

export interface NewCustomer {
  /** Opening balances. Default: DEFAULT_OPENING_BALANCES. */
  balances?: Money[];
  /**
   * Account behaviour, applied over DEFAULT_ACCOUNT_SETTINGS: the payout partner answers only when the test says so, so every
   * transition in a test is caused by the test. Tests about automatic behaviour opt in explicitly.
   */
  settings?: Settings;
}

/**
 * One isolated, funded customer and everything that customer can do, one service per resource:
 *   customer.quotes / conversions / balances / recipients / cards / transfers / ledger   the product API
 *   customer.sandbox                                                                    environment controls
 * The split tells a reader at a glance which calls are the product and which are test levers.
 */
export class TidewayCustomer {
  readonly quotes: QuotesService;
  readonly conversions: ConversionsService;
  readonly balances: BalancesService;
  readonly recipients: RecipientsService;
  readonly cards: PaymentMethodsService;
  readonly transfers: TransfersService;
  readonly ledger: LedgerService;
  readonly sandbox: SandboxControls;

  constructor(
    private readonly http: HttpSession,
    private readonly account: AccountHandle,
    env: TidewayEnvironment,
    observe?: TransferObserver,
  ) {
    const token = () => account.token;
    this.quotes = new QuotesService(http, token);
    this.conversions = new ConversionsService(http, token);
    this.balances = new BalancesService(http, token, account.accountId);
    this.recipients = new RecipientsService(http, token);
    this.cards = new PaymentMethodsService(http, token);
    this.transfers = new TransfersService(http, token, observe);
    this.ledger = new LedgerService(http, token);
    this.sandbox = env.controls(account, observe);
  }

  get accountId(): string {
    return this.account.accountId;
  }

  /** Exact control over the wire (header and JSON field order), as this customer, for tests about the protocol itself. */
  raw<T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    return this.http.send<T>(method, path, { token: this.account.token, body, headers });
  }
  /** A body sent byte for byte (e.g. text that is not JSON), as this customer. */
  rawText<T = any>(method: string, path: string, text: string, headers: Record<string, string> = {}) {
    return this.http.send<T>(method, path, { token: this.account.token, rawBody: text, headers: { [HEADERS.contentType]: JSON_CONTENT_TYPE, ...headers } });
  }
}

/** Entry point to Tideway for one test: new customers, the public surface, and the payout partner. */
export class TidewayApi {
  readonly platform: PlatformService;
  readonly partner: PayoutPartner;
  readonly environment: TidewayEnvironment;

  constructor(
    private readonly http: HttpSession,
    private readonly observe?: TransferObserver,
  ) {
    this.platform = new PlatformService(http);
    this.partner = new PayoutPartner(http, SETTINGS.webhookSecret);
    this.environment = createEnvironment(http);
  }

  async newCustomer(opts: NewCustomer = {}): Promise<TidewayCustomer> {
    const account = await this.environment.provisionAccount(opts.balances ?? DEFAULT_OPENING_BALANCES);
    const customer = new TidewayCustomer(this.http, account, this.environment, this.observe);
    (await customer.sandbox.settings({ ...DEFAULT_ACCOUNT_SETTINGS, ...opts.settings })).expect(200, 'apply account settings');
    return customer;
  }

  /** A customer for an account created elsewhere, e.g. by the browser page. */
  attach(accountId: string, token: string): TidewayCustomer {
    return new TidewayCustomer(this.http, { accountId, token }, this.environment, this.observe);
  }

  /** The environment's published test fixtures (test cards, example recipients). The remote driver refuses it. */
  fixtures() {
    return this.environment.fixtures();
  }
}
