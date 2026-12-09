import { test, expect } from '@tideway/fixtures';
import {
  ACCOUNT_ID_FIELD,
  ACCOUNTS_PATH,
  API_PATHS,
  AUTH_SCHEME,
  DEFAULT_ACCOUNT_SETTINGS,
  DEFAULT_OPENING_BALANCES,
  DEFAULT_RAIL_KEY,
  DEFAULT_SEND,
  DEFECTS,
  ERROR,
  HEADERS,
  JUST_PAST_MS,
  PAYOUT_MODE,
  PRICING_POLICY,
  SANDBOX_ACCOUNTS_PATH,
  THREE_DS,
  TransfersService,
  cards,
  expectNoFinancialChange,
  expectQuoteMatches,
  expectedQuote,
  idempotencyHeader,
  knownDefect,
  money,
  newIdempotencyKey,
  prepare,
  problemOf,
  rail,
  recipients,
  snapshot,
  startTransfer,
  uniqueId,
  type SimulatedEvent,
  type TidewayApi,
  type TidewayCustomer,
} from '@tideway/testkit';

// Risk: a request without valid credentials, or with another customer's, reads or changes a customer's money or data;
// a client sets fields the server owns (its account, price or state); one customer's sandbox lever moves another's account.
// The operations under test are read from the contract the instance publishes, so a new route is covered without editing
// this file. Already covered elsewhere, not repeated here: access-and-input.spec.ts (missing/forged token on the money
// endpoints, cross-account get/cancel/investigate/simulate/quote, TW-005), conversions.spec.ts (rate/fee/account on a
// conversion), financial-integrity.spec.ts (idempotency keys are scoped to the account).

const defaultSend = () => money(DEFAULT_SEND.amount, DEFAULT_SEND.currency);
const PAYOUT_CURRENCY = rail(DEFAULT_RAIL_KEY).currency;
/** A rate other than the published one: test data, to see whether a rate change leaks between accounts. */
const MOVED_RATE = '50.0000';
/** Appended to an owned ID to make one of the same shape that nothing has (as access-and-input.spec.ts does). */
const ABSENT_SUFFIX = '000000000';
/** A valid sandbox event, so a refusal can only come from ownership, not from the body. */
const SIMULATED: SimulatedEvent = 'payout_completed';

// ------------------------------------------------------------------------------------------------ the contract

type Doc = { paths?: Record<string, Record<string, any>>; security?: unknown[]; components?: { schemas?: Record<string, any> } };
interface Operation {
  method: string;
  template: string;
  spec: any;
}
const HTTP_METHODS = ['get', 'put', 'post', 'patch', 'delete'];

function operations(doc: Doc): Operation[] {
  return Object.entries(doc.paths ?? {}).flatMap(([template, item]) =>
    Object.entries(item)
      .filter(([m]) => HTTP_METHODS.includes(m))
      .map(([m, spec]) => ({ method: m.toUpperCase(), template, spec })),
  );
}
/** An operation needs a token unless it overrides the document's `security` with an empty list. */
const securedOperations = (doc: Doc): Operation[] => operations(doc).filter(op => ((op.spec.security ?? doc.security ?? []) as unknown[]).length > 0);
const label = (op: Operation) => `${op.method} ${op.template}`;
const resolve = (doc: Doc, schema: any): any => (schema?.$ref ? doc.components?.schemas?.[String(schema.$ref).split('/').pop()!] : schema);
const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop()!;

/** The IDs one customer owns, keyed by the collection segment that precedes `{id}` in a contract path ("transfers"). */
type Owned = Record<string, string>;
const owning = (byCollectionPath: Record<string, string>): Owned => Object.fromEntries(Object.entries(byCollectionPath).map(([p, id]) => [lastSegment(p), id]));

/** The contract path with every parameter filled from `owned`; a Currency parameter gets the default send currency. */
function concretePath(op: Operation, owned: Owned): string {
  return op.template.replace(/\/([^/]+)\/\{([^}]+)\}/g, (_m, collection: string, name: string) => {
    const param = ((op.spec.parameters ?? []) as any[]).find(p => p.name === name);
    const value = String(param?.schema?.$ref ?? '').endsWith('/Currency') ? DEFAULT_SEND.currency : owned[collection];
    if (!value) throw new Error(`${label(op)}: the test owns no resource for {${name}} under /${collection}. Add one to ownerWithEverything().`);
    return `/${collection}/${value}`;
  });
}

