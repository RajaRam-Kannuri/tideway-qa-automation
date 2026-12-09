import fs from 'fs';
import { test, expect } from '@tideway/fixtures';
import {
  API_PATHS,
  DEFECTS,
  ERROR,
  HEADERS,
  HOUR,
  Money,
  PAYOUT_MODE,
  SETTINGS,
  THREE_DS,
  VALID_EXPIRY,
  card,
  cards,
  knownDefect,
  last4,
  lintOpenApi,
  money,
  problemOf,
  publishedContract,
  publishedRate,
  rail,
  recipients,
  startTransfer,
  type PayoutPartner,
  type TidewayApi,
  type TidewayCustomer,
} from '@tideway/testkit';

// Risk: a consumer (the mobile app, a partner, a generated client) builds against a contract the product does not keep.
// Every response in the whole suite is validated by the fixture; this file adds the checks no single scenario makes.

test('the pinned contract in the repository is exactly the one at CONTRACT_URL', { tag: ['@smoke', '@contract'] }, async () => {
  const current = fs.readFileSync(SETTINGS.contractFile, 'utf8'); // fetched from CONTRACT_URL by global setup
  const pinned = fs.readFileSync(SETTINGS.pinnedContract, 'utf8');
  const version = (yaml: string) => /^\s+version:\s*['"]?([^'"\n]+)/m.exec(yaml)?.[1];
  expect(version(current), 'contract version').toBe(version(pinned));
  expect(current, 'src/data/openapi.pinned.yaml must equal the contract at CONTRACT_URL: review the change, then update the pinned copy and the tests').toBe(
    pinned,
  );
});

test.describe('the validator itself', () => {
  test('catches a leaked field, a float amount and a wrong type; ignores what the contract does not describe', async () => {
    const v = publishedContract();
    const visa = card('approved', 'VISA');
    const saved = { id: 'pm_1', type: 'CARD', brand: visa.brand, last4: last4(visa.number), expMonth: VALID_EXPIRY.month, expYear: VALID_EXPIRY.year };
    expect(v.check('POST', API_PATHS.cards, 201, saved).violations).toEqual([]);
    expect(
      v
        .check('POST', API_PATHS.cards, 201, {
          ...saved,
          number: visa.number,
        })
        .violations.join(),
    ).toContain('must NOT have additional properties "number"');
    expect(v.check('GET', '/v1/accounts/acc_1/balances/USD', 200, { currency: 'USD', available: 100.5 }).violations.join()).toContain(
      '/available must be string',
    );
    expect(v.check('GET', '/v1/transfers/trf_1', 404, { error: 'Not Found!' }).violations.join()).toContain('/error must match pattern');
    expect(v.check('GET', '/v1/nowhere', 200, {})).toMatchObject({ operation: null, violations: [] });
  });
});

/** One happy-path call for every documented operation, with the status the contract promises. */
async function everyDocumentedOperation(c: TidewayCustomer, t: { tideway: TidewayApi; partner: PayoutPartner }) {
  const r = await c.recipients.create(recipients.build({}, { variant: rail('GB/BANK') }));
  const pm = await c.cards.saveCard(cards.build({}, { variant: { outcome: 'three_d_secure' } }));
  const q = await c.quotes.create(money('10.00', 'USD'), 'GBP');
  const conv = await c.conversions.create(await c.quotes.create(money('5.00', 'USD'), 'JPY'));
  const challenged = await c.transfers.send({ quote: q, recipientId: r.id, funding: 'CARD', paymentMethodId: pm.id });
  const held = (await startTransfer(c, { rail: 'GB/BANK', amount: '20.00' })).transfer;
  const calls: [string, () => Promise<{ status: number }>, number][] = [
    ['GET /v1/fx/rates', () => t.tideway.platform.rates(), 200],
    ['GET /v1/config', () => t.tideway.platform.config(), 200],
    ['GET /v1/test-data/fixtures', () => t.tideway.fixtures(), 200],
    ['POST /v1/fx/quotes', () => c.quotes.createRaw({ from: 'USD', to: 'PHP', sourceAmount: money('1.00', 'USD').toMinorString() }), 201],
    ['GET /v1/fx/quotes/{id}', () => c.quotes.getRaw(q.id), 200],
    [
      'POST /v1/fx/conversions',
      async () => {
        const kwd = await c.quotes.create(money('2.00', 'USD'), 'KWD');
        return c.conversions.createRaw({ quoteId: kwd.id, sourceAmount: kwd.sourceAmount });
      },
      201,
    ],
    ['POST /v1/fx/conversions/{id}/reversal', () => c.conversions.reverseRaw(conv.id), 201],
    ['GET /v1/recipients', () => c.recipients.listRaw(), 200],
    ['POST /v1/recipients', () => c.recipients.createRaw(recipients.build({}, { variant: rail('PH/WALLET') })), 201],
    ['GET /v1/payment-methods', () => c.cards.listRaw(), 200],
    ['POST /v1/payment-methods/cards', () => c.cards.saveCardRaw(cards.build()), 201],
    ['GET /v1/transfers', () => c.transfers.listRaw(), 200],
    ['GET /v1/transfers/{id}', () => c.transfers.getRaw(challenged.id), 200],
    ['POST /v1/transfers/{id}/authenticate', () => c.transfers.authenticateRaw(challenged.id, THREE_DS.code), 200],
    ['POST /v1/transfers', async () => c.transfers.sendRaw({ quote: await c.quotes.create(money('3.00', 'USD'), 'GBP'), recipientId: r.id }), 202],
    ['POST /v1/test-data/transfers/{id}/simulate', () => c.sandbox.simulate(held.id, 'payout_completed'), 200],
    [
      'POST /v1/transfers/{id}/cancel',
      async () => {
        const b = (await startTransfer(c, { funding: 'BANK_TRANSFER', rail: 'GB/BANK' })).transfer;
        return c.transfers.cancelRaw(b.id);
      },
      200,
    ],
    [
      'POST /v1/transfers/{id}/investigation',
      async () => {
        const s = (await startTransfer(c, { rail: 'GB/BANK', amount: '4.00' })).transfer;
        await c.sandbox.advanceClock(rail('GB/BANK').availabilityMs + HOUR); // an hour past the promised availability
        return c.transfers.investigateRaw(s.id);
      },
      201,
    ],
    [
      'POST /v1/webhooks/payouts',
      async () => {
        const s = (await startTransfer(c, { rail: 'GB/BANK', amount: '6.00' })).transfer;
        return t.partner.completed(s.payoutId!);
      },
      200,
    ],
    ['GET /v1/accounts/{id}/balances', () => c.balances.ofAccountRaw(c.accountId), 200],
    ['GET /v1/accounts/{id}/balances/{currency}', () => c.balances.ofAccountRaw(c.accountId, 'USD'), 200],
    ['GET /v1/ledger/entries', () => c.raw('GET', API_PATHS.ledgerEntries), 200],
    ['GET /v1/ledger/reconciliation', () => c.raw('GET', API_PATHS.reconciliation), 200],
    ['POST /v1/test-data/settings', () => c.sandbox.settings({ payoutMode: PAYOUT_MODE.manual }), 200],
    ['POST /v1/test-data/clock', () => c.raw('POST', API_PATHS.sandboxClock, { advanceMs: 0 }), 200],
    ['POST /v1/test-data/rates', () => c.sandbox.setRate('USD', 'PHP', publishedRate('USD', 'PHP')), 200],
    ['DELETE /v1/payment-methods/{id}', () => c.cards.deleteRaw(pm.id), 200],
    [
      'DELETE /v1/recipients/{id}',
      async () => {
        const pickup = await c.recipients.create(recipients.build({}, { variant: rail('PH/CASH_PICKUP') }));
        return c.recipients.deleteRaw(pickup.id);
      },
      200,
    ],
    ['POST /v1/test-data/accounts', () => t.tideway.platform.anonymous('POST', API_PATHS.sandboxAccounts, { balances: [] }), 201],
  ];
  return calls;
}

test(
  'every documented operation answers its documented status with a body that matches the contract',
  { tag: ['@contract', '@smoke'] },
  async ({ tideway, customer, partner, contract }) => {
    const documented = contract.documentedOperations();
    const calls = await everyDocumentedOperation(customer, { tideway, partner });
    expect(calls.map(([op]) => op).sort(), 'each documented operation must have a contract call here').toEqual(documented);
    for (const [op, run, status] of calls) {
      const [method, template] = op.split(' ');
      const res = await run();
      expect(res.status, `${op} must answer ${status}`).toBe(status);
      expect(
        contract.find(method, template.replace(/\{[^}]+\}/g, 'x'))?.responses[String(status)],
        `${op} ${status} must be a documented response`,
      ).toBeTruthy();
    }
    // schema conformance of every one of these responses is enforced by the fixture at teardown
  },
);

