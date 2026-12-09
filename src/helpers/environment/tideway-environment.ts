import type { ApiResponse } from '../../lib/http/api-response';
import type { EnvironmentDriver } from './driver';
import type { Money } from '../../utils/money/money';
import type { Settings, Transfer } from '../../utils/types';
import type { SimulatedEvent } from '../../utils/constants/lifecycle';

/**
 * Everything a Tideway test needs from an environment that is NOT the product API: an isolated funded account,
 * time, rates, and the behaviour of the third parties (issuer, sender's bank, reviewer, payout partner).
 * Tests depend on this interface, never on how an environment provides it.
 */
export interface AccountHandle {
  accountId: string;
  token: string;
}

export interface SandboxControls {
  /** How the simulated bank, reviewer, hand-off and partner behave for this account. */
  settings(s: Settings): Promise<ApiResponse<Required<Settings>>>;
  /** Moves this account's clock forward and returns its new "now". Never sleeps. */
  advanceClock(ms: number): Promise<string>;
  /** Changes one exchange rate for this account only. */
  setRate(from: string, to: string, rate: string): Promise<ApiResponse<unknown>>;
  /** Plays the sender's bank, the reviewer, the hand-off or the payout partner for one transfer. */
  simulate(transferId: string, event: SimulatedEvent, reason?: string): Promise<ApiResponse<Transfer>>;
}

/** Every capability an environment can offer. A driver declares the subset it implements. */
export const CAPABILITIES = ['accounts', 'clock', 'rates', 'third-parties', 'fixtures'] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface TidewayEnvironment extends EnvironmentDriver {
  provisionAccount(balances: readonly Money[]): Promise<AccountHandle>;
  /** The environment's published test fixtures (test cards, example recipients). Not an account control: no token. */
  fixtures(): Promise<ApiResponse<any>>;
  controls(account: AccountHandle, observe?: (t: Transfer) => void): SandboxControls;
}
