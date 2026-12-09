// npm run setup: installs the browser the suite is configured to use (BROWSER, default in src/lib/run-conventions.json).
//   node scripts/install-browser.mjs [--with-deps]
import { spawnSync } from 'child_process';
import path from 'path';
import { BROWSER, CONVENTIONS, ROOT } from './run-conventions.mjs';

if (!CONVENTIONS.browsers.devices[BROWSER]) {
  console.error(`BROWSER="${BROWSER}" is not supported. Use one of: ${Object.keys(CONVENTIONS.browsers.devices).join(', ')}`);
  process.exit(2);
}
const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const r = spawnSync(process.execPath, [cli, 'install', ...process.argv.slice(2), BROWSER], { stdio: 'inherit' });
process.exit(r.status ?? 1);
