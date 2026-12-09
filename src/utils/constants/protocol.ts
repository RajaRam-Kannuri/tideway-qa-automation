/** The wire protocol Tideway speaks: header names, paths and ID shapes. Header names are lower case, as Node sends them. */

/** Request and response header names. */
export const HEADERS = {
  idempotencyKey: 'idempotency-key', // contract: components.parameters.IdempotencyKey
  signature: 'x-signature', // contract: POST /v1/webhooks/payouts X-Signature
  signatureTimestamp: 'x-signature-timestamp', // contract: POST /v1/webhooks/payouts X-Signature-Timestamp
  correlationId: 'x-correlation-id', // contract: info.description "Every response carries an X-Correlation-ID header"
  contentType: 'content-type', // HTTP
  authorization: 'authorization', // contract: securitySchemes.bearer
  retryAfter: 'retry-after', // HTTP (RFC 9110): sent with 429 and 503; tests: e2e/resilience.spec.ts injects it
  wwwAuthenticate: 'www-authenticate', // HTTP (RFC 9110 15.5.2, RFC 6750 3): the challenge a 401 must carry; tests: auth-and-access.spec.ts
} as const;

/** Authorization schemes. Contract: securitySchemes.bearer (type http, scheme bearer); "Basic" is the scheme the API must refuse. */
export const AUTH_SCHEME = { bearer: 'Bearer', basic: 'Basic' } as const;

/** The body field naming an account. Contract: POST /v1/fx/conversions 403 "accountId in the body is not the caller". */
export const ACCOUNT_ID_FIELD = 'accountId';

/** The account collection, under which balances live. Contract: /v1/accounts/{id}/balances. */
export const ACCOUNTS_PATH = '/v1/accounts';

/** The only body type the API sends and accepts. Contract: every requestBody and response is application/json. */
export const JSON_CONTENT_TYPE = 'application/json';

/** Prefix of the correlation IDs this suite sends ("tw-<test>-<repeat>"). Test data: src/fixtures/api.fixture.ts. */
export const CORRELATION_PREFIX = 'tw-';

/** Resource ID prefixes the product returns, and the one this suite uses for partner event IDs. Tests and helpers. */
export const ID_PREFIX = {
  transfer: 'trf_', // tests: contract.spec.ts
  recipient: 'rcp_', // tests: recipients.spec.ts
  paymentMethod: 'pm_', // tests: cards.spec.ts
  payout: 'po_', // tests: partner-webhooks / transfer-lifecycle
  investigationCase: 'case_', // tests: transfer-lifecycle.spec.ts
  testEvent: 'evt_test', // test data: PayoutPartner.newEventId() (src/helpers/api/payout-partner.ts)
} as const;

/** Every product route lives under this prefix (contract paths). */
export const API_PREFIX = '/v1/';
/** Liveness probe (contract: GET /health). */
export const HEALTH_PATH = '/health';
/** Published rates and currencies (contract: GET /v1/fx/rates). */
export const RATES_PATH = '/v1/fx/rates';
/** Sandbox: create a funded account (contract: POST /v1/test-data/accounts). */
export const SANDBOX_ACCOUNTS_PATH = '/v1/test-data/accounts';

/** Collection paths without IDs, as a page's network calls end. Contract paths. */
export const API_PATHS = {
  transfers: '/v1/transfers',
  cards: '/v1/payment-methods/cards',
  paymentMethods: '/v1/payment-methods',
  recipients: '/v1/recipients',
  quotes: '/v1/fx/quotes',
  conversions: '/v1/fx/conversions',
  rates: RATES_PATH,
  config: '/v1/config',
  ledgerEntries: '/v1/ledger/entries',
  reconciliation: '/v1/ledger/reconciliation',
  payoutWebhook: '/v1/webhooks/payouts',
  sandboxAccounts: SANDBOX_ACCOUNTS_PATH,
  sandboxSettings: '/v1/test-data/settings',
  sandboxClock: '/v1/test-data/clock',
  sandboxRates: '/v1/test-data/rates',
  sandboxFixtures: '/v1/test-data/fixtures',
  health: HEALTH_PATH,
  contract: '/openapi.yaml',
} as const;

/**
 * A path segment that is a resource ID ("/trf_abc123"), as normalisePath replaces it with "/{id}".
 * Copied from src/lib/contract/validator.ts. Global: use it with String.replace, not RegExp.test (which keeps state).
 */
export const ID_PATH_PATTERN = /\/[a-z]+_[A-Za-z0-9_]+/g;

/**
 * Standard HTTP headers the protocol tests send or look for. The contract names none of them, so each comes from the
 * HTTP specification: conditional requests (RFC 9110 §13), Allow (RFC 9110 §10.2.1), Retry-After (RFC 6585 §4) and
 * CORS (Fetch standard). Lower case, as Node sends them. Tests: api/http-protocol.spec.ts.
 */
export const HTTP_HEADERS = {
  etag: 'etag',
  ifMatch: 'if-match',
  ifNoneMatch: 'if-none-match',
  allow: 'allow',
  retryAfter: 'retry-after',
  origin: 'origin',
  accessControlRequestMethod: 'access-control-request-method',
  accessControlRequestHeaders: 'access-control-request-headers',
  accessControlAllowOrigin: 'access-control-allow-origin',
  accessControlAllowCredentials: 'access-control-allow-credentials',
} as const;

/** Body types that are not JSON, for the Content-Type tests. HTTP media types (tests: api/http-protocol.spec.ts). */
export const NON_JSON_CONTENT_TYPES = { form: 'application/x-www-form-urlencoded', xml: 'application/xml' } as const;

/**
 * A request body far larger than any valid request (the largest, a recipient, is well under 1 KiB). Common JSON API
 * limits are 100 KiB to 1 MiB; 5 MiB is past all of them. Tests: api/http-protocol.spec.ts (TW-111).
 */
export const OVERSIZED_BODY_BYTES = 5 * 1024 * 1024;
/**
 * Resource ID lengths for the long-URL tests. Tests (probed): an ID of 8,000 characters still reaches the API and is
 * answered 404; one of 20,000 makes the request line larger than the server's header limit (answered 431, no body).
 */
export const LONG_ID_LENGTH = 8_000;
export const OVERLONG_ID_LENGTH = 20_000;
/** The shape of every error code. Contract: components.schemas.Error.properties.error.pattern. */
export const ERROR_CODE_PATTERN = /^[a-z0-9_]+$/;
