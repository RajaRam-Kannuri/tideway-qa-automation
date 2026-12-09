import fs from 'fs';
import path from 'path';
import { createRedactor, type Redactor, type RedactionRules } from '../../src/lib/redaction/redactor.ts';

/**
 * `--rules <file> <dir> [dir ...]`: the redaction rules and the folders to process. The folders are always named by the
 * caller (npm run artifacts:* passes the configured TEST_RESULTS_DIR and REPORTS_DIR, see scripts/artifacts.mjs), so
 * this script assumes no layout. Folders that do not exist are reported in `missing` and skipped, so a run that
 * produced no output is not an error.
 */
export function parseArgs(argv: string[]): { redactor: Redactor; dirs: string[]; missing: string[] } {
  const i = argv.indexOf('--rules');
  const rest = argv.filter((_, j) => j !== i && j !== i + 1);
  if (i < 0 || !argv[i + 1] || !rest.length) {
    console.error('Usage: --rules <redaction-rules.json> <dir> [dir ...]');
    process.exit(2);
  }
  const rules = JSON.parse(fs.readFileSync(argv[i + 1], 'utf8')) as RedactionRules;
  const all = [...new Set(rest.map(d => path.resolve(d)))];
  return { redactor: createRedactor(rules), dirs: all.filter(d => fs.existsSync(d)), missing: all.filter(d => !fs.existsSync(d)) };
}

/** A folder as printed in logs: relative to where the command ran. */
export const shown = (dir: string): string => path.relative(process.cwd(), dir) || '.';
