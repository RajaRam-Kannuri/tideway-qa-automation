// npm run artifacts:redact | artifacts:scan. Runs the generic artifact scripts (scripts/artifacts/) over this run's
// configured folders, TEST_RESULTS_DIR and REPORTS_DIR, with this project's redaction rules.
//   node scripts/artifacts.mjs redact|scan [dir ...]     (folders given here replace the configured ones)
import { spawnSync } from 'child_process';
import path from 'path';
import { REDACTION_RULES, REPORTS_DIR, ROOT, TEST_RESULTS_DIR } from './run-conventions.mjs';

const SCRIPTS = { redact: 'redact-artifacts.ts', scan: 'scan-artifacts.ts' };
const [command, ...dirs] = process.argv.slice(2);
if (!SCRIPTS[command]) {
  console.error('Usage: node scripts/artifacts.mjs redact|scan [dir ...]');
  process.exit(2);
}
const r = spawnSync(
  process.execPath,
  [
    '--disable-warning=ExperimentalWarning',
    path.join(ROOT, 'scripts', 'artifacts', SCRIPTS[command]),
    '--rules',
    REDACTION_RULES,
    ...(dirs.length ? dirs : [TEST_RESULTS_DIR, REPORTS_DIR]),
  ],
  { stdio: 'inherit' },
);
process.exit(r.status ?? 1);
