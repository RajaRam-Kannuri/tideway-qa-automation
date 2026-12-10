import path from 'path';
import { test, expect } from '@playwright/test';
import CONVENTIONS from '@tideway/lib/run-conventions.json';
import { defineDefects } from '@tideway/lib/known-defect';
import { loadRedactor } from '@tideway/lib/redaction/load-rules';
import { ANNOTATIONS, TITLE_SEPARATOR, defectAnnotation } from '@tideway/lib/reporting/conventions';
import {
  DEFECT_STATUS,
  FRAMEWORK_NAMES,
  HISTORY_LIMIT,
  VERDICT,
  analyse,
  mergeHistory,
  parseDefect,
  parseHistory,
  type RunRecord,
} from '../../../scripts/dashboard/model.mjs';
import { renderDashboard, safeHref } from '../../../scripts/dashboard/render.mjs';

// The published dashboard (scripts/dashboard.mjs) must count a run the way the suite judges it, keep a bounded history,
// and never let a test title or URL from results.json become markup.

// EX-9 below is an example, not a product defect: drop its annotation so the run summary lists only real defects.
test.afterEach(() => {
  const annotations = test.info().annotations;
  for (let i = annotations.length - 1; i >= 0; i--) if (annotations[i].type === ANNOTATIONS.knownDefect) annotations.splice(i, 1);
});

const P = CONVENTIONS.projects;
const OPTIONS = { projectOrder: Object.values(P), setupProject: P.setup };
const DEFECT = { severity: 'major', title: 'Totals are off by one', evidence: 'docs/defects.md#ex-1' };
const defectNote = (id: string) => ({ type: ANNOTATIONS.knownDefect, description: defectAnnotation(id, DEFECT) });

type Result = { status: string; duration: number; errors?: { message: string }[] };
const result = (status: string, duration: number, error?: string): Result => ({ status, duration, errors: error ? [{ message: error }] : [] });
const spec = (
  id: string,
  title: string,
  project: string,
  outcome: string,
  results: Result[],
  extra: { expectedStatus?: string; annotations?: { type: string; description?: string }[] } = {},
) => ({
  id,
  title,
  file: `${project}.spec.ts`,
  line: 1,
  tags: [],
  tests: [{ projectName: project, expectedStatus: extra.expectedStatus ?? 'passed', annotations: extra.annotations ?? [], status: outcome, results }],
});
/** Titles are the describe path and the test title, as the summary reporter prints them. */
const inGroup = (title: string) => `group${TITLE_SEPARATOR}${title}`;
const report = (specs: unknown[], startTime = '2026-01-02T03:04:05.000Z') => ({
  suites: [{ title: 'fixture.spec.ts', file: 'fixture.spec.ts', specs: [], suites: [{ title: 'group', specs }] }],
  errors: [],
  stats: { startTime, duration: 12_345 },
});

const MIXED = report([
  spec('t-pass', 'adds two numbers', P.unit, 'expected', [result('passed', 50)]),
  spec('t-known', 'refund keeps the fee', P.api, 'expected', [result('failed', 400, 'Error: total is off by one')], {
    expectedStatus: 'failed',
    annotations: [defectNote('EX-1')],
  }),
  spec('t-fixed', 'refund total', P.api, 'unexpected', [result('failed', 300, 'Error: EX-2 no longer reproduces. Confirm the fix.')], {
    annotations: [defectNote('EX-2')],
  }),
  spec('t-changed', 'refund status', P.api, 'unexpected', [result('failed', 200, 'Error: EX-3: failed, but not with the documented symptom')], {
    annotations: [defectNote('EX-3')],
  }),
  spec('t-bad', 'sends money', P.api, 'unexpected', [result('failed', 900, 'Error: expected 200\nreceived 500')]),
  spec('t-flaky', 'shows the receipt', P.e2e, 'flaky', [result('failed', 700, 'Timeout'), result('passed', 600)]),
  spec('t-skip', 'never ran', P.e2e, 'skipped', []),
]);

