import { test, expect } from '@tideway/fixtures';
import { API_PATHS, DEFECTS, ERROR, HEADERS, expectNoFinancialChange, knownDefect, perTestKey, problemOf, snapshot, startTransfer } from '@tideway/testkit';

// Risk: one customer reads or moves another customer's money, or malformed input crashes a money endpoint.

const MONEY_ENDPOINTS: [string, string][] = [
  ['POST', API_PATHS.quotes],
  ['POST', API_PATHS.conversions],
  ['POST', API_PATHS.transfers],
  ['GET', API_PATHS.transfers],
  ['POST', API_PATHS.recipients],
  ['POST', API_PATHS.cards],
  ['GET', API_PATHS.ledgerEntries],
  ['GET', API_PATHS.reconciliation],
  ['POST', API_PATHS.sandboxClock],
];

const FORGED_TOKEN = 'tok_000000000000000000000000';

test('every money endpoint refuses a missing or unknown token', { tag: ['@security', '@smoke'] }, async ({ tideway }) => {
  for (const [method, path] of MONEY_ENDPOINTS) {
    const none = await tideway.platform.anonymous(method, path, method === 'POST' ? {} : undefined);
    const forged = await tideway.platform.withToken(FORGED_TOKEN, method, path, method === 'POST' ? {} : undefined);
    expect([none.status, problemOf(none).error, forged.status], `${method} ${path}`).toEqual([401, ERROR.unauthorized, 401]);
  }
});

test(
  "an account's balances cannot be read without a valid token, even by someone who knows the account ID",
  { tag: ['@security'] },
  async ({ tideway, customer }) => {
    const outcomes: string[] = [];
    for (const path of [`/v1/accounts/${customer.accountId}/balances`, `/v1/accounts/${customer.accountId}/balances/USD`]) {
      const none = await tideway.platform.anonymous('GET', path);
      const forged = await tideway.platform.withToken(FORGED_TOKEN, 'GET', path);
      outcomes.push(`${path.replace(customer.accountId, '{id}')}: ${none.status} ${problemOf(none).error}, forged ${forged.status}`);
      expect(JSON.stringify([none.body, forged.body]), `GET ${path} without a valid token must not reveal a balance`).not.toContain('available');
    }
    expect(outcomes).toEqual([
      `/v1/accounts/{id}/balances: 401 ${ERROR.unauthorized}, forged 401`,
      `/v1/accounts/{id}/balances/USD: 401 ${ERROR.unauthorized}, forged 401`,
    ]);
  },
);

test("one customer cannot see, pay with, cancel or trace another customer's things", { tag: ['@security'] }, async ({ tideway, customer }) => {
  const { transfer, quote } = await startTransfer(customer);
  const intruder = await tideway.newCustomer();
  const before = await snapshot(customer, [transfer.id]);
  const tries = await Promise.all([
    intruder.transfers.getRaw(transfer.id),
    intruder.transfers.cancelRaw(transfer.id),
    intruder.transfers.investigateRaw(transfer.id),
    intruder.sandbox.simulate(transfer.id, 'payout_failed'),
    intruder.quotes.getRaw(quote.id),
  ]);
  expect(tries.map(r => r.status)).toEqual([404, 404, 404, 404, 404]);
  expect(await intruder.transfers.list()).toEqual([]);
  expect(await intruder.ledger.entries()).toEqual([]);
  const balances = await intruder.balances.ofAccountRaw(customer.accountId);
  expect(
    [balances.status === 403 || balances.status === 404, JSON.stringify(balances.body).includes('available')],
    "another account's balances are not readable (403 vs 404 is TW-005)",
  ).toEqual([true, false]);
  await expectNoFinancialChange(customer, before, 'another customer acting on this transfer', [transfer.id]);
});

test('a body that is not JSON is a 400, never a crash, and nothing is booked', { tag: ['@security'] }, async ({ customer }) => {
  const before = await snapshot(customer);
  for (const path of [API_PATHS.quotes, API_PATHS.conversions, API_PATHS.transfers, API_PATHS.recipients, API_PATHS.cards]) {
    for (const text of ['{"quoteId": ', 'not json', '{"a":1}}']) {
      const r = await customer.rawText('POST', path, text, { [HEADERS.idempotencyKey]: perTestKey('malformed') });
      expect([r.status, problemOf(r).error], `POST ${path} with ${JSON.stringify(text)}`).toEqual([400, ERROR.invalidJson]);
    }
  }
  await expectNoFinancialChange(customer, before, 'malformed requests');
});

test(
  "TW-005: another account's balance and a missing account answer the same way",
  { tag: ['@security', '@known-defect', DEFECTS.tag('TW-005')] },
  async ({ tideway, customer }) => {
    const other = await tideway.newCustomer();
    const existing = await customer.balances.ofAccountRaw(other.accountId, 'USD');
    const missing = await customer.balances.ofAccountRaw(`${other.accountId}000000000`, 'USD'); // an ID of the same shape that no account has
    await knownDefect('TW-005', /reveals which accounts exist/, async () => {
      expect(existing.status, 'a different answer for an existing account reveals which accounts exist').toBe(missing.status);
    });
  },
);

test(
  'TW-004: cash pickup references cannot be predicted from one another',
  { tag: ['@security', '@known-defect', DEFECTS.tag('TW-004')] },
  async ({ customer }) => {
    // Other tests create transfers in parallel, so consecutive references do not step by a constant here. A black-box
    // test that holds under any interleaving: differences between references from a linear counter share a large common
    // factor; random references (what the defect report asks for) would have a common factor of 1 or close to it.
    const SAMPLES = 5; // references to compare: four differences are enough to expose a common step
    const refs: bigint[] = [];
    for (let i = 0; i < SAMPLES; i++)
      refs.push(BigInt((await startTransfer(customer, { rail: 'PH/CASH_PICKUP', amount: '10.00' })).transfer.pickupReference!.slice(3)));
    const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
    const step = refs
      .slice(1)
      .map((r, i) => r - refs[i])
      .reduce(gcd);
    await knownDefect('TW-004', /share a common step/, async () => {
      expect(Number(step), `references ${refs.join(', ')} share a common step of ${step}`).toBeLessThan(1000);
    });
  },
);