/** A body that would be valid for the owner, so a refusal of anyone else is about ownership, not input. */
const ACTION_BODIES: Record<string, unknown> = { authenticate: { code: THREE_DS.code }, simulate: { event: SIMULATED } };
const bodyFor = (op: Operation): unknown => (op.method === 'GET' || op.method === 'DELETE' ? undefined : (ACTION_BODIES[lastSegment(op.template)] ?? {}));

// ------------------------------------------------------------------------------------------------ the owner

interface Owner {
  owner: TidewayCustomer;
  token: string;
  accountId: string;
  ids: { transfer: string; quote: string };
  owned: Owned;
}

/**
 * A customer holding one of every resource the contract addresses by ID: a card payment waiting for 3-D Secure (so
 * cancel, authenticate and simulate would all act on it), an unused quote, a recipient, a saved card and a conversion.
 * Provisioned through the environment rather than newCustomer() because the 401 tests need the live token itself.
 */
async function ownerWithEverything(tideway: TidewayApi): Promise<Owner> {
  const account = await tideway.environment.provisionAccount(DEFAULT_OPENING_BALANCES);
  const owner = tideway.attach(account.accountId, account.token);
  (await owner.sandbox.settings(DEFAULT_ACCOUNT_SETTINGS)).expect(200, 'apply account settings');
  const { transfer, recipient, paymentMethodId } = await startTransfer(owner, { funding: 'CARD', card: 'three_d_secure' });
  const quote = await owner.quotes.create(defaultSend(), PAYOUT_CURRENCY);
  const conversion = await owner.conversions.create(await owner.quotes.create(defaultSend(), PAYOUT_CURRENCY));
  const owned = owning({
    [API_PATHS.transfers]: transfer.id,
    [API_PATHS.quotes]: quote.id,
    [API_PATHS.recipients]: recipient.id,
    [API_PATHS.paymentMethods]: paymentMethodId!,
    [API_PATHS.conversions]: conversion.id,
    [ACCOUNTS_PATH]: account.accountId,
  });
  return { owner, token: account.token, accountId: account.accountId, ids: { transfer: transfer.id, quote: quote.id }, owned };
}

/** Everything a refused request could have changed: money, transfer state, recipients, cards, the quote, sandbox settings, rates. */
async function stateOf(c: TidewayCustomer, ids: Owner['ids']) {
  return {
    money: await snapshot(c, [ids.transfer]),
    recipients: (await c.recipients.list()).map(r => r.id),
    cards: (await c.cards.list()).map(x => x.id),
    quote: (await c.quotes.get(ids.quote)).status,
    settings: (await c.sandbox.settings({})).expect(200, 'read sandbox settings'),
    rate: (await c.quotes.create(defaultSend(), PAYOUT_CURRENCY)).rate,
  };
}

// ------------------------------------------------------------------------------------------------ 401

/** Authorization header values that must not authenticate anyone (undefined: no header at all). Built from the live token. */
function badCredentials(token: string, accountId: string): Record<string, Record<string, string | undefined>> {
  const neverIssued = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0'); // same shape and length as a real token
  const bearer = (t: string) => `${AUTH_SCHEME.bearer} ${t}`;
  return {
    'missing credentials or the wrong scheme': {
      'no Authorization header': undefined,
      'an empty Authorization header': '',
      'the scheme with no token': AUTH_SCHEME.bearer,
      'the live token under Basic': `${AUTH_SCHEME.basic} ${token}`,
      'account and token as Basic credentials': `${AUTH_SCHEME.basic} ${Buffer.from(`${accountId}:${token}`).toString('base64')}`,
      'the live token with no scheme': token,
      'an unknown token under lower-case bearer': `${AUTH_SCHEME.bearer.toLowerCase()} ${neverIssued}`,
    },
    'a malformed, unknown or padded token': {
      'a never-issued token of the right shape (an unknown account)': bearer(neverIssued),
      'the account ID instead of a token': bearer(accountId),
      'the live token with a character appended': bearer(`${token}0`),
      'the live token missing its last character': bearer(token.slice(0, -1)),
      'the live token in upper case': bearer(token.toUpperCase()),
      'the live token twice': `${bearer(token)} ${token}`,
      'two tokens separated by a comma': `${bearer(token)},${token}`,
      'the live token after two spaces': `${AUTH_SCHEME.bearer}  ${token}`,
      'the live token after a tab': `${AUTH_SCHEME.bearer}\t${token}`,
    },
  };
}

