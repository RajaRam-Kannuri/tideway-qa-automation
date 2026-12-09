import fs from 'fs';
import path from 'path';
import { defineSettings, setting, SettingsError } from '../utils/define-settings';
import CONVENTIONS from './run-conventions.json';

/**
 * Tideway settings. The only module in this layer that reads the environment.
 *
 * The framework treats Tideway as a black box. Nothing about where Tideway runs is written in code: the instance, its
 * contract and its webhook secret come from .env (copy .env.example) or from the shell / CI variables.
 *
 *   BASE_URL             instance under test                                       required for api/e2e
 *   CONTRACT_URL         where its OpenAPI contract is: a URL or a file path; may use ${BASE_URL}   required for api/e2e
 *   WEBHOOK_SECRET       payout-partner webhook secret                              required for api/e2e
 *   TEST_ENV             sandbox | remote: how test data, time and third parties are controlled   default sandbox
 *   STANDALONE_PAGE      path or URL of the single-file HTML build; its smoke runs only when set
 *   REPORTS_DIR          where a run writes reports and evidence                    default reports/
 *   TEST_RESULTS_DIR     Playwright's per-test output (traces, failure screenshots) default test-results/
 *   TIDEWAY_BUILD_LABEL  which build is under test, printed in evidence             default "stable"
 *   CONTRACT             "off" disables response validation (for diagnosing, never in CI)
 *   BROWSER              chromium | firefox | webkit, for e2e and smoke             default chromium
 *   WORKERS              parallel workers: a number or a percentage of CPU cores    default Playwright's (half the cores)
 *   TEST_TIMEOUT_MS      per-test timeout                                           default 30000
 *   E2E_TIMEOUT_MS       per-test timeout for browser journeys                      default 45000
 *   EXPECT_TIMEOUT_MS    how long a web-first assertion keeps retrying              default 7000
 *   TRACE                retain-on-failure | retain-on-first-failure | on | off     default retain-on-failure
 *   VIDEO                on | retain-on-failure | off, for browser tests            default on
 *   CI                   set by CI systems: forbids .only
 *   GITHUB_ACTIONS       set by GitHub Actions: adds its annotation reporter
 *
 * Names shared with the plain-Node scripts (output folders, report file names, tags, project names, browsers) live in
 * ./run-conventions.json.
 */
const ROOT = path.resolve(__dirname, '..', '..');

// Values in a local .env (copied from .env.example) apply unless the variable is already set in the shell or CI.
if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));

export type Browser = keyof typeof CONVENTIONS.browsers.devices;
const BROWSERS = Object.keys(CONVENTIONS.browsers.devices) as [Browser, ...Browser[]];
const TRACE_MODES = ['retain-on-failure', 'retain-on-first-failure', 'on', 'off'] as const;
const VIDEO_MODES = ['on', 'retain-on-failure', 'off'] as const;

const env = defineSettings({
  BASE_URL: setting.optionalUrl(),
  CONTRACT_URL: setting.optional(),
  WEBHOOK_SECRET: setting.optional(),
  TEST_ENV: setting.oneOf(['sandbox', 'remote'], 'sandbox'),
  STANDALONE_PAGE: setting.optional(),
  REPORTS_DIR: setting.text(path.join(ROOT, CONVENTIONS.outputDirs.reports)),
  TEST_RESULTS_DIR: setting.text(path.join(ROOT, CONVENTIONS.outputDirs.testResults)),
  TIDEWAY_BUILD_LABEL: setting.text('stable'),
  CONTRACT: setting.oneOf(['on', 'off'], 'on'),
  BROWSER: setting.oneOf(BROWSERS, CONVENTIONS.browsers.default as Browser),
  WORKERS: setting.optional(),
  TEST_TIMEOUT_MS: setting.text('30000'),
  E2E_TIMEOUT_MS: setting.text('45000'),
  EXPECT_TIMEOUT_MS: setting.text('7000'),
  TRACE: setting.oneOf(TRACE_MODES, 'retain-on-failure'),
  VIDEO: setting.oneOf(VIDEO_MODES, 'on'),
  CI: setting.flag(),
  GITHUB_ACTIONS: setting.flag(),
});

