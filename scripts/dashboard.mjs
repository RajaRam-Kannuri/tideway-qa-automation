// npm run dashboard: the published results page. Reads this run's Playwright JSON report from REPORTS_DIR and writes
//   <site>/index.html    the dashboard (self-contained: inline CSS and SVG, works offline)
//   <site>/history.json  the previous history (if readable) plus this run, newest HISTORY_LIMIT kept
// The site's report/ (Playwright HTML report) and summary.md are copied by the caller; the page links to them.
//
//   node scripts/dashboard.mjs --site <dir> [--history <prev-history.json>] [--run-url <url>] [--commit <sha>] [--ref <name>] [--title <text>]
//
// A missing or invalid previous history starts afresh. A missing results.json renders an INCOMPLETE page.
import fs from 'fs';
import path from 'path';
import { parseArgs } from 'util';
import { CONVENTIONS, REPORTS_DIR, ROOT } from './run-conventions.mjs';
import { analyse, mergeHistory, parseHistory, repoUrlOf } from './dashboard/model.mjs';
import { renderDashboard } from './dashboard/render.mjs';

/** Where the dashboard expects the rest of the site, relative to index.html. */
const SITE = { index: 'index.html', history: 'history.json', report: 'report/index.html', summary: CONVENTIONS.reportFiles.summary };

const usage =
  'Usage: node scripts/dashboard.mjs --site <dir> [--history <prev-history.json>] [--run-url <url>] [--commit <sha>] [--ref <name>] [--title <text>]';
let args;
try {
  args = parseArgs({
    options: {
      site: { type: 'string' },
      history: { type: 'string' },
      'run-url': { type: 'string' },
      commit: { type: 'string' },
      ref: { type: 'string' },
      title: { type: 'string' },
    },
  }).values;
} catch (e) {
  console.error(`${e.message}\n${usage}`);
  process.exit(2);
}
if (!args.site) {
  console.error(usage);
  process.exit(2);
}

const readIfExists = file => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

const resultsFile = path.join(REPORTS_DIR, CONVENTIONS.reportFiles.json);
let results;
const resultsText = readIfExists(resultsFile);
if (resultsText === undefined) console.warn(`dashboard: ${path.relative(process.cwd(), resultsFile)} not found; the run is shown as INCOMPLETE.`);
else {
  try {
    results = JSON.parse(resultsText);
  } catch (e) {
    console.warn(`dashboard: ${resultsFile} is not valid JSON (${e.message}); the run is shown as INCOMPLETE.`);
  }
}

const previousText = args.history ? readIfExists(args.history) : undefined;
const previous = previousText === undefined ? [] : parseHistory(previousText);
if (args.history && !previous.length) console.warn(`dashboard: no usable history at ${args.history}; starting a new history.`);

const runUrl = args['run-url'] ?? '';
const model = analyse(
  results,
  { commit: args.commit ?? '', ref: args.ref ?? '', runUrl },
  { projectOrder: Object.values(CONVENTIONS.projects), setupProject: CONVENTIONS.projects.setup },
);
const history = mergeHistory(previous, model.run);
const repo = repoUrlOf(runUrl);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// The run's title is written once, for the summary reporter (playwright.config.ts): take it from summary.md's heading.
const summaryHeading = /^# (.+?)(?::\s*\w+)?\s*$/m.exec(readIfExists(path.join(REPORTS_DIR, CONVENTIONS.reportFiles.summary)) ?? '')?.[1];

const html = renderDashboard(model, history, {
  title: args.title ?? summaryHeading ?? 'Test results',
  subtitle: pkg.description,
  reportHref: SITE.report,
  summaryHref: SITE.summary,
  commitUrl: repo && model.run.commit ? `${repo}/commit/${encodeURIComponent(model.run.commit)}` : undefined,
  generatedAt: new Date().toISOString(),
});

fs.mkdirSync(args.site, { recursive: true });
fs.writeFileSync(path.join(args.site, SITE.index), html);
fs.writeFileSync(path.join(args.site, SITE.history), JSON.stringify(history, null, 2) + '\n');
const c = model.run.counts;
console.log(
  `Dashboard: ${path.join(args.site, SITE.index)}: ${model.run.verdict} (${c.passed} passed, ${c.knownDefects} known defects, ${c.unexpected} unexpected, ${c.flaky} flaky, ${c.skipped} skipped; ${history.length} runs in history)`,
);
