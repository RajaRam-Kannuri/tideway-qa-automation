import type { HttpSession, SendOptions } from './http-session';

/**
 * Base class of the Service Object pattern: one subclass per API resource, which alone knows that resource's
 * paths, headers and field names. Tests never build a URL.
 *
 * Convention for every subclass:
 *   fooRaw(...)  sends the request and returns the ApiResponse untouched, for tests whose subject is the answer
 *                (status, error code, headers). Takes the request body as-is, so malformed input can be sent.
 *   foo(...)     a precondition: typed arguments, must succeed, returns the typed body or throws ApiError
 *                naming the call and its correlation ID. A failed setup never reads like a failed assertion.
 */
export abstract class ApiService {
  constructor(
    protected readonly http: HttpSession,
    private readonly token?: () => string | undefined,
  ) {}

  protected request<T>(method: string, path: string, opts: Omit<SendOptions, 'token'> & { token?: string | null } = {}) {
    const token = opts.token === null ? undefined : (opts.token ?? this.token?.());
    return this.http.send<T>(method, path, { ...opts, token });
  }
}