for (const group of ['missing credentials or the wrong scheme', 'a malformed, unknown or padded token']) {
  test(
    `every operation the contract secures answers 401 to ${group}, and the account is unchanged`,
    { tag: ['@security', '@contract'] },
    async ({ tideway, contract }) => {
      const secured = securedOperations(contract.doc);
      expect(secured.map(label), 'the contract secures the transfer endpoints and leaves the rates public').toEqual(
        expect.arrayContaining([`GET ${API_PATHS.transfers}`, `POST ${API_PATHS.transfers}`]),
      );
      expect(secured.map(label)).not.toContain(`GET ${API_PATHS.rates}`);

      const a = await ownerWithEverything(tideway);
      const before = await stateOf(a.owner, a.ids);
      const outcomes: string[] = [];
      const expected: string[] = [];
      for (const [variant, authorization] of Object.entries(badCredentials(a.token, a.accountId)[group])) {
        for (const op of secured) {
          const headers = { ...idempotencyHeader(newIdempotencyKey()), ...(authorization === undefined ? {} : { [HEADERS.authorization]: authorization }) };
          const r = await tideway.platform.anonymous(op.method, concretePath(op, a.owned), bodyFor(op), headers);
          outcomes.push(`${variant} -> ${label(op)}: ${r.status} ${problemOf(r).error}`);
          expected.push(`${variant} -> ${label(op)}: 401 ${ERROR.unauthorized}`);
        }
      }
      expect(outcomes, 'each refusal is the contract error body {"error":"unauthorized"} (the fixture validates the shape)').toEqual(expected);
      expect(await stateOf(a.owner, a.ids), 'requests without valid credentials changed nothing').toEqual(before);
    },
  );
}

test('TW-120: a 401 names the Bearer scheme in WWW-Authenticate', { tag: ['@security', '@known-defect', DEFECTS.tag('TW-120')] }, async ({ tideway }) => {
  const r = await tideway.platform.anonymous('GET', API_PATHS.transfers);
  expect([r.status, problemOf(r).error]).toEqual([401, ERROR.unauthorized]);
  await knownDefect('TW-120', /WWW-Authenticate/, async () => {
    expect(
      r.headers.get(HEADERS.wwwAuthenticate) ?? '(no header)',
      'a 401 must carry a WWW-Authenticate challenge for the Bearer scheme (RFC 9110 15.5.2, RFC 6750 3)',
    ).toMatch(new RegExp(`^${AUTH_SCHEME.bearer}\\b`, 'i'));
  });
});

// ------------------------------------------------------------------------------------------------ cross-account (BOLA / IDOR)

test(
  "another customer gets the same answer for this customer's resources as for ones that do not exist, on every operation the contract addresses by ID, and nothing changes",
  { tag: ['@security', '@contract'] },
  async ({ tideway, contract }) => {
    const a = await ownerWithEverything(tideway);
    const intruder = await tideway.newCustomer();
    const before = await stateOf(a.owner, a.ids);
    const absent: Owned = Object.fromEntries(Object.entries(a.owned).map(([k, v]) => [k, `${v}${ABSENT_SUFFIX}`]));

    const byId = securedOperations(contract.doc).filter(op => op.template.includes('{'));
    expect(byId.map(label), 'the contract addresses transfers, conversions and balances by ID').toEqual(
      expect.arrayContaining([`GET ${API_PATHS.transfers}/{id}`, `POST ${API_PATHS.conversions}/{id}/reversal`, `GET ${ACCOUNTS_PATH}/{id}/balances`]),
    );
    const outcomes: string[] = [];
    const expected: string[] = [];
    const missing: string[] = [];
    for (const op of byId) {
      const theirs = await intruder.raw(op.method, concretePath(op, a.owned), bodyFor(op), idempotencyHeader(newIdempotencyKey()));
      const none = await intruder.raw(op.method, concretePath(op, absent), bodyFor(op), idempotencyHeader(newIdempotencyKey()));
      // The contract documents 403 for "another account's balances"; every other operation says "Not found or not yours".
      const documented403 = '403' in (op.spec.responses ?? {});
      outcomes.push(`${label(op)}: ${theirs.status} ${problemOf(theirs).error}`);
      expected.push(`${label(op)}: ${documented403 ? `403 ${ERROR.forbidden}` : `${none.status} ${problemOf(none).error}`}`);
      missing.push(`${label(op)}: ${documented403 ? 'n/a (TW-005)' : none.status}`);
    }
    expect(missing, 'an ID nothing has is not found').toEqual(byId.map(op => `${label(op)}: ${'403' in (op.spec.responses ?? {}) ? 'n/a (TW-005)' : 404}`));
    expect(outcomes, "another customer's resources must be indistinguishable from missing ones").toEqual(expected);
    expect(await stateOf(a.owner, a.ids), 'another customer acting on every resource by ID changed nothing').toEqual(before);
    const verified = await a.owner.transfers.authenticate(a.ids.transfer, THREE_DS.code);
    expect(verified.status, "the owner's 3-D Secure challenge is still intact").not.toBe('AWAITING_AUTHENTICATION');
  },
);

