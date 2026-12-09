import { HttpSession } from '../../lib/http/http-session';
import { Money } from '../../utils/money/money';
import type { Settings, Transfer } from '../../utils/types';
import type { SimulatedEvent } from '../../utils/constants/lifecycle';
import { API_PATHS } from '../../utils/constants/protocol';
import { CAPABILITIES, type AccountHandle, type Capability, type SandboxControls, type TidewayEnvironment } from './tideway-environment';

/**
 * Tideway's sandbox: every control is a documented /v1/test-data endpoint of the published contract, scoped to the
 * caller's own account, so tests run fully in parallel with no shared state.
 */
export class SandboxDriver implements TidewayEnvironment {
  readonly name = 'sandbox';
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>(CAPABILITIES);

  constructor(private readonly http: HttpSession) {}

  async provisionAccount(balances: readonly Money[]): Promise<AccountHandle> {
    const body = { balances: balances.map(m => ({ currency: m.currency, amount: m.toMinorString() })) };
    return (await this.http.send<AccountHandle>('POST', API_PATHS.sandboxAccounts, { body })).expect(201, 'provision sandbox account');
  }

  fixtures() {
    return this.http.send<any>('GET', API_PATHS.sandboxFixtures);
  }

  controls(account: AccountHandle, observe?: (t: Transfer) => void): SandboxControls {
    const http = this.http;
    const call = <T>(method: string, path: string, body?: unknown) => http.send<T>(method, path, { token: account.token, body });
    return {
      settings: (s: Settings) => call<Required<Settings>>('POST', API_PATHS.sandboxSettings, s),
      advanceClock: async (ms: number) => (await call<{ now: string }>('POST', API_PATHS.sandboxClock, { advanceMs: ms })).expect(200, 'advance clock').now,
      setRate: (from: string, to: string, rate: string) => call<unknown>('POST', API_PATHS.sandboxRates, { from, to, rate }),
      simulate: async (transferId: string, event: SimulatedEvent, reason?: string) => {
        const res = await call<Transfer>('POST', `/v1/test-data/transfers/${transferId}/simulate`, { event, ...(reason ? { reason } : {}) });
        if (res.status === 200) observe?.(res.body);
        return res;
      },
    };
  }
}
