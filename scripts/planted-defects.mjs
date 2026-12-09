// Planted-defect demonstration: proves the tests catch the defects they claim to, FOR THE INTENDED REASON.
//
// Black-box: this script never starts or builds Tideway. You start the instances (however your team does) and pass
// their URLs. Each planted build must be a separate instance from the stable one.
//
//   node scripts/planted-defects.mjs --stable <stable-url> --planted refund-no-fee=<planted-url>
//   node scripts/planted-defects.mjs --stable URL --planted float=URL1 --planted dupe=URL2 ...
//   env equivalent: STABLE_URL and PLANTED_URL (for the defect named by --planted-defect, or the default one)
//   e.g. STABLE_URL=https://tideway-stable.example PLANTED_URL=https://tideway-planted.example npm run demo:planted
//
// For each planted defect:
//   1. the targeted tests run against the STABLE instance: they must all pass (the baseline)
//   2. the same tests run against the PLANTED instance: at least one must fail, and every failure must match the
//      intended reason in src/data/planted-defects.json. A failure for some other reason (setup, timeout) does not count.
// Every run has its own folder under <REPORTS_DIR>/planted/<defect>/<stable|planted>/ (reports via REPORTS_DIR,
// Playwright output via --output), so nothing touches the main run's reports or test results.
// Tests opt in with tags: { tag: planted('refund-no-fee') } (from the testkit) adds @planted:refund-no-fee.
// The suite opens a fresh isolated account per test, so an instance does not need restarting between runs.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { stripVTControlCharacters } from 'util';
import { CONVENTIONS, REPORTS_DIR, ROOT } from './run-conventions.mjs';

const { tags: TAGS, projects: PROJECTS, reportFiles: FILES } = CONVENTIONS;

/** Defect -> what it breaks, and the failure message that proves the right test caught it for the right reason. */
const PLANTED = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'planted-defects.json'), 'utf8'));
const DEFECTS = Object.fromEntries(Object.entries(PLANTED.defects).map(([bug, d]) => [bug, { what: d.what, reason: new RegExp(d.reason) }]));

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const stableURL = (opt('--stable') ?? process.env.STABLE_URL ?? '').replace(/\/$/, '');
const targets = [];
args.forEach((a, i) => {
  if (a === '--planted') {
    const [bug, url] = (args[i + 1] ?? '').split(/=(.*)/s);
    targets.push({ bug, url: url?.replace(/\/$/, '') });
  }
});
if (!targets.length && process.env.PLANTED_URL)
  targets.push({ bug: opt('--planted-defect') ?? PLANTED.default, url: process.env.PLANTED_URL.replace(/\/$/, '') });

const usage = [
  'Usage: node scripts/planted-defects.mjs --stable <url> --planted <defect>=<url> [--planted <defect>=<url> ...]',
  `   or: STABLE_URL=<url> PLANTED_URL=<url> node scripts/planted-defects.mjs [--planted-defect <defect>]   (default defect: ${PLANTED.default})`,
  'The URLs are Tideway instances your team runs; this script never starts one.',
  `Defects: ${Object.keys(DEFECTS).join(', ')}`,
].join('\n');
if (!stableURL || !targets.length) {
  console.error(usage);
  process.exit(2);
}
for (const t of targets) {
  if (!DEFECTS[t.bug]) {
    console.error(`Unknown defect "${t.bug}".\n${usage}`);
    process.exit(2);
  }
  if (!t.url) {
    console.error(`No URL for planted defect "${t.bug}".\n${usage}`);
    process.exit(2);
  }
  if (t.url === stableURL) {
    console.error(`The planted instance for "${t.bug}" is the stable instance (${t.url}): they must be different instances.`);
    process.exit(2);
  }
}
for (const url of new Set([stableURL, ...targets.map(t => t.url)])) {
  const ok = await fetch(url).then(
    () => true, // any HTTP answer means something is listening; global setup then checks it properly
    () => false,
  );
  if (!ok) {
    console.error(`No Tideway instance answers at ${url}`);
    process.exit(2);
  }
}

const OUT = path.join(REPORTS_DIR, CONVENTIONS.outputDirs.planted);
fs.rmSync(OUT, { recursive: true, force: true });

