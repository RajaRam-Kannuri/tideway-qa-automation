// Rewrites every artifact of a run with secrets removed: Playwright traces (zip), the HTML report (which embeds a
// zip), JSON, JUnit, Markdown and logs.   node scripts/artifacts/redact-artifacts.ts --rules <rules.json> <dir> [dir ...]
import { parseArgs, shown } from './args.ts';
import { walkArtifacts } from './walk.ts';

const { redactor, dirs, missing } = parseArgs(process.argv.slice(2));
for (const dir of missing) console.log(`skipped ${shown(dir)}: no such folder`);
for (const dir of dirs) {
  let rewritten = 0;
  const files = walkArtifacts(
    dir,
    text => {
      const out = redactor.text(text);
      if (out === text) return undefined;
      rewritten++;
      return out;
    },
    { write: true },
  );
  console.log(`redacted ${rewritten} artifact part(s) across ${files} file(s) in ${shown(dir)}`);
}
