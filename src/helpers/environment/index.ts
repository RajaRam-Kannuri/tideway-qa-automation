import { HttpSession } from '../../lib/http/http-session';
import { selectDriver } from './driver';
import { SETTINGS } from '../../lib/settings';
import { RemoteDriver } from './remote.driver';
import { SandboxDriver } from './sandbox.driver';
import type { TidewayEnvironment } from './tideway-environment';

export * from './tideway-environment';

/** The environment named by TEST_ENV. Adding one: implement TidewayEnvironment and register it here. */
export function createEnvironment(http: HttpSession, name: string = SETTINGS.testEnv): TidewayEnvironment {
  return selectDriver<TidewayEnvironment>(name, {
    sandbox: () => new SandboxDriver(http),
    remote: () => new RemoteDriver(),
  });
}