test('a run record counts passed, known defects, unexpected, flaky and skipped outcomes as the suite judges them', () => {
  const { run, knownDefects, failures, slowest } = analyse(MIXED, { commit: 'abc1234def', ref: 'main' }, OPTIONS);
  expect(run.counts).toEqual({ expected: 2, passed: 1, knownDefects: 1, unexpected: 3, flaky: 1, skipped: 1 });
  expect(run.verdict).toBe(VERDICT.failed);
  expect(run).toMatchObject({ timestamp: '2026-01-02T03:04:05.000Z', commit: 'abc1234def', ref: 'main', durationMs: 12_345 });
  expect(Object.keys(run.projects)).toEqual([P.unit, P.api, P.e2e]);
  expect(run.projects[P.api]).toEqual({ expected: 1, passed: 0, knownDefects: 1, unexpected: 3, flaky: 0, skipped: 0, durationMs: 1800 });
  expect(knownDefects.map(d => [d.id, d.severity, d.title, d.status])).toEqual([
    ['EX-1', DEFECT.severity, DEFECT.title, DEFECT_STATUS.open],
    ['EX-2', DEFECT.severity, DEFECT.title, DEFECT_STATUS.fixed],
    ['EX-3', DEFECT.severity, DEFECT.title, DEFECT_STATUS.changed],
  ]);
  expect(failures.map(f => [f.title, f.error])).toEqual([
    [inGroup('refund total'), 'Error: EX-2 no longer reproduces. Confirm the fix.'],
    [inGroup('refund status'), 'Error: EX-3: failed, but not with the documented symptom'],
    [inGroup('sends money'), 'Error: expected 200'],
    [inGroup('shows the receipt'), 'Timeout'],
  ]);
  expect(slowest[0]).toMatchObject({ title: inGroup('shows the receipt'), durationMs: 1300 });
});

test('only known defects failing for their documented reason keep a run green', () => {
  const green = report([
    spec('t-pass', 'adds two numbers', P.unit, 'expected', [result('passed', 50)]),
    spec('t-known', 'refund keeps the fee', P.api, 'expected', [result('failed', 400, 'off by one')], {
      expectedStatus: 'failed',
      annotations: [defectNote('EX-1')],
    }),
  ]);
  expect(analyse(green, {}, OPTIONS).run.verdict).toBe(VERDICT.passed);
  const contractBreak = report([
    spec('t-known', 'refund keeps the fee', P.api, 'expected', [result('failed', 400, 'off by one')], {
      expectedStatus: 'failed',
      annotations: [defectNote('EX-1'), { type: ANNOTATIONS.contractViolation }],
    }),
  ]);
  expect(analyse(contractBreak, {}, OPTIONS).knownDefects[0].status).toBe(DEFECT_STATUS.changed);
});

test('a failed setup project fails the run; no results at all is incomplete', () => {
  const setupFailed = analyse(
    report([
      spec('t-setup', 'Tideway is reachable', P.setup, 'unexpected', [result('failed', 30, 'Error: live rates')]),
      spec('t-api', 'sends money', P.api, 'skipped', []),
    ]),
    {},
    OPTIONS,
  );
  expect(setupFailed.setupFailed).toBe(true);
  expect(setupFailed.run.verdict).toBe(VERDICT.failed);
  expect(setupFailed.run.counts).toMatchObject({ unexpected: 1, skipped: 1, expected: 0 });

  expect(analyse(undefined, {}, OPTIONS).run.verdict).toBe(VERDICT.incomplete);
  expect(analyse(report([spec('t-api', 'sends money', P.api, 'skipped', [])]), {}, OPTIONS).run.verdict).toBe(VERDICT.incomplete);
});

const runAt = (i: number, commit = `c${i}`): RunRecord => ({
  ...analyse(MIXED, { commit }, OPTIONS).run,
  timestamp: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString(),
});

