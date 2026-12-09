// After Claude edits a TypeScript or .mjs file, lint and format-check just that file and hand any problem
// straight back to Claude (exit 2), so the Definition of done is met while the change is being made.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { projectPath, readEvent } from './lib.mjs';

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const { tool_input: input = {} } = readEvent();
const file = String(input.file_path ?? '');
const rel = projectPath(file, root);
if (!/^((src|tests|scripts)\/.*\.(ts|mjs)|playwright\.config\.ts)$/.test(rel)) process.exit(0);

const bin = name => join(root, 'node_modules', '.bin', name);
if (!existsSync(bin('eslint'))) process.exit(0); // npm run setup has not been run yet

const problems = [];
for (const [tool, args] of [
  ['eslint', [file]],
  ['prettier', ['--check', file]],
]) {
  try {
    execFileSync(bin(tool), args, { cwd: root, stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    problems.push(`${tool}:\n${(e.stdout || '') + (e.stderr || '')}`.trim());
  }
}
if (problems.length) {
  process.stderr.write(`${problems.join('\n\n')}\n\nFix these before moving on (npx prettier --write ${file} fixes formatting).\n`);
  process.exit(2);
}
