// AGENTS.md rules 3 and 4 and tests/AGENTS.md "Forbidden": refuse an edit that would add a retry, a sleep,
// a skipped or focused test, or a bare expected failure. Known failures go through knownDefect() instead.
import { block, newText, projectPath, readEvent } from './lib.mjs';

const { tool_input: input = {} } = readEvent();
const file = String(input.file_path ?? '');
const rel = projectPath(file);
if (!/^(tests|src)\/.*\.(ts|mjs)$/.test(rel) && rel !== 'playwright.config.ts') process.exit(0);

// The framework's own known-defect mechanism and its tests are allowed to name test.fail().
const EXEMPT = [/^src\/lib\/known-defect\.ts$/, /^tests\/unit\/framework\//];
if (EXEMPT.some(re => re.test(rel))) process.exit(0);

const text = newText(input);
const RULES = [
  [/\bwaitForTimeout\s*\(/, 'waitForTimeout is a sleep. Use a web-first assertion, or waitForStatus with timing constants.'],
  [/\bsetTimeout\s*\(/, 'setTimeout is a sleep. Wait for the real condition instead (AGENTS.md rule 3).'],
  [/\b(test|describe)\.(skip|fixme)\s*\(/, 'Never skip a test. Record a product defect with knownDefect() (AGENTS.md "Known defects").'],
  [/\b(test|describe|it)\.only\s*\(/, '.only would silently drop every other test from the run.'],
  [/\btest\.fail\s*\(/, 'A bare test.fail() hides which assertion fails and why. Wrap the single assertion in knownDefect().'],
  [/\bretries\s*:\s*[1-9]/, 'No retries (AGENTS.md rule 3). A test that needs one has a defect or a timing assumption.'],
];
for (const [re, why] of RULES) if (re.test(text)) block(`${rel}: ${why}`);