function runTests(baseURL, grep, label, dir) {
  const started = Date.now();
  const r = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      `--project=${PROJECTS.api}`,
      '--grep',
      grep,
      '--grep-invert',
      TAGS.knownDefect,
      '--output',
      path.join(dir, CONVENTIONS.outputDirs.testResults),
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: { ...process.env, BASE_URL: baseURL, REPORTS_DIR: dir, TIDEWAY_BUILD_LABEL: label, CI: '', PLAYWRIGHT_HTML_OPEN: 'never' },
    },
  );
  const results = JSON.parse(fs.readFileSync(path.join(dir, FILES.json), 'utf8'));
  const tests = [];
  const walk = s => {
    for (const spec of s.specs ?? [])
      for (const t of spec.tests) {
        if (t.projectName === PROJECTS.setup) continue;
        const res = t.results.at(-1);
        tests.push({
          title: spec.title,
          status: res?.status,
          errors: (res?.errors ?? []).map(e => stripVTControlCharacters(e.message ?? '')).join('\n'),
        });
      }
    (s.suites ?? []).forEach(walk);
  };
  results.suites.forEach(walk);
  return { exit: r.status, ms: Date.now() - started, tests };
}

const rows = [];
for (const { bug, url } of targets) {
  const d = DEFECTS[bug],
    grep = `${TAGS.planted}${bug}`;
  const baseline = runTests(stableURL, grep, 'stable', path.join(OUT, bug, 'stable'));
  const planted = runTests(url, grep, `planted BUG=${bug}`, path.join(OUT, bug, 'planted'));
  const failed = planted.tests.filter(t => t.status !== 'passed');
  const intended = failed.filter(t => d.reason.test(t.errors));
  const baselineGreen = baseline.tests.length > 0 && baseline.tests.every(t => t.status === 'passed');
  const verdict = !baselineGreen ? 'BASELINE NOT GREEN' : !failed.length ? 'SURVIVED' : intended.length ? 'caught (intended reason)' : 'failed, wrong reason';
  rows.push({
    bug,
    what: d.what,
    tests: planted.tests.length,
    baseline: `${baseline.tests.filter(t => t.status === 'passed').length}/${baseline.tests.length} pass`,
    planted: `${failed.length}/${planted.tests.length} fail`,
    intended: intended.length,
    verdict,
    example: (intended[0] ?? failed[0])?.errors.split('\n').find(l => d.reason.test(l)) ?? (intended[0] ?? failed[0])?.errors.split('\n')[0] ?? '',
  });
  console.log(`${verdict.padEnd(26)} ${bug.padEnd(20)} stable ${rows.at(-1).baseline}, planted ${rows.at(-1).planted}`);
}

const caught = rows.filter(r => r.verdict.startsWith('caught')).length;
const md = [
  `# Planted-defect run`,
  '',
  `${caught} of ${rows.length} planted defects caught for the intended reason. Each planted build was a separate instance; the same tests ran first against the stable instance (${stableURL}).`,
  '',
  '| Planted defect | What it breaks | Stable build | Planted build | Verdict | Failure message that proves it |',
  '|---|---|---|---|---|---|',
  ...rows.map(r => `| \`${r.bug}\` | ${r.what} | ${r.baseline} | ${r.planted} | ${r.verdict} | ${r.example.trim().replace(/\|/g, '\\|').slice(0, 160)} |`),
  '',
].join('\n');
fs.mkdirSync(OUT, { recursive: true });
const summaryFile = path.join(OUT, FILES.summary);
fs.writeFileSync(summaryFile, md);
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(rows, null, 2));
console.log(`\n${caught} of ${rows.length} planted defects caught for the intended reason. Report: ${path.relative(process.cwd(), summaryFile)}`);
if (targets.length === 1) {
  const s = path.join(OUT, targets[0].bug, 'planted', FILES.summary);
  if (fs.existsSync(s)) console.log('\n--- failure evidence from the planted build ---\n' + fs.readFileSync(s, 'utf8').split('## Known product defects')[0]);
}
process.exit(caught === rows.length ? 0 : 1);
