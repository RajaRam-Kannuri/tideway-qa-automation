// The pure part of the dashboard: Playwright JSON results -> a run record and the tables the page shows; history merge.
// No file system, no environment: scripts/dashboard.mjs reads and writes, render.mjs turns the model into HTML.
// Types: model.d.mts. Tests: tests/unit/framework/dashboard.spec.ts.

/**
 * Names written by the framework's TypeScript side (src/lib/reporting/conventions.ts, src/lib/known-defect.ts), which this
 * plain-Node script cannot import. tests/unit/framework/dashboard.spec.ts fails if they drift apart.
 */
export const FRAMEWORK_NAMES = Object.freeze({
  knownDefectAnnotation: 'known-defect',
  contractViolationAnnotation: 'contract-violation',
  titleSeparator: ' › ',
  /** The message knownDefect() throws when the wrapped assertion passes. */
  defectFixed: /no longer reproduces/,
});

/** Newest runs kept in history.json. */
export const HISTORY_LIMIT = 60;
/** Rows in the slowest-tests table. */
export const SLOWEST_LIMIT = 10;

export const VERDICT = Object.freeze({ passed: 'PASSED', failed: 'FAILED', incomplete: 'INCOMPLETE' });
export const DEFECT_STATUS = Object.freeze({ open: 'still open', changed: 'changed', fixed: 'fixed', notRun: 'not run' });

const emptyCounts = () => ({ expected: 0, passed: 0, knownDefects: 0, unexpected: 0, flaky: 0, skipped: 0 });
const firstLine = text =>
  String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map(l => l.trim())
    .find(Boolean) ?? '';

/** Every test outcome in a Playwright JSON report (one per spec x project x repeat), flattened. */
export function flattenTests(results) {
  const out = [];
  const walk = (suite, describe) => {
    for (const spec of suite?.specs ?? []) {
      (spec.tests ?? []).forEach((t, index) => {
        const runs = t.results ?? [];
        const last = runs.at(-1);
        const annotations = [...(t.annotations ?? []), ...runs.flatMap(r => r.annotations ?? [])];
        const errors = runs.flatMap(r => r.errors ?? (r.error ? [r.error] : []));
        out.push({
          // The JSON reporter merges a spec's tests across projects but keeps only the first one's id.
          testId: index === 0 ? spec.id : undefined,
          title: [...describe, spec.title].join(FRAMEWORK_NAMES.titleSeparator),
          file: spec.file ?? suite.file ?? '',
          line: spec.line,
          project: t.projectName ?? t.projectId ?? '',
          tags: spec.tags ?? [],
          expectedStatus: t.expectedStatus,
          outcome: t.status,
          status: last?.status ?? 'skipped',
          durationMs: runs.reduce((sum, r) => sum + (r.duration ?? 0), 0),
          annotations,
          error: firstLine(errors.map(e => e.message ?? '').find(Boolean)),
          errorText: errors.map(e => e.message ?? '').join('\n'),
        });
      });
    }
    for (const child of suite?.suites ?? []) walk(child, [...describe, child.title]);
  };
  // Top-level suites are files: their title is the file path, not part of the test title.
  for (const file of results?.suites ?? []) walk(file, []);
  return out;
}

function countInto(counts, t) {
  if (t.outcome === 'skipped') counts.skipped++;
  else if (t.outcome === 'flaky') counts.flaky++;
  else if (t.outcome === 'unexpected') counts.unexpected++;
  else if (t.outcome === 'expected') {
    counts.expected++;
    if (t.expectedStatus === 'failed') counts.knownDefects++;
    else counts.passed++;
  }
}

/** "TW-003 (blocker): <title>. Evidence: <where>", as defectAnnotation() writes it. */
export function parseDefect(description) {
  const m = /^(\S+) \(([^)]+)\): (.*?)(?:\. Evidence: (.*))?$/s.exec(description ?? '');
  return m ? { id: m[1], severity: m[2], title: m[3], evidence: m[4] ?? '' } : { id: description ?? '', severity: '', title: '', evidence: '' };
}

/** Today's status of a known-defect test, by the rule in src/lib/known-defect.ts. */
export function defectStatus(t) {
  if (t.annotations.some(a => a.type === FRAMEWORK_NAMES.contractViolationAnnotation)) return DEFECT_STATUS.changed;
  if (t.outcome === 'skipped') return DEFECT_STATUS.notRun;
  if (t.outcome === 'expected' && t.expectedStatus === 'failed') return DEFECT_STATUS.open;
  if (FRAMEWORK_NAMES.defectFixed.test(t.errorText)) return DEFECT_STATUS.fixed;
  return DEFECT_STATUS.changed;
}

