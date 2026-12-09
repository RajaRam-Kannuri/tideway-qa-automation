// The configured output folders and shared names, for the plain-Node scripts (they cannot import src/lib/settings.ts).
// Same sources and precedence as src/lib/settings.ts: the shell / CI environment, then a local .env, then the defaults
// in src/lib/run-conventions.json. A relative folder is resolved against the current directory, as settings does.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));

export const CONVENTIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'lib', 'run-conventions.json'), 'utf8'));

const setting = name => process.env[name]?.trim() || undefined;
const dir = (name, fallback) => (setting(name) ? path.resolve(setting(name)) : path.join(ROOT, fallback));

export const REPORTS_DIR = dir('REPORTS_DIR', CONVENTIONS.outputDirs.reports);
export const TEST_RESULTS_DIR = dir('TEST_RESULTS_DIR', CONVENTIONS.outputDirs.testResults);
export const BROWSER = setting('BROWSER') ?? CONVENTIONS.browsers.default;
export const REDACTION_RULES = path.join(ROOT, CONVENTIONS.redactionRules);
