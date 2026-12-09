import { test, expect } from '@tideway/fixtures';
import {
  API_PATHS,
  CARD_ATTEMPT_BURST,
  DEFAULT_RAIL_KEY,
  DEFAULT_SEND,
  DEFECTS,
  ERROR,
  ERROR_CODE_PATTERN,
  FOREIGN_ORIGIN,
  HEADERS,
  HTTP_HEADERS,
  ID_PREFIX,
  INVALID_CARDS,
  LONG_ID_LENGTH,
  Money,
  NON_JSON_CONTENT_TYPES,
  OVERLONG_ID_LENGTH,
  OVERSIZED_BODY_BYTES,
  SETTINGS,
  STALE_ETAG,
  TIMELINE_EVENTS,
  cards,
  ensureCard,
  ensureRecipient,
  expectNoFinancialChange,
  knownDefect,
  perTestKey,
  problemOf,
  rail,
  snapshot,
  startTransfer,
  statuses,
  type ApiResponse,
} from '@tideway/testkit';

// Risk: a client mistake at the HTTP layer (wrong method, wrong body type, huge body, long URL, repeated parameter,
// conditional header, foreign origin, burst of attempts) crashes the API, is misread as a valid request, or moves money.
// The contract is silent on most of these; where it is, it is asserted. Elsewhere only universal safety properties are:
// a 4xx and never a 5xx, the {"error": "<code>"} envelope, nothing created or booked. The fixture also checks every
// /v1 answer against the contract and that it echoes the correlation ID.

/** "4xx envelope" for a client error in the contract's error shape; anything else is shown as it came back. */
const refusal = (r: ApiResponse): string => {
  const code = String(problemOf(r).error);
  return r.status >= 400 && r.status < 500 && ERROR_CODE_PATTERN.test(code) ? '4xx envelope' : `${r.status} ${JSON.stringify(r.body)}`;
};
const REFUSED = '4xx envelope';

/** A valid quote request for the default send, as a plain object (the JSON-shape tests wrap or alter it). */
const quoteBody = () => ({
  from: DEFAULT_SEND.currency,
  to: rail(DEFAULT_RAIL_KEY).currency,
  sourceAmount: Money.of(DEFAULT_SEND.amount, DEFAULT_SEND.currency).toMinorString(),
});

/** POST endpoints that take a JSON object and create something or move money. */
const CREATE_ENDPOINTS = [API_PATHS.quotes, API_PATHS.conversions, API_PATHS.transfers, API_PATHS.recipients, API_PATHS.cards];