/**
 * The verdict, by the suite's rule: any unexpected outcome (a known defect that changed or got fixed is one) or a failed
 * setup project fails the run; known defects failing for their documented reason do not. Nothing run: incomplete.
 */
export function verdictOf(counts, setupFailed = false) {
  if (setupFailed || counts.unexpected > 0) return VERDICT.failed;
  if (counts.expected + counts.unexpected + counts.flaky === 0) return VERDICT.incomplete;
  return VERDICT.passed;
}

/**
 * Builds everything the page needs from a Playwright JSON report.
 * meta: { timestamp?, commit?, ref?, runUrl? }. options: { projectOrder?: string[], setupProject?: string }.
 * results may be undefined (no report): the run is INCOMPLETE.
 */
export function analyse(results, meta = {}, options = {}) {
  const tests = results ? flattenTests(results) : [];
  const counts = emptyCounts();
  const byProject = new Map();
  for (const t of tests) {
    countInto(counts, t);
    if (!byProject.has(t.project)) byProject.set(t.project, { ...emptyCounts(), durationMs: 0 });
    const p = byProject.get(t.project);
    countInto(p, t);
    p.durationMs += t.durationMs;
  }
  const order = options.projectOrder ?? [];
  const rank = name => (order.includes(name) ? order.indexOf(name) : order.length);
  const projectNames = [...byProject.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const projects = Object.fromEntries(projectNames.map(n => [n, byProject.get(n)]));
  const setupFailed = options.setupProject !== undefined && (projects[options.setupProject]?.unexpected ?? 0) > 0;
  // Errors outside any test (a config error, a crashed global setup): shown, and they fail the run.
  const topErrors = (results?.errors ?? []).map(e => firstLine(e.message)).filter(Boolean);

  const run = {
    timestamp: meta.timestamp ?? results?.stats?.startTime ?? new Date().toISOString(),
    commit: meta.commit ?? '',
    ref: meta.ref ?? '',
    runUrl: meta.runUrl ?? '',
    verdict: topErrors.length ? VERDICT.failed : verdictOf(counts, setupFailed),
    counts,
    durationMs: Math.round(results?.stats?.duration ?? 0),
    projects,
  };

  const knownDefects = tests
    .flatMap(t => {
      const a = t.annotations.find(x => x.type === FRAMEWORK_NAMES.knownDefectAnnotation);
      return a ? [{ ...parseDefect(a.description), test: t, status: defectStatus(t) }] : [];
    })
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }) || a.test.project.localeCompare(b.test.project));

  const failures = tests.filter(t => t.outcome === 'unexpected' || t.outcome === 'flaky');
  const slowest = tests
    .filter(t => t.outcome !== 'skipped')
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, options.slowestLimit ?? SLOWEST_LIMIT);

  return { run, setupFailed, globalErrors: topErrors, tests, knownDefects, failures, slowest };
}

/** A previously published history.json, as text. Anything unreadable starts history afresh; bad entries are dropped. */
export function parseHistory(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const runs = Array.isArray(data) ? data : Array.isArray(data?.runs) ? data.runs : [];
  return runs.filter(isRunRecord);
}

const COUNT_KEYS = Object.keys(emptyCounts());
export function isRunRecord(r) {
  return (
    r !== null &&
    typeof r === 'object' &&
    typeof r.timestamp === 'string' &&
    !Number.isNaN(Date.parse(r.timestamp)) &&
    r.counts !== null &&
    typeof r.counts === 'object' &&
    COUNT_KEYS.every(k => Number.isFinite(r.counts[k]))
  );
}

/** Previous runs plus this one, oldest first, one entry per timestamp+commit (this run wins), newest `limit` kept. */
export function mergeHistory(previous, run, limit = HISTORY_LIMIT) {
  const key = r => `${r.timestamp}|${r.commit ?? ''}`;
  const kept = (Array.isArray(previous) ? previous : []).filter(r => isRunRecord(r) && key(r) !== key(run));
  return [...kept, run].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-limit);
}

/** The repository URL behind a GitHub Actions run URL (https://host/owner/repo/actions/runs/1), or undefined. */
export function repoUrlOf(runUrl) {
  const m = /^(https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+)\/actions\/runs\//.exec(runUrl ?? '');
  return m?.[1];
}
