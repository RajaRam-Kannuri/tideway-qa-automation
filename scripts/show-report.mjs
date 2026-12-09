// npm run report: opens the HTML report of the last run, from the configured REPORTS_DIR.
import { spawnSync } from 'child_process';
import path from 'path';
import { CONVENTIONS, REPORTS_DIR, ROOT } from './run-conventions.mjs';

const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const r = spawnSync(process.execPath, [cli, 'show-report', path.join(REPORTS_DIR, CONVENTIONS.reportFiles.html), ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(r.status ?? 1);
