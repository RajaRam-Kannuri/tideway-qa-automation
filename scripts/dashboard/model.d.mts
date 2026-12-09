// Types for model.mjs, so TypeScript (tests/unit/framework/dashboard.spec.ts) can import the plain-Node module.

export interface Counts {
  expected: number;
  passed: number;
  knownDefects: number;
  unexpected: number;
  flaky: number;
  skipped: number;
}
export type Verdict = 'PASSED' | 'FAILED' | 'INCOMPLETE';
export interface RunRecord {
  timestamp: string;
  commit: string;
  ref: string;
  runUrl: string;
  verdict: Verdict;
  counts: Counts;
  durationMs: number;
  projects: Record<string, Counts & { durationMs: number }>;
}
export interface TestOutcome {
  testId?: string;
  title: string;
  file: string;
  line?: number;
  project: string;
  tags: string[];
  expectedStatus: string;
  outcome: 'expected' | 'unexpected' | 'flaky' | 'skipped';
  status: string;
  durationMs: number;
  annotations: { type: string; description?: string }[];
  error: string;
  errorText: string;
}
export type DefectStatus = 'still open' | 'changed' | 'fixed' | 'not run';
export interface KnownDefectRow {
  id: string;
  severity: string;
  title: string;
  evidence: string;
  test: TestOutcome;
  status: DefectStatus;
}
export interface DashboardModel {
  run: RunRecord;
  setupFailed: boolean;
  globalErrors: string[];
  tests: TestOutcome[];
  knownDefects: KnownDefectRow[];
  failures: TestOutcome[];
  slowest: TestOutcome[];
}

export const FRAMEWORK_NAMES: Readonly<{
  knownDefectAnnotation: string;
  contractViolationAnnotation: string;
  titleSeparator: string;
  defectFixed: RegExp;
}>;
export const HISTORY_LIMIT: number;
export const SLOWEST_LIMIT: number;
export const VERDICT: Readonly<{ passed: 'PASSED'; failed: 'FAILED'; incomplete: 'INCOMPLETE' }>;
export const DEFECT_STATUS: Readonly<{ open: 'still open'; changed: 'changed'; fixed: 'fixed'; notRun: 'not run' }>;

export function flattenTests(results: unknown): TestOutcome[];
export function parseDefect(description: string | undefined): { id: string; severity: string; title: string; evidence: string };
export function defectStatus(t: TestOutcome): DefectStatus;
export function verdictOf(counts: Counts, setupFailed?: boolean): Verdict;
export function analyse(
  results: unknown,
  meta?: { timestamp?: string; commit?: string; ref?: string; runUrl?: string },
  options?: { projectOrder?: string[]; setupProject?: string; slowestLimit?: number },
): DashboardModel;
export function parseHistory(text: string): RunRecord[];
export function isRunRecord(r: unknown): r is RunRecord;
export function mergeHistory(previous: unknown, run: RunRecord, limit?: number): RunRecord[];
export function repoUrlOf(runUrl: string | undefined): string | undefined;