test('TW-105: the published contract is a valid OpenAPI 3.0 document', { tag: ['@contract', '@known-defect', DEFECTS.tag('TW-105')] }, async () => {
  const findings = lintOpenApi(publishedContract().doc);
  await knownDefect('TW-105', /unknown keys/, async () => {
    expect(
      findings.map(f => `${f.where}: "${f.key}"`),
      'unknown keys in operation or schema objects',
    ).toEqual([]);
  });
});

test(
  'TW-103: every currency the product returns is one the contract allows',
  { tag: ['@contract', '@known-defect', DEFECTS.tag('TW-103')] },
  async ({ tideway, contract }) => {
    const enumerated: string[] = contract.doc.components.schemas.Currency.enum;
    const accepted = Object.keys((await tideway.platform.rates()).expect(200).currencies);
    const c = await tideway.newCustomer({ balances: [money('5.00', 'USD'), Money.ofMinor(5000n, 'BHD')] });
    const balances = (await c.balances.ofAccountRaw(c.accountId)).expect(200).balances.map(b => b.currency);
    // The fixture would fail this test at teardown on the BHD balance; this test owns that check instead.
    expect(contract.waive(/currency must be equal to one of the allowed values/), 'the validator saw the out-of-contract currency').toBeGreaterThan(0);
    await knownDefect('TW-103', /outside the contract enum/, async () => {
      expect(
        { accepted: accepted.filter(x => !enumerated.includes(x)), returned: balances.filter(x => !enumerated.includes(x)) },
        'currencies outside the contract enum',
      ).toEqual({ accepted: [], returned: [] });
    });
  },
);