function positiveInt(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new SettingsError(`${name} must be a positive whole number, got "${value}".`);
  return n;
}
/** A worker count ("4") or a share of the CPU cores ("50%"), as Playwright's `workers` accepts; unset: Playwright decides. */
function workers(value: string | undefined): number | string | undefined {
  if (value === undefined) return undefined;
  if (/^\d+%$/.test(value)) return value;
  return positiveInt('WORKERS', value);
}

const standalonePage = (v: string | undefined) => (!v ? undefined : /^(https?|file):\/\//.test(v) ? v : 'file://' + path.resolve(v));
const reports = path.resolve(env.REPORTS_DIR);
/** A URL stays as it is; anything else is a file path, relative to the project root. */
const urlOrPath = (v: string | undefined) => (!v || /^https?:\/\//.test(v) ? v : path.resolve(ROOT, v.replace(/^file:\/\//, '')));
// CONTRACT_URL may say ${BASE_URL}, so the contract always comes from the instance under test (planted-defect runs
// point BASE_URL at other instances).
const contractSource = urlOrPath(env.BASE_URL ? env.CONTRACT_URL?.replaceAll('${BASE_URL}', env.BASE_URL) : env.CONTRACT_URL);

/**
 * Settings only api/e2e need. Unset is allowed until something uses them, so unit tests run without any product
 * configured; the first use (global setup, before any product test) stops the run and says what to set.
 */
function required(name: string, value: string | undefined): string {
  if (!value) throw new SettingsError(`${name} is not set. Add it to .env (copy .env.example), or set it in the shell or CI variables.`);
  return value;
}

export const SETTINGS = Object.freeze({
  root: ROOT,
  get baseURL(): string {
    return required('BASE_URL', env.BASE_URL);
  },
  /** Where the contract comes from: an http(s) URL, or an absolute file path. */
  get contractSource(): string {
    return required('CONTRACT_URL', contractSource);
  },
  get webhookSecret(): string {
    return required('WEBHOOK_SECRET', env.WEBHOOK_SECRET);
  },
  /** For playwright.config.ts, which loads before any test and must not fail when only unit tests run. */
  baseURLIfSet: env.BASE_URL,
  testEnv: env.TEST_ENV,
  standalonePage: standalonePage(env.STANDALONE_PAGE),
  /** Reports and evidence: HTML, JUnit, JSON, summary.md, the downloaded contract. */
  reports,
  /** File names inside `reports`, the same in the config, the summary reporter, global setup, scripts and CI. */
  reportFiles: Object.freeze({ ...CONVENTIONS.reportFiles }),
  /** Playwright's per-test output: traces, videos and failure screenshots. */
  testResults: path.resolve(env.TEST_RESULTS_DIR),
  buildLabel: env.TIDEWAY_BUILD_LABEL,
  contractChecks: env.CONTRACT === 'on',
  /** The browser for e2e and smoke, and the Playwright device profile it maps to (the one place that mapping is read). */
  browser: env.BROWSER,
  browserDevice: CONVENTIONS.browsers.devices[env.BROWSER],
  workers: workers(env.WORKERS),
  timeouts: Object.freeze({
    test: positiveInt('TEST_TIMEOUT_MS', env.TEST_TIMEOUT_MS),
    e2e: positiveInt('E2E_TIMEOUT_MS', env.E2E_TIMEOUT_MS),
    expect: positiveInt('EXPECT_TIMEOUT_MS', env.EXPECT_TIMEOUT_MS),
  }),
  trace: env.TRACE,
  /** Video of browser tests. Safe to record: the fixtures blur payment data on screen (src/lib/recording-mask.ts). */
  video: env.VIDEO,
  ci: env.CI,
  githubActions: env.GITHUB_ACTIONS,
  redactionRules: path.join(ROOT, CONVENTIONS.redactionRules),
  /** A copy of the contract from CONTRACT_URL, fetched by scripts/global-setup.ts at the start of every run. */
  contractFile: path.join(reports, 'contract', 'openapi.published.yaml'),
  observedDir: path.join(reports, 'contract', 'observed'),
  /** The copy of the contract this suite was written against, kept in the repository. */
  pinnedContract: path.join(ROOT, 'src', 'data', 'openapi.pinned.yaml'),
});