test.describe('methods and routes', () => {
  test(
    'a method a known path does not offer is refused with the error envelope, and the recipient, card and transfer are untouched',
    { tag: ['@security'] },
    async ({ customer }) => {
      const recipient = await ensureRecipient(customer, DEFAULT_RAIL_KEY);
      const cardId = await ensureCard(customer, 'approved');
      const { transfer } = await startTransfer(customer);
      const before = await snapshot(customer, [transfer.id]);
      const savedCards = await customer.cards.list();
      // The API has no in-place update (no PUT or PATCH anywhere in the contract), so a stale write cannot overwrite a
      // saved recipient or card: the lost-update risk that If-Match guards against does not arise. These prove it stays so.
      const stale = { [HTTP_HEADERS.ifMatch]: STALE_ETAG };
      const tries: [string, string][] = [
        ['DELETE', API_PATHS.transfers],
        ['PUT', API_PATHS.quotes],
        ['GET', API_PATHS.quotes],
        ['PATCH', `${API_PATHS.recipients}/${recipient.id}`],
        ['PUT', `${API_PATHS.recipients}/${recipient.id}`],
        ['GET', `${API_PATHS.recipients}/${recipient.id}`],
        ['PATCH', `${API_PATHS.paymentMethods}/${cardId}`],
        ['PUT', `${API_PATHS.paymentMethods}/${cardId}`],
        ['DELETE', `${API_PATHS.transfers}/${transfer.id}`],
        ['PATCH', `${API_PATHS.transfers}/${transfer.id}`],
      ];
      const outcomes: string[] = [];
      for (const [method, path] of tries) {
        const body = method === 'GET' || method === 'DELETE' ? undefined : { name: 'Overwritten', holderName: 'Overwritten' };
        outcomes.push(`${method} ${path}: ${refusal(await customer.raw(method, path, body, stale))}`);
      }
      expect(outcomes).toEqual(tries.map(([method, path]) => `${method} ${path}: ${REFUSED}`));
      expect([await customer.recipients.list(), await customer.cards.list()], 'nothing was overwritten').toEqual([[recipient], savedCards]);
      await expectNoFinancialChange(customer, before, 'requests with a method the path does not offer', [transfer.id]);
    },
  );

  test(
    'an unknown path, or a known one with a trailing slash, is 404 not_found; without a token every path is 401, so routes cannot be mapped',
    { tag: ['@security'] },
    async ({ tideway, customer }) => {
      const unknown = [`${API_PATHS.transfers}-archive`, `${API_PATHS.transfers}/`, `${API_PATHS.recipients}/`, `${API_PATHS.paymentMethods}/`];
      const authed: string[] = [];
      const anonymous: string[] = [];
      for (const path of unknown) {
        const r = await customer.raw('GET', path);
        authed.push(`${path}: ${r.status} ${problemOf(r).error}`);
      }
      for (const path of [...unknown, API_PATHS.transfers]) {
        const r = await tideway.platform.anonymous('GET', path);
        anonymous.push(`${path}: ${r.status} ${problemOf(r).error}`);
      }
      expect(authed).toEqual(unknown.map(p => `${p}: 404 ${ERROR.notFound}`));
      expect(anonymous, 'an unknown and a real path look the same to a caller without a token').toEqual(
        [...unknown, API_PATHS.transfers].map(p => `${p}: 401 ${ERROR.unauthorized}`),
      );
    },
  );

  test(
    'TW-113: HEAD on a readable route answers with the same status as GET',
    { tag: ['@contract', '@known-defect', DEFECTS.tag('TW-113')] },
    async ({ tideway, customer }) => {
      // RFC 9110 §9.1: every general-purpose server must support GET and HEAD; uptime monitors and load balancers use HEAD.
      const getHealth = await tideway.platform.anonymous('GET', API_PATHS.health);
      const headHealth = await tideway.platform.anonymous('HEAD', API_PATHS.health);
      const getTransfers = await customer.raw('GET', API_PATHS.transfers);
      const headTransfers = await customer.raw('HEAD', API_PATHS.transfers);
      expect([headHealth.body, headTransfers.body], 'a HEAD answer has no body').toEqual([undefined, undefined]);
      await knownDefect('TW-113', /HEAD is not answered like GET/, async () => {
        expect([headHealth.status, headTransfers.status], 'HEAD is not answered like GET').toEqual([getHealth.status, getTransfers.status]);
      });
    },
  );
});