test("another customer cannot use up this customer's 3-D Secure attempts", { tag: ['@security', '@cards'] }, async ({ tideway, customer }) => {
  const { transfer } = await startTransfer(customer, { funding: 'CARD', card: 'three_d_secure' });
  const intruder = await tideway.newCustomer();
  const tries: number[] = [];
  for (let i = 0; i < THREE_DS.maxAttempts; i++) tries.push((await intruder.transfers.authenticateRaw(transfer.id, THREE_DS.wrongCode)).status);
  expect(tries).toEqual(Array<number>(THREE_DS.maxAttempts).fill(404));
  const own = await customer.transfers.authenticateRaw(transfer.id, THREE_DS.wrongCode);
  expect([own.status, problemOf(own).error, problemOf(own).attemptsLeft], "the owner's first wrong code is the first attempt counted").toEqual([
    422,
    ERROR.authenticationFailed,
    THREE_DS.maxAttempts - 1,
  ]);
});

test(
  "no list, ledger filter or account override shows one customer another customer's records",
  { tag: ['@security', '@money'] },
  async ({ tideway, customer }) => {
    const { transfer } = await startTransfer(customer);
    const conversion = await customer.conversions.create(await customer.quotes.create(defaultSend(), PAYOUT_CURRENCY));
    expect((await customer.ledger.entries(transfer.id)).length, 'the owner sees postings for its transfer').toBeGreaterThan(0);
    expect((await customer.ledger.entries(conversion.id)).length, 'the owner sees postings for its conversion').toBeGreaterThan(0);

    const intruder = await tideway.newCustomer();
    const asOwner = `?${new URLSearchParams({ [ACCOUNT_ID_FIELD]: customer.accountId })}`;
    const read = async (path: string) => (await intruder.raw('GET', path)).expect(200, `GET ${path}`);
    const seen = {
      ledgerByTransfer: await intruder.ledger.entries(transfer.id),
      ledgerByConversion: await intruder.ledger.entries(conversion.id),
      ledgerAsOwner: (await read(`${API_PATHS.ledgerEntries}${asOwner}`)).entries,
      transfersAsOwner: (await read(`${API_PATHS.transfers}${asOwner}`)).transfers,
      recipientsAsOwner: (await read(`${API_PATHS.recipients}${asOwner}`)).recipients,
      cardsAsOwner: (await read(`${API_PATHS.paymentMethods}${asOwner}`)).paymentMethods,
      reconciliationAsOwner: await read(`${API_PATHS.reconciliation}${asOwner}`),
      ownBalancesAsOwner: await read(`${ACCOUNTS_PATH}/${intruder.accountId}/balances${asOwner}`),
    };
    expect(seen).toEqual({
      ledgerByTransfer: [],
      ledgerByConversion: [],
      ledgerAsOwner: [],
      transfersAsOwner: [],
      recipientsAsOwner: [],
      cardsAsOwner: [],
      reconciliationAsOwner: await intruder.ledger.reconciliation(),
      ownBalancesAsOwner: await read(`${ACCOUNTS_PATH}/${intruder.accountId}/balances`),
    });
  },
);

// ------------------------------------------------------------------------------------------------ mass assignment

