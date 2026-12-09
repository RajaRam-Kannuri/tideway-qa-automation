import type { ApiResponse } from '../../lib/http/api-response';
import { CapabilityMissing } from './driver';
import type { AccountHandle, Capability, SandboxControls, TidewayEnvironment } from './tideway-environment';

/**
 * A deployed environment (staging, a partner's UAT). NOT IMPLEMENTED: this is the seam, not a working integration.
 * Nothing in this repository has been run against a deployed Tideway.
 *
 * To implement: provision accounts from a pool of pre-funded test users or an admin API; drive the partner through
 * its sandbox; use a staging-only clock hook or short real waits for expiry. Declare only the capabilities you
 * implement; tests tagged @needs:<capability> for the others are excluded with --grep-invert, never weakened.
 */
export class RemoteDriver implements TidewayEnvironment {
  readonly name = 'remote';
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>();

  provisionAccount(): Promise<AccountHandle> {
    throw new CapabilityMissing(this.name, 'accounts');
  }
  fixtures(): Promise<ApiResponse<any>> {
    throw new CapabilityMissing(this.name, 'fixtures');
  }
  controls(): SandboxControls {
    const missing = (what: Capability) => () => {
      throw new CapabilityMissing(this.name, what);
    };
    return { settings: missing('third-parties'), advanceClock: missing('clock'), setRate: missing('rates'), simulate: missing('third-parties') };
  }
}
