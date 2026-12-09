import type { CallLog } from '../http/call-log';
import { EVIDENCE_LIMITS, type EvidenceLimits } from './conventions';

/**
 * Failure evidence, written for the person who opens the report: the scenario, every amount check (expected vs
 * actual), each business entity the test touched with its state timeline, notes, and the API calls with correlation
 * IDs. Redacted when serialised. The fixture attaches it only when a test fails.
 */
export interface AmountCheck {
  label: string;
  expected: string;
  actual: string;
  pass: boolean;
}
export interface TrackedEntity {
  id: string;
  kind: string;
  status: string;
  /** One line a reader can act on: "funded by CARD, debit 100.50 USD, refunded 100.50 USD to CARD". */
  summary: string;
  timeline: { at: string; event: string; detail?: unknown }[];
}
export interface EvidenceContext {
  target: string;
  build: string;
  redact: <T>(value: T) => T;
  /** Defaults: EVIDENCE_LIMITS. */
  limits?: Partial<EvidenceLimits>;
}

export class Evidence {
  scenario = '';
  readonly checks: AmountCheck[] = [];
  readonly entities = new Map<string, TrackedEntity>();
  readonly notes: string[] = [];
  private readonly limits: EvidenceLimits;

  constructor(
    readonly calls: CallLog,
    private readonly context: EvidenceContext,
  ) {
    this.limits = { ...EVIDENCE_LIMITS, ...context.limits };
  }

  describe(scenario: string): void {
    this.scenario = scenario;
  }
  note(text: string): void {
    this.notes.push(text);
  }
  amount(label: string, expected: string, actual: string): void {
    this.checks.push({ label, expected, actual, pass: expected === actual });
  }
  track(entity: TrackedEntity): void {
    this.entities.set(entity.id, entity);
  }

  toJSON() {
    return this.context.redact({
      scenario: this.scenario,
      build: this.context.build,
      target: this.context.target,
      recordedAt: new Date().toISOString(),
      failedChecks: this.checks.filter(c => !c.pass),
      checks: this.checks,
      entities: [...this.entities.values()],
      notes: this.notes,
      calls: this.calls.last(this.limits.calls),
    });
  }

  toMarkdown(title: string, error?: string): string {
    const j = this.toJSON();
    const lines = [`# ${title}`, '', `**Scenario:** ${j.scenario || title}`, `**Build:** ${j.build} at ${j.target}`, ''];
    if (error) lines.push('**Failure:**', '```', error.split('\n').slice(0, this.limits.errorLines).join('\n'), '```', '');
    if (j.checks.length) {
      lines.push('## Amounts', '', '| Check | Expected | Actual | |', '|---|---|---|---|');
      for (const c of j.checks) lines.push(`| ${c.label} | ${c.expected} | ${c.actual} | ${c.pass ? 'ok' : '**MISMATCH**'} |`);
      lines.push('');
    }
    for (const e of j.entities) {
      lines.push(`## ${e.kind} ${e.id}`, '', `Status **${e.status}**, ${e.summary}`, '', '| At | Event | Detail |', '|---|---|---|');
      for (const t of e.timeline) lines.push(`| ${t.at} | ${t.event} | ${t.detail ? '`' + JSON.stringify(t.detail) + '`' : ''} |`);
      lines.push('');
    }
    if (j.notes.length) lines.push('## Notes', '', ...j.notes.map(n => `- ${n}`), '');
    lines.push('## Last API calls (runner wall clock, redacted)', '', '| # | Correlation ID | Call | Status |', '|---|---|---|---|');
    for (const c of j.calls.slice(-this.limits.callsShown)) lines.push(`| ${c.seq} | ${c.correlationId} | ${c.method} ${c.path} | ${c.status} |`);
    return lines.join('\n') + '\n';
  }
}