/** A valid create body per collection. A new create operation in the contract fails the test until it gets one here. */
const CREATE_BODIES: Record<string, (c: TidewayCustomer) => Promise<Record<string, unknown>>> = {
  [API_PATHS.quotes]: () => Promise.resolve({ from: DEFAULT_SEND.currency, to: PAYOUT_CURRENCY, sourceAmount: defaultSend().toMinorString() }),
  [API_PATHS.recipients]: () => Promise.resolve({ ...recipients.build() }),
  [API_PATHS.cards]: () => Promise.resolve({ ...cards.build() }),
  [API_PATHS.transfers]: async c => {
    const { quote, recipient } = await prepare(c);
    return TransfersService.body({ quote, recipientId: recipient.id });
  },
};
/** Create operations whose input the contract closes: TransferInput and CardInput (additionalProperties: false), RecipientInput ("Any other field is refused"). */
const CLOSED_INPUTS: string[] = [API_PATHS.transfers, API_PATHS.cards, API_PATHS.recipients];

/** A value of the field's type that differs from what the server chose (`honest`), so honouring it would be visible. */
function forged(doc: Doc, schema: any, honest: unknown): unknown {
  const s = resolve(doc, schema) ?? {};
  const candidates: unknown[] = s.enum
    ? [...s.enum]
    : s.type === 'integer' || s.type === 'number'
      ? [1, 2]
      : s.type === 'boolean'
        ? [true, false]
        : s.type === 'object'
          ? [{}]
          : s.type === 'array'
            ? [[]]
            : s.pattern
              ? ['1', '2']
              : [uniqueId('forged')];
  return candidates.find(v => JSON.stringify(v) !== JSON.stringify(honest)) ?? uniqueId('forged');
}

test(
  'fields the server owns (account, ID, status, price, timestamps) sent on a create are refused or ignored, never honoured',
  { tag: ['@security', '@money', '@contract'] },
  async ({ tideway, customer, contract, evidence }) => {
    const doc: Doc = contract.doc;
    const victim = await tideway.newCustomer();
    const victimBefore = await snapshot(victim);
    const before = await snapshot(customer);
    const creates = securedOperations(doc).filter(
      op => op.method === 'POST' && !op.template.includes('{') && op.spec.requestBody && Object.keys(op.spec.responses ?? {}).some(s => s.startsWith('2')),
    );
    expect(creates.map(label), 'the create operations the contract describes').toEqual(
      expect.arrayContaining([`POST ${API_PATHS.transfers}`, `POST ${API_PATHS.recipients}`, `POST ${API_PATHS.cards}`, `POST ${API_PATHS.quotes}`]),
    );

    const json = (o: any) => o?.content?.['application/json']?.schema;
    // A field some create in the contract lets the client send (fundingMethod on a transfer) is not server-owned anywhere.
    const clientFields = new Set(creates.flatMap(op => Object.keys(resolve(doc, json(op.spec.requestBody))?.properties ?? {})));

    const outcomes: string[] = [];
    const expected: string[] = [];
    const acceptedQuotes: any[] = [];
    for (const op of creates) {
      const build = CREATE_BODIES[op.template];
      if (!build) throw new Error(`${label(op)}: add a valid body to CREATE_BODIES`);
      const okStatus = Object.keys(op.spec.responses).find(s => s.startsWith('2'))!;
      const output = resolve(doc, json(op.spec.responses[okStatus]));
      const closed = CLOSED_INPUTS.includes(op.template);
      // The server's own answer to the plain request, for an open input only (a closed one is never created here).
      const honest = closed
        ? {}
        : (await customer.raw(op.method, op.template, await build(customer), idempotencyHeader(newIdempotencyKey()))).expect(Number(okStatus), label(op));
      const serverOwned = [ACCOUNT_ID_FIELD, ...Object.keys(output?.properties ?? {}).filter(f => !clientFields.has(f))];
      const base = await build(customer);
      for (const field of serverOwned) {
        const value = field === ACCOUNT_ID_FIELD ? victim.accountId : forged(doc, output.properties[field], honest[field]);
        const r = await customer.raw(op.method, op.template, { ...base, [field]: value }, idempotencyHeader(newIdempotencyKey()));
        const refused = `${label(op)} +${field}: 422 ${ERROR.unexpectedField} ${JSON.stringify([field])}`;
        const ignored = `${label(op)} +${field}: created, ${field} not taken from the client`;
        const outcome =
          r.status === 422
            ? `${label(op)} +${field}: ${r.status} ${problemOf(r).error} ${JSON.stringify(problemOf(r).detail)}`
            : r.ok && JSON.stringify(r.body?.[field]) !== JSON.stringify(value)
              ? ignored
              : `${label(op)} +${field}: ${r.status}, ${field} = ${JSON.stringify(r.body?.[field])} (sent ${JSON.stringify(value)})`;
        outcomes.push(outcome);
        expected.push(closed || outcome !== ignored ? refused : ignored);
        if (r.ok && op.template === API_PATHS.quotes) acceptedQuotes.push(r.body);
      }
    }
    expect(outcomes).toEqual(expected);
    for (const q of acceptedQuotes) expectQuoteMatches(evidence, q, expectedQuote(defaultSend(), PAYOUT_CURRENCY), `quote ${q.id} priced by the server`);
    for (const q of acceptedQuotes)
      expect((await victim.quotes.getRaw(q.id)).status, `quote ${q.id} belongs to its caller, not the account named in the body`).toBe(404);
    await expectNoFinancialChange(customer, before, 'creates carrying server-owned fields');
    await expectNoFinancialChange(victim, victimBefore, 'creates naming this account in the body');
    expect([await victim.recipients.list(), await victim.cards.list(), await victim.transfers.list()], 'nothing was created in the named account').toEqual([
      [],
      [],
      [],
    ]);
  },
);