test.describe('request bodies', () => {
  test(
    'a JSON body that is not an object, or no body at all, is refused with the error envelope, and nothing is created or booked',
    { tag: ['@security', '@money'] },
    async ({ customer }) => {
      const recipient = await ensureRecipient(customer, DEFAULT_RAIL_KEY);
      const before = await snapshot(customer);
      const bodies = ['[]', 'null', '42', '"text"', 'true', '', JSON.stringify([quoteBody()])];
      const outcomes: string[] = [];
      for (const path of CREATE_ENDPOINTS) {
        for (const text of bodies) {
          const r = await customer.rawText('POST', path, text, { [HEADERS.idempotencyKey]: perTestKey('not-an-object') });
          outcomes.push(`POST ${path} ${JSON.stringify(text)}: ${refusal(r)}`);
        }
      }
      expect(outcomes).toEqual(CREATE_ENDPOINTS.flatMap(path => bodies.map(text => `POST ${path} ${JSON.stringify(text)}: ${REFUSED}`)));
      expect([await customer.recipients.list(), await customer.cards.list()], 'no recipient or card was created').toEqual([[recipient], []]);
      await expectNoFinancialChange(customer, before, 'bodies that are not JSON objects');
    },
  );

  test('a body sent as a form or as XML is 400 invalid_json, and nothing is booked', { tag: ['@security', '@money'] }, async ({ customer }) => {
    const before = await snapshot(customer);
    const sent: [string, string][] = [
      [NON_JSON_CONTENT_TYPES.form, new URLSearchParams(quoteBody()).toString()],
      [NON_JSON_CONTENT_TYPES.xml, `<quote><from>${DEFAULT_SEND.currency}</from></quote>`],
    ];
    const outcomes: string[] = [];
    for (const path of CREATE_ENDPOINTS) {
      for (const [type, text] of sent) {
        const r = await customer.rawText('POST', path, text, { [HEADERS.contentType]: type, [HEADERS.idempotencyKey]: perTestKey('not-json') });
        outcomes.push(`POST ${path} as ${type}: ${r.status} ${problemOf(r).error}`);
      }
    }
    expect(outcomes).toEqual(CREATE_ENDPOINTS.flatMap(path => sent.map(([type]) => `POST ${path} as ${type}: 400 ${ERROR.invalidJson}`)));
    await expectNoFinancialChange(customer, before, 'bodies that are not JSON');
  });

  // Was known defect TW-111 (found 9 Dec 2026, fixed 10 Dec 2026): now a regular regression test. See docs/defects.md.
  test('a request body far larger than any valid request is refused with 413', { tag: ['@security'] }, async ({ customer }) => {
    // A valid quote request followed by whitespace: still valid JSON, so only a size limit can refuse it. Whitespace keeps
    // the call log small, as the recorded request is the parsed body.
    const json = JSON.stringify(quoteBody());
    const r = await customer.rawText('POST', API_PATHS.quotes, json + ' '.repeat(OVERSIZED_BODY_BYTES - json.length));
    expect(r.status, 'an oversized body must be a client error, never a crash').toBeLessThan(500);
    expect(`${r.status} ${problemOf(r).error}`, `a ${OVERSIZED_BODY_BYTES}-byte body must be refused before parsing`).toBe(`413 ${ERROR.payloadTooLarge}`);
  });

  test(
    'TW-110: a currency sent as a JSON array instead of a string is refused, not quoted',
    { tag: ['@money', '@known-defect', DEFECTS.tag('TW-110')] },
    async ({ customer, contract }) => {
      const body = { ...quoteBody(), to: [rail(DEFAULT_RAIL_KEY).currency] };
      const r = await customer.quotes.createRaw(body);
      // While the defect is open the 201 answer echoes the array, which the contract's Currency schema rejects. That is this
      // defect's symptom, so it is waived here and asserted below; any other violation still fails the test.
      contract.waive(/POST \/v1\/fx\/quotes 201: \/(to|fee\/currency|feeBreakdown\/\d+\/currency) must be (string|equal to one of the allowed values)/);
      await knownDefect('TW-110', /array currency was quoted/, async () => {
        expect(`${r.status} ${problemOf(r).error}`, 'array currency was quoted').toBe(`422 ${ERROR.unsupportedCurrency}`);
      });
    },
  );
});

test.describe('URLs and query strings', () => {
  test(
    'a resource ID thousands of characters long is 404, and a URL past the server limit is refused with a 4xx, never a 5xx',
    { tag: ['@security'] },
    async ({ customer }) => {
      const long = (prefix: string) => `${prefix}${'a'.repeat(LONG_ID_LENGTH)}`;
      const replies = await Promise.all([
        customer.transfers.getRaw(long(ID_PREFIX.transfer)),
        customer.transfers.cancelRaw(long(ID_PREFIX.transfer)),
        customer.recipients.deleteRaw(long(ID_PREFIX.recipient)),
        customer.cards.deleteRaw(long(ID_PREFIX.paymentMethod)),
      ]);
      expect(replies.map(r => `${r.status} ${refusal(r)}`)).toEqual(Array(replies.length).fill(`404 ${REFUSED}`));
      // Past the server's request-line limit the request never reaches the API (so no correlation ID can be echoed): sent
      // outside the session so the fixture does not expect one. Any 4xx (414 or 431) is correct; a 5xx or a hang is not.
      const res = await fetch(`${SETTINGS.baseURL}${API_PATHS.transfers}/${ID_PREFIX.transfer}${'a'.repeat(OVERLONG_ID_LENGTH)}`);
      expect([414, 431], `an overlong URL was answered ${res.status}`).toContain(res.status);
    },
  );

  test('a repeated query parameter never widens the ledger filter to another transfer', { tag: ['@security', '@money'] }, async ({ customer }) => {
    const [a, b, other] = [(await startTransfer(customer)).transfer, (await startTransfer(customer)).transfer, (await startTransfer(customer)).transfer];
    const r = await customer.raw<{ entries: { reference: string }[] }>(
      'GET',
      `${API_PATHS.ledgerEntries}?reference=${encodeURIComponent(a.id)}&reference=${encodeURIComponent(b.id)}`,
    );
    expect(r.status).toBe(200);
    expect(
      r.body.entries.filter(e => e.reference !== a.id && e.reference !== b.id).map(e => e.reference),
      `entries outside the requested references (${other.id} is the one that must not appear)`,
    ).toEqual([]);
  });
});

