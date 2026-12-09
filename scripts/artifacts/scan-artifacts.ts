// Exits 1 if any artifact still contains a secret. Run after redaction and before upload; findings are printed
// masked, so the scan log is safe to publish too.   node scripts/artifacts/scan-artifacts.ts --rules <rules.json> <dir> [dir ...]
import path from 'path';
import { parseArgs, shown } from './args.ts';
import { walkArtifacts } from './walk.ts';

const { redactor, dirs, missing } = parseArgs(process.argv.slice(2));
for (const dir of missing) console.log(`skipped ${shown(dir)}: no such folder`);
const leaks: string[] = [];
let files = 0;
for (const dir of dirs) {
  files += walkArtifacts(
    dir,
    (text, where) => {
      for (const f of redactor.find(text)) leaks.push(`${path.join(shown(dir), where)}: ${f.kind} ${f.sample}`);
      return undefined;
    },
    { write: false },
  );
}
if (leaks.length) {
  console.error(`${leaks.length} secret(s) found in ${files} artifact file(s):\n  ` + [...new Set(leaks)].slice(0, 40).join('\n  '));
  process.exit(1);
}
console.log(`scan clean: no secrets in ${files} artifact file(s) under ${dirs.map(shown).join(', ') || '(no folders)'}`);
