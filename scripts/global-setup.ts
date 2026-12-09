import fs from 'fs';
import path from 'path';
import { test as setup } from '@playwright/test';
import { downloadContract } from '../src/lib/contract/download';
import { SETTINGS } from '../src/lib/settings';
// Global setup is where the run meets the product, so it may use helpers (the product's preflight check).
import { checkFixedRates } from '../src/helpers/environment/preflight';

/**
 * Global setup. Runs once before the api, e2e and smoke projects (a Playwright project dependency), not before
 * unit tests, so `npm run verify` needs no running product.
 *  1. Tideway must be reachable at BASE_URL. The framework never starts it.
 *  2. The deterministic suites need fixed rates (src/helpers/environment/preflight.ts): live rates would make every
 *     exact-amount test fail, and fail for the wrong reason, so the run stops here with an explanation instead.
 *  3. Downloads the contract the instance publishes, so responses are validated against what this build claims.
 *  4. Starts a fresh contract-observation log for the coverage report.
 */
async function checkInstance(): Promise<void> {
  const rateSource = await checkFixedRates(SETTINGS.baseURL);
  fs.mkdirSync(SETTINGS.reports, { recursive: true });
  try {
    await downloadContract(SETTINGS.contractSource, SETTINGS.contractFile);
  } catch (e) {
    throw new Error(`${(e as Error).message} Check CONTRACT_URL.`);
  }
  fs.rmSync(SETTINGS.observedDir, { recursive: true, force: true });
  fs.mkdirSync(SETTINGS.observedDir, { recursive: true });
  fs.writeFileSync(
    path.join(SETTINGS.reports, SETTINGS.reportFiles.run),
    JSON.stringify(
      {
        baseURL: SETTINGS.baseURL,
        contract: SETTINGS.contractSource,
        build: SETTINGS.buildLabel,
        environment: SETTINGS.testEnv,
        startedAt: new Date().toISOString(),
        rateSource,
      },
      null,
      2,
    ),
  );
}

setup('Tideway is reachable, on fixed rates, and its published contract is downloaded', async () => {
  await checkInstance();
});