test.describe('conditional requests, origins and bursts', () => {
  test(
    'a cancel sent with a stale If-Match cannot refund twice: after a plain cancel the transfer is refunded exactly once',
    { tag: ['@money'] },
    async ({ tideway }) => {
      // Tideway publishes no ETag and the contract names no precondition, so a stale If-Match may be honoured (412) or
      // ignored (200). Either way the end state must be one refund, and the money back where it started.
      const c = await tideway.newCustomer({ settings: { dispatchMode: 'hold' } });
      const opening = await c.balances.all();
      const { transfer } = await startTransfer(c);
      const conditional = await c.raw('POST', `${API_PATHS.transfers}/${transfer.id}/cancel`, undefined, { [HTTP_HEADERS.ifMatch]: STALE_ETAG });
      const plain = await c.transfers.cancelRaw(transfer.id);
      const after = await c.transfers.get(transfer.id);
      const refunds = statuses(after).filter(s => s === TIMELINE_EVENTS.refunded).length;
      expect([200, 412], `a stale If-Match was answered ${conditional.status}`).toContain(conditional.status);
      expect([plain.status, after.status, refunds]).toEqual([200, 'REFUNDED', 1]);
      expect(await c.balances.all(), 'the balance is back to opening').toEqual(opening);
    },
  );

  test('a request from a foreign web origin, or its CORS preflight, is never granted access', { tag: ['@security'] }, async ({ tideway, customer }) => {
    const preflight = await tideway.platform.anonymous('OPTIONS', API_PATHS.transfers, undefined, {
      [HTTP_HEADERS.origin]: FOREIGN_ORIGIN,
      [HTTP_HEADERS.accessControlRequestMethod]: 'POST',
      [HTTP_HEADERS.accessControlRequestHeaders]: [HEADERS.authorization, HEADERS.contentType].join(','),
    });
    const read = await customer.raw('GET', API_PATHS.transfers, undefined, { [HTTP_HEADERS.origin]: FOREIGN_ORIGIN });
    const grants = [preflight, read].map(
      r =>
        `${r.headers.get(HTTP_HEADERS.accessControlAllowOrigin) ?? 'none'} credentials ${r.headers.get(HTTP_HEADERS.accessControlAllowCredentials) ?? 'none'}`,
    );
    expect(preflight.status, 'a preflight is a client error or an empty success, never a crash').toBeLessThan(500);
    expect(grants, `no CORS grant to ${FOREIGN_ORIGIN}`).toEqual(['none credentials none', 'none credentials none']);
  });

  test(
    'TW-112: repeated failed card saves from one account are throttled, so the API cannot be used to test card numbers',
    { tag: ['@security', '@cards', '@known-defect', DEFECTS.tag('TW-112')] },
    async ({ customer }) => {
      // A card-testing attack: one account tries many card details in a row. INVALID_CARDS.realCard passes Luhn but is not
      // a sandbox card, so every attempt fails; a different CVC each time is what a tester guessing the code would send.
      const replies: ApiResponse[] = [];
      for (let i = 0; i < CARD_ATTEMPT_BURST; i++) {
        replies.push(await customer.cards.saveCardRaw(cards.build({ number: INVALID_CARDS.realCard, cvc: String(100 + i) })));
      }
      const statusCounts = replies.reduce<Record<number, number>>((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {});
      expect(
        replies.filter(r => r.status >= 500 || r.status < 400).map(r => r.status),
        'every failed attempt is a client error',
      ).toEqual([]);
      expect(await customer.cards.list(), 'no card was saved').toEqual([]);
      await knownDefect('TW-112', /none was throttled/, async () => {
        expect(Object.keys(statusCounts), `${CARD_ATTEMPT_BURST} failed card saves in a row (${JSON.stringify(statusCounts)}): none was throttled`).toContain(
          '429',
        );
      });
    },
  );
});
