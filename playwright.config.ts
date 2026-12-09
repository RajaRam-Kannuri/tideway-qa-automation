import path from 'path';
import { defineConfig, devices } from '@playwright/test';
import { SETTINGS } from './src/lib/settings';
import CONVENTIONS from './src/lib/run-conventions.json';
import type { SummaryReporterOptions } from './src/lib/reporting/summary-reporter';

/**
 * Projects:
 *   unit   tests/unit: expected-value calculators, product rules and the framework's own code. No product needed.
 *   setup  scripts/global-setup.ts: Tideway is reachable, on fixed rates; downloads its contract. api, e2e and smoke depend on it.
 *   api    tests/api: money, lifecycle, integrity, security and contract through the API
 *   e2e    tests/e2e: browser journeys, what the customer sees and is charged
 *   smoke  tests/smoke: the single-file HTML build, only when STANDALONE_PAGE points at one
 *
 * Output: TEST_RESULTS_DIR (traces, failure screenshots; default test-results/) and REPORTS_DIR (HTML, JUnit, JSON,
 * summary.md; default reports/). Every tunable (browser, workers, timeouts, trace) is a setting: src/lib/settings.ts.
 * Black-box: the target is whatever runs at BASE_URL. This config never starts, builds or reads the product.
 */

/** Policy, not a tunable: a retry hides flakiness and can repeat a payment. Stability is measured with --repeat-each. */
const RETRIES = 0;

const { projects: PROJECT, reportFiles: FILES } = CONVENTIONS;

const summary: SummaryReporterOptions = {
  title: 'Tideway QA run',
  artifactsDir: SETTINGS.reports,
  summaryFile: FILES.summary,
  redactionRules: SETTINGS.redactionRules,
  contractFile: SETTINGS.contractFile,
  observedDir: SETTINGS.observedDir,
};

const browser = {
  ...devices[SETTINGS.browserDevice],
  // SECURITY: redaction cannot remove card numbers from pixels. Video is recorded because the fixtures blur card fields
  // and the developer tools on screen before the first paint (src/lib/recording-mask.ts; tests/e2e/recording-privacy
  // proves it). Screenshots in the trace and automatic screenshots stay off, deliberately not settings: failure
  // screenshots are taken by the fixture with payment fields masked. The trace keeps DOM snapshots and network,
  // redacted after the run.
  trace: { mode: SETTINGS.trace, screenshots: false, snapshots: true, sources: true },
  screenshot: 'off' as const,
  video: SETTINGS.video,
};

export default defineConfig({
  outputDir: SETTINGS.testResults,
  fullyParallel: true,
  forbidOnly: SETTINGS.ci,
  retries: RETRIES,
  workers: SETTINGS.workers,
  timeout: SETTINGS.timeouts.test,
  expect: { timeout: SETTINGS.timeouts.expect },
  reporter: [
    // GitHub's reporter writes annotations only GitHub Actions understands; everywhere else (local, GitLab) a plain list.
    [SETTINGS.githubActions ? 'github' : 'list'],
    ['html', { open: 'never', outputFolder: path.join(SETTINGS.reports, FILES.html) }],
    ['junit', { outputFile: path.join(SETTINGS.reports, FILES.junit) }],
    ['json', { outputFile: path.join(SETTINGS.reports, FILES.json) }],
    ['./src/lib/reporting/summary-reporter.ts', summary],
  ],
  use: { baseURL: SETTINGS.baseURLIfSet },
  projects: [
    { name: PROJECT.unit, testDir: 'tests/unit' },
    { name: PROJECT.setup, testDir: 'scripts', testMatch: 'global-setup.ts' },
    { name: PROJECT.api, testDir: 'tests/api', dependencies: [PROJECT.setup] },
    { name: PROJECT.e2e, testDir: 'tests/e2e', timeout: SETTINGS.timeouts.e2e, use: browser, dependencies: [PROJECT.setup] },
    ...(SETTINGS.standalonePage ? [{ name: PROJECT.smoke, testDir: 'tests/smoke', use: browser }] : []),
  ],
});