// ------------------------------------------------------------------------------------------------ sandbox

test(
  "a customer's sandbox controls act on its own account only, even when the body names another account",
  { tag: ['@security', '@sandbox'] },
  async ({ tideway, customer, evidence }) => {
    const ownerQuote = await customer.quotes.create(defaultSend(), PAYOUT_CURRENCY);
    const ownerBefore = await snapshot(customer);
    const intruder = await tideway.newCustomer();
    const intruderQuote = await intruder.quotes.create(defaultSend(), PAYOUT_CURRENCY);
    const naming = { [ACCOUNT_ID_FIELD]: customer.accountId };

    const settings = (await intruder.raw('POST', API_PATHS.sandboxSettings, { payoutMode: PAYOUT_MODE.autoFail, ...naming })).expect(200, 'settings');
    (await intruder.raw('POST', API_PATHS.sandboxRates, { from: DEFAULT_SEND.currency, to: PAYOUT_CURRENCY, rate: MOVED_RATE, ...naming })).expect(
      200,
      'rates',
    );
    (await intruder.raw('POST', API_PATHS.sandboxClock, { advanceMs: PRICING_POLICY.quoteTtlMs + JUST_PAST_MS, ...naming })).expect(200, 'clock');
    const provisioned = (
      await tideway.platform.anonymous('POST', SANDBOX_ACCOUNTS_PATH, {
        ...naming,
        balances: [{ currency: DEFAULT_SEND.currency, amount: defaultSend().toMinorString() }],
      })
    ).expect(201, 'provision naming an existing account');

    // The levers worked, on the caller's account.
    expect([
      settings.payoutMode,
      (await intruder.quotes.create(defaultSend(), PAYOUT_CURRENCY)).rate,
      (await intruder.quotes.get(intruderQuote.id)).status,
    ]).toEqual([PAYOUT_MODE.autoFail, MOVED_RATE, 'EXPIRED']);
    // And nowhere else.
    expect(provisioned.accountId, 'provisioning never reuses an existing account').not.toBe(customer.accountId);
    expect(
      [(await customer.sandbox.settings({})).expect(200, 'read settings').payoutMode, (await customer.quotes.get(ownerQuote.id)).status],
      "the owner's settings and clock are its own",
    ).toEqual([DEFAULT_ACCOUNT_SETTINGS.payoutMode, 'QUOTED']);
    expectQuoteMatches(
      evidence,
      await customer.quotes.create(defaultSend(), PAYOUT_CURRENCY),
      expectedQuote(defaultSend(), PAYOUT_CURRENCY),
      "the owner's rate is the published one",
    );
    await expectNoFinancialChange(customer, ownerBefore, "another customer's sandbox calls naming this account");
  },
);
