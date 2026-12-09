import { ApiService } from '../../lib/http/api-service';

/** The unauthenticated surface: health, published configuration, rates, the contract, and raw access for protocol tests. */
export class PlatformService extends ApiService {
  health() {
    return this.request<{ ok: boolean }>('GET', '/health');
  }
  config() {
    return this.request<any>('GET', '/v1/config');
  }
  rates() {
    return this.request<any>('GET', '/v1/fx/rates');
  }
  openapi() {
    return this.request<string>('GET', '/openapi.yaml');
  }
  /** Any request with no credentials, for tests about authentication, routing and headers. */
  anonymous(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<any>(method, path, { body, headers, token: null });
  }
  /** Any request with a given token (another customer's, an expired one, a malformed one). */
  withToken(token: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<any>(method, path, { body, headers, token });
  }
}
