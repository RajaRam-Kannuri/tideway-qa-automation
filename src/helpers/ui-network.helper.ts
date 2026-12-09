import { expect, type Page, type Request, type Route } from '@playwright/test';
import { ERROR } from '../utils/constants/errors';
import { API_PATHS, HEADERS, JSON_CONTENT_TYPE } from '../utils/constants/protocol';
import type { Transfer } from '../utils/types';
import type { TidewayCustomer } from './api/tideway.api';

/**
 * Recognising the page's own API calls in the browser's network traffic, and reading back what the page created.
 *   page.waitForRequest(isTransferPost)
 *   page.waitForResponse(r => isCardSavePost(r.request()))
 */

/** The part of a Playwright Request this needs, so a test double can stand in for it. */
export interface NetworkCall {
  url(): string;
  method(): string;
}

/** A predicate for "POST to this API path" (the URL must end with the path; no query string). */
export const isPostTo =
  (path: string) =>
  (r: NetworkCall): boolean =>
    r.url().endsWith(path) && r.method() === 'POST';

/** The page sending a transfer: POST /v1/transfers. */
export const isTransferPost = isPostTo(API_PATHS.transfers);
/** The page saving a card as a token: POST /v1/payment-methods/cards. */
export const isCardSavePost = isPostTo(API_PATHS.cards);
/** The page asking for a quote: POST /v1/fx/quotes. */
export const isQuotePost = isPostTo(API_PATHS.quotes);
/** The page converting between balances: POST /v1/fx/conversions. */
export const isConversionPost = isPostTo(API_PATHS.conversions);

/** The one transfer the page created, as the API reports it. Fails if the page created none or more than one. */
export async function onlyTransfer(customer: TidewayCustomer): Promise<Transfer> {
  const list = await customer.transfers.list();
  expect(list, 'the page created exactly one transfer').toHaveLength(1);
  return list[0];
}

/**
 * A failure the server (or a proxy in front of it) may answer with, injected into the page's traffic with page.route.
 * Test data, not product behaviour: `error` follows the product's envelope ({ "error": "<code>" }, contract
 * components.schemas.Error); `leak` is text that must never reach the customer (a stack trace in `message`).
 */
export interface InjectedFailure {
  status: number;
  error: string;
  headers?: Record<string, string>;
  leak?: string;
}

/** What the resilience tests inject. Test data: e2e/resilience.spec.ts. */
export const INJECTED_FAILURES = {
  internalError: {
    status: 500,
    error: ERROR.internalError,
    leak: 'TypeError: Cannot read properties of undefined (reading "id")\n    at createTransfer (/srv/transfers.js:42:7)',
  },
  unavailable: { status: 503, error: 'service_unavailable', headers: { [HEADERS.retryAfter]: '30' } },
  rateLimited: { status: 429, error: 'rate_limited', headers: { [HEADERS.retryAfter]: '30' } },
  preconditionFailed: { status: 412, error: 'precondition_failed' },
  conflict: { status: 409, error: 'conflict' },
  unauthorized: { status: 401, error: ERROR.unauthorized },
} as const satisfies Record<string, InjectedFailure>;

/** The response for an injected failure, in the product's error envelope. */
export const failureResponse = (f: InjectedFailure) => ({
  status: f.status,
  contentType: JSON_CONTENT_TYPE,
  headers: f.headers ?? {},
  body: JSON.stringify(f.leak ? { error: f.error, message: f.leak } : { error: f.error }),
});

export interface FailPostOptions {
  /** Let the request reach the server first, so it is applied, then answer with the failure. Default false. */
  applied?: boolean;
  /** Only the first POST fails; later ones go through. Default false (every POST fails until unroute). */
  once?: boolean;
}

/**
 * Answers the page's POSTs to `path` with `failure`, without touching other methods. Returns a function that removes
 * the route, for "the server recovers, the customer tries again".
 *   const recover = await failPosts(page, API_PATHS.transfers, INJECTED_FAILURES.unavailable, { applied: true });
 */
export async function failPosts(page: Page, path: string, failure: InjectedFailure, options: FailPostOptions = {}): Promise<() => Promise<void>> {
  let failed = false;
  const matches = (url: URL) => url.pathname === path;
  const handler = async (route: Route) => {
    if (route.request().method() !== 'POST' || (options.once && failed)) return route.fallback();
    failed = true;
    if (options.applied) await route.fetch();
    await route.fulfill(failureResponse(failure));
  };
  await page.route(matches, handler);
  return () => page.unroute(matches, handler);
}

/** The Idempotency-Key of every request the page sends that `matches`, in order, as the page sent them. */
export function idempotencyKeysOf(page: Page, matches: (r: Request) => boolean): string[] {
  const keys: string[] = [];
  page.on('request', r => {
    if (matches(r)) keys.push(r.headers()[HEADERS.idempotencyKey]);
  });
  return keys;
}
