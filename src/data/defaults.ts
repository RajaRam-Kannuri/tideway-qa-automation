import { Money } from '../utils/money/money';
import { DEFAULT_RAIL_KEY, rail, type RailTestData } from '../utils/constants/corridors';
import { expectedQuote, type ExpectedQuote } from '../utils/expected/pricing';
import { recipients } from './recipient.factory';

/** What a test sends when the amount is not what it is about. Test data: prepare() in src/helpers/send-money.helper.ts. */
export const DEFAULT_SEND = { amount: '100.00', currency: 'USD' } as const;

/** Opening balances of an account the suite creates through the API. Test data: TidewayApi.newCustomer. Spread it to get a mutable copy. */
export const DEFAULT_OPENING_BALANCES: readonly Money[] = [Money.of('5000.00', 'USD')];

/** Opening balances of the account the customer page creates for itself. Test data: the e2e tests (the page funds itself). */
export const PAGE_OPENING_BALANCES = { USD: Money.of('1000.00', 'USD'), JPY: Money.of('100000', 'JPY') } as const;

/** A transfer reference a customer would type. Test data: e2e/send-money.spec.ts. */
export const TEST_REFERENCE = 'Rent November';

/** A browser journey up to "Review and pay": the same shape SendMoneyPage.reachReviewAndPay takes. */
export interface Journey {
  amount: string;
  /** The corridor as the send page lists it, e.g. "Philippines · PHP". */
  corridor: string;
  recipient: string;
  rail: RailTestData;
}

/**
 * A journey from the defaults: 100.00 to the default rail (PH bank), to the factory's default recipient.
 *   journey()                          { amount: '100.00', corridor: 'Philippines · PHP', recipient: 'Maria Santos', rail: rail('PH/BANK') }
 *   journey({ rail: rail('IN/BANK') }) the corridor label follows the rail
 */
export function journey(overrides: Partial<Journey> = {}): Journey {
  const r = overrides.rail ?? rail(DEFAULT_RAIL_KEY);
  return { amount: DEFAULT_SEND.amount, corridor: r.label, recipient: recipients.build({}, { variant: r }).name, rail: r, ...overrides };
}

/** The oracle's quote for DEFAULT_SEND to the default rail's currency (5,643.21 PHP for 100.50 USD at the pinned rate). */
export const expectedDefaultQuote = (): ExpectedQuote => expectedQuote(Money.of(DEFAULT_SEND.amount, DEFAULT_SEND.currency), rail(DEFAULT_RAIL_KEY).currency);

/** A web origin that is not Tideway's, for the CORS tests. Test data (reserved .example domain). */
export const FOREIGN_ORIGIN = 'https://attacker.example';
/** An entity tag no Tideway resource has, for the conditional-request tests. Test data. */
export const STALE_ETAG = '"stale-0"';
