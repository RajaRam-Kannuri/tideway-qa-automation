import { ApiResponse } from './api-response';
import type { CallLog, CallRecord } from './call-log';

/**
 * HTTP for an API under test, on Node's fetch.
 *
 * Why not Playwright's APIRequestContext: its traces record request headers verbatim (bearer tokens) and cannot be
 * redacted at source. This session keeps its own call log, already redacted, with a correlation ID per call; that log
 * is the API evidence. Observers (contract validation, entity tracking) see every response without any client code
 * knowing it is being observed.
 */
export interface SendOptions {
  /** Sent as "Authorization: Bearer <token>". */
  token?: string;
  /** Serialised as JSON. */
  body?: unknown;
  /** Sent byte for byte, for tests about the wire format itself (signatures, malformed JSON, key order). */
  rawBody?: string;
  headers?: Record<string, string>;
}

export interface ObservedExchange {
  call: CallRecord;
  body: unknown;
  headers: Headers;
}
export type ResponseObserver = (exchange: ObservedExchange) => void;

export interface SessionOptions {
  baseURL: string;
  log: CallLog;
  /** Applied to request and response bodies before they are stored in the call log. */
  redact: <T>(value: T) => T;
  /** The request header that carries each call's correlation ID, as the API under test names it. */
  correlationHeader: string;
  observers?: ResponseObserver[];
}

export class HttpSession {
  private readonly observers: ResponseObserver[];
  readonly correlationHeader: string;

  constructor(private readonly options: SessionOptions) {
    this.observers = [...(options.observers ?? [])];
    this.correlationHeader = options.correlationHeader.toLowerCase();
  }

  get baseURL(): string {
    return this.options.baseURL;
  }

  observe(observer: ResponseObserver): void {
    this.observers.push(observer);
  }

  async send<T = unknown>(method: string, path: string, opts: SendOptions = {}): Promise<ApiResponse<T>> {
    const [seq, correlationId] = this.options.log.nextId();
    const headers: Record<string, string> = { [this.correlationHeader]: correlationId, ...opts.headers };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let payload = opts.rawBody;
    if (payload === undefined && opts.body !== undefined) {
      payload = JSON.stringify(opts.body);
      headers['content-type'] ??= 'application/json';
    }
    const sentAt = new Date();
    const res = await fetch(this.options.baseURL + path, { method, headers, body: payload });
    const text = await res.text();
    const body = parse(text);
    const call: CallRecord = {
      seq,
      correlationId,
      method,
      path,
      status: res.status,
      ms: Date.now() - sentAt.getTime(),
      sentAt: sentAt.toISOString(),
      operation: null,
      request: this.options.redact(opts.body ?? (opts.rawBody !== undefined ? parse(opts.rawBody) : undefined)),
      response: this.options.redact(body),
    };
    this.options.log.add(call);
    for (const observe of this.observers) observe({ call, body, headers: res.headers });
    return new ApiResponse<T>(res.status, body as T, res.headers, correlationId, call);
  }
}

function parse(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