test(`history keeps the newest ${HISTORY_LIMIT} runs, oldest first, with this run last and not duplicated`, () => {
  const previous = Array.from({ length: HISTORY_LIMIT + 10 }, (_, i) => runAt(i)).reverse();
  const current = runAt(HISTORY_LIMIT + 10);
  const merged = mergeHistory(previous, current);
  expect(merged).toHaveLength(HISTORY_LIMIT);
  expect(merged.at(-1)).toEqual(current);
  expect(merged[0].commit).toBe('c11');
  expect(merged.map(r => Date.parse(r.timestamp))).toEqual([...merged.map(r => Date.parse(r.timestamp))].sort((a, b) => a - b));
  // Re-running the dashboard for the same run replaces its entry instead of adding a second one.
  expect(mergeHistory(merged, current)).toEqual(merged);
});

test('an unreadable previous history starts afresh and malformed entries are dropped', () => {
  expect(parseHistory('not json')).toEqual([]);
  expect(parseHistory('{"unexpected": true}')).toEqual([]);
  expect(parseHistory('null')).toEqual([]);
  const good = runAt(1);
  const mixed = JSON.stringify([good, { bogus: true }, { ...good, timestamp: 'yesterday' }, { ...good, counts: { passed: 'many' } }, null]);
  expect(parseHistory(mixed)).toEqual([good]);
  expect(mergeHistory(parseHistory('<html>404</html>'), good)).toEqual([good]);
});

test('every string from results.json is escaped, and only http(s) or relative links are emitted', () => {
  const hostile = '<script>alert(1)</script>';
  const model = analyse(
    report([
      spec('t-x', hostile, P.api, 'unexpected', [result('failed', 10, `Error: ${hostile}`)], { annotations: [defectNote('<img src=x onerror=alert(1)>')] }),
    ]),
    { commit: '"><script>', ref: hostile, runUrl: 'javascript:alert(1)' },
    OPTIONS,
  );
  const html = renderDashboard(model, [runAt(0), model.run], { title: hostile, reportHref: 'report/index.html', summaryHref: 'summary.md' });
  expect(html).not.toContain('<script');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('javascript:');
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  expect(safeHref('https://example.test/run/1')).toBe('https://example.test/run/1');
  expect(safeHref('report/index.html#?testId=a&b')).toBe('report/index.html#?testId=a&amp;b');
  expect(safeHref(' JavaScript:alert(1)')).toBe('');
});

test("the dashboard's copies of framework names match the framework", async () => {
  expect(FRAMEWORK_NAMES.knownDefectAnnotation).toBe(ANNOTATIONS.knownDefect);
  expect(FRAMEWORK_NAMES.contractViolationAnnotation).toBe(ANNOTATIONS.contractViolation);
  expect(FRAMEWORK_NAMES.titleSeparator).toBe(TITLE_SEPARATOR);
  expect(parseDefect(defectAnnotation('EX-9', DEFECT))).toEqual({ id: 'EX-9', ...DEFECT });

  const defects = defineDefects({ 'EX-9': { ...DEFECT, severity: 'minor' } });
  const fixed = await defects.knownDefect('EX-9', /off by one/, () => undefined).catch((e: Error) => e.message);
  expect(fixed).toMatch(FRAMEWORK_NAMES.defectFixed);
});

test('the published dashboard survives the secret scan unchanged: no chart coordinate reads as a card number', () => {
  // Three runs put a bar at 433.66666666666663, a 14-digit run that passes the Luhn check: the scan used to redact it.
  const history = [runAt(0), runAt(1), runAt(2)];
  const html = renderDashboard(analyse(MIXED, { commit: 'abc1234def' }, OPTIONS), history, {
    title: 'QA run',
    reportHref: 'report/index.html',
    summaryHref: 'summary.md',
  });
  const redact = loadRedactor(path.resolve(__dirname, '../../../', CONVENTIONS.redactionRules));
  expect(redact.find(html)).toEqual([]);
  expect(redact.text(html)).toBe(html);
});