/** Candidate routes: the contract, the page's API panel, the README, and common guesses. */
const CANDIDATES = [
  'GET /health',
  'GET /openapi.yaml',
  'GET /',
  'GET /v1/fx/conversions/{id}',
  'POST /v1/test-data/payout-mode',
  'GET /v1/accounts',
  'PUT /v1/recipients/{id}',
  'PATCH /v1/transfers/{id}',
  'DELETE /v1/transfers/{id}',
  'GET /v1/webhooks/payouts',
  'GET /v1/conversions',
  'GET /v1/admin',
  'GET /v1/transfers/{id}/timeline',
];

test(
  'route inventory: every documented route is served (contract gaps are reported, not hidden)',
  { tag: ['@contract'] },
  async ({ customer, contract }, testInfo) => {
    const documented = contract.documentedOperations();
    const served: string[] = [];
    const notServed: string[] = [];
    for (const route of [...new Set([...documented, ...CANDIDATES])]) {
      const [method, template] = route.split(' ');
      const res = await customer.raw(
        method,
        template.replace('{id}', 'x_probe').replace('{currency}', 'USD'),
        method === 'GET' || method === 'DELETE' ? undefined : {},
      );
      (res.status === 404 && problemOf(res).error === ERROR.notFound ? notServed : served).push(route);
    }
    const undocumented = served.filter(r => !documented.includes(r));
    await testInfo.attach('route-inventory.json', {
      body: JSON.stringify({ documented, served, notServed, undocumented }, null, 2),
      contentType: 'application/json',
    });
    testInfo.annotations.push({ type: 'contract-gap', description: `served but undocumented: ${undocumented.join(', ')}` });
    expect(
      documented.filter(d => notServed.includes(d)),
      'documented routes the product does not serve',
    ).toEqual([]);
    expect(undocumented.sort(), 'known contract gaps (TW-106). A change here means a route appeared or disappeared: update docs/defects.md').toEqual([
      'GET /',
      'GET /health',
      'GET /openapi.yaml',
      'GET /v1/fx/conversions/{id}',
      'POST /v1/test-data/payout-mode',
    ]);
  },
);

test('a request sent without a correlation ID gets a fresh one generated for it, on success and on error', { tag: ['@contract'] }, async () => {
  // Contract (info.description): every response carries X-Correlation-ID. A caller that sends none still needs one to quote
  // in a support request, and two calls must never share one, or their logs merge. /v1/transfers without a token is the error case.
  const ids: string[] = [];
  for (const path of [API_PATHS.health, API_PATHS.rates, API_PATHS.transfers, API_PATHS.rates]) {
    const res = await fetch(SETTINGS.baseURL + path);
    ids.push(res.headers.get(HEADERS.correlationId) ?? '');
  }
  expect(
    ids.filter(id => id.trim() === ''),
    'responses with no generated correlation ID',
  ).toEqual([]);
  expect(new Set(ids).size, `each call gets its own correlation ID: ${ids.join(', ')}`).toBe(ids.length);
});

test(
  "TW-107: every response carries the caller's correlation ID, including the page and the contract download",
  { tag: ['@contract', '@known-defect', DEFECTS.tag('TW-107')] },
  async () => {
    const PROBE_ID = 'probe-107'; // a correlation ID the caller chose, to look for in the reply
    const missing: string[] = [];
    for (const path of [API_PATHS.rates, API_PATHS.health, '/', API_PATHS.contract]) {
      const res = await fetch(SETTINGS.baseURL + path, { headers: { [HEADERS.correlationId]: PROBE_ID } });
      if (res.headers.get(HEADERS.correlationId) !== PROBE_ID) missing.push(`GET ${path}`);
    }
    await knownDefect('TW-107', /without a correlation ID/, async () => {
      expect(missing, 'responses without a correlation ID').toEqual([]);
    });
  },
);
