import type { CallRecord } from './call-log';

/** A precondition call that did not return what the test needed. Names the call and its correlation ID. */
export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly purpose: string,
    readonly expected: number,
    readonly response: ApiResponse,
  ) {
    super(
      `${purpose}: expected HTTP ${expected} from ${response.call.method} ${response.call.path}, got ${response.status} ` +
        `${JSON.stringify(response.call.response)} [correlation ${response.correlationId}]`,
    );
  }
}

/**
 * A response as tests see it: status, parsed body (JSON, or text when not JSON), headers and the call record.
 * `.expect(status, purpose)` is for setup steps: it returns the body, or throws ApiError naming the call.
 */
export class ApiResponse<T = unknown> {
  constructor(
    readonly status: number,
    readonly body: T,
    readonly headers: Headers,
    readonly correlationId: string,
    readonly call: CallRecord,
  ) {}

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }

  expect(status: number, purpose = 'setup step'): T {
    if (this.status !== status) throw new ApiError(purpose, status, this);
    return this.body;
  }
}
