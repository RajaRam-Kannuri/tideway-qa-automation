import fs from 'fs';
import path from 'path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { contractCoverage } from '../contract/coverage';
import { loadRedactor } from '../redaction/load-rules';
import { stripAnsi } from '../../utils/text';
import { ANNOTATIONS, ATTACHMENTS, EVIDENCE_LIMITS, TITLE_SEPARATOR, defectIdOf, type EvidenceLimits } from './conventions';

/**
 * Writes <artifactsDir>/<summaryFile>, the page a reviewer reads first (CI appends it to the job summary):
 *   - outcome counts and duration
 *   - each failure as a business statement: scenario, amounts expected vs actual, entities and their timelines
 *   - known defects, and whether each still fails for its documented reason
 *   - contract coverage: documented operations never exercised, undocumented ones observed
 *
 * Options (playwright.config reporter tuple):
 *   title, artifactsDir, summaryFile, redactionRules (JSON file), contractFile, observedDir, limits
 */
export interface SummaryReporterOptions {
  title: string;
  artifactsDir: string;
  /** File name inside artifactsDir, e.g. "summary.md". */
  summaryFile: string;
  redactionRules: string;
  contractFile?: string;
  observedDir?: string;
  /** Defaults: EVIDENCE_LIMITS. Only summaryErrorLines applies here. */
  limits?: Partial<EvidenceLimits>;
}

interface Row {
  title: string;
  project: string;
  status: string;
  expected: string;
  error: string;
  evidence?: any;
  defect?: string;
  defectId?: string;
  contractBreak: boolean;
  file: string;
}

export default class SummaryReporter implements Reporter {
  private rows: Row[] = [];
  private readonly started = Date.now();
  private readonly errorLines: number;
  constructor(private readonly options: SummaryReporterOptions) {
    this.errorLines = options.limits?.summaryErrorLines ?? EVIDENCE_LIMITS.summaryErrorLines;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === 'skipped') return;
    const ev = result.attachments.find(a => a.name === ATTACHMENTS.evidenceJson);
    let evidence: unknown;
    try {
      evidence = ev ? JSON.parse((ev.body ?? fs.readFileSync(ev.path!)).toString()) : undefined;
    } catch {
      /* evidence is best-effort */
    }
    const annotations = [...test.annotations, ...result.annotations];
    const defect = annotations.find(a => a.type === ANNOTATIONS.knownDefect)?.description;
    this.rows.push({
      title: test.titlePath().slice(3).join(TITLE_SEPARATOR),
      project: test.parent.project()?.name ?? '',
      status: result.status,
      expected: test.expectedStatus,
      error: stripAnsi(result.errors.map(e => e.message ?? '').join('\n')),
      evidence,
      defect,
      defectId: defect === undefined ? undefined : defectIdOf(defect),
      contractBreak: annotations.some(a => a.type === ANNOTATIONS.contractViolation),
      file: path.basename(test.location.file),
    });
  }

  onEnd(result: FullResult): void {
    if (!this.rows.length) return; // --list, or nothing ran: keep the last real summary
    const unexpected = this.rows.filter(r => r.status !== r.expected);
    const knownFailures = this.rows.filter(r => r.status === 'failed' && r.expected === 'failed');
    const passed = this.rows.filter(r => r.status === 'passed' && r.expected === 'passed');
    const seconds = ((Date.now() - this.started) / 1000).toFixed(1);
    const out = [
      `# ${this.options.title}: ${result.status === 'passed' ? 'PASSED' : 'FAILED'}`,
      '',
      `${passed.length} passed · ${unexpected.length} failed · ${knownFailures.length} known defects (expected failures) · ${seconds} s wall clock`,
      '',
    ];

    if (unexpected.length) {
      out.push('## Failures', '');
      for (const r of unexpected) {
        out.push(`### ${r.title}`, `\`${r.file}\` · ${r.project} · ${r.status}${r.defect ? ` · ${r.defect}` : ''}`, '');
        const failed = r.evidence?.failedChecks ?? [];
        if (failed.length)
          out.push('| Amount | Expected | Actual |', '|---|---|---|', ...failed.map((c: any) => `| ${c.label} | ${c.expected} | **${c.actual}** |`), '');
        for (const e of r.evidence?.entities ?? []) {
          out.push(
            `${e.kind} \`${e.id}\` ${e.status}, ${e.summary}`,
            `Timeline: ${e.timeline.map((t: any) => `${t.event}${t.detail ? ' ' + JSON.stringify(t.detail) : ''}`).join(' → ')}`,
            '',
          );
        }
        out.push('```', r.error.split('\n').slice(0, this.errorLines).join('\n'), '```', '');
      }
    }

    const defects = this.rows.filter(r => r.defect);
    if (defects.length) {
      out.push('## Known product defects', '', '| Defect | Test | Today |', '|---|---|---|');
      for (const r of defects) {
        const today = r.contractBreak
          ? '**changed: new contract violation, investigate**'
          : r.status === 'failed' && r.expected === 'failed'
            ? 'still open (fails for its documented reason)'
            : '**changed: investigate**';
        out.push(`| ${r.defectId} | ${r.title} | ${today} |`);
      }
      out.push('');
    }

    out.push(...this.coverage());
    const text = loadRedactor(this.options.redactionRules).text(out.join('\n') + '\n');
    fs.mkdirSync(this.options.artifactsDir, { recursive: true });
    const file = path.join(this.options.artifactsDir, this.options.summaryFile);
    fs.writeFileSync(file, text);
    console.log(
      `\nSummary: ${path.relative(process.cwd(), file)} (${passed.length} passed, ${unexpected.length} failed, ${knownFailures.length} known defects)`,
    );
  }

  private coverage(): string[] {
    const { contractFile, observedDir } = this.options;
    if (!contractFile || !observedDir) return [];
    const c = contractCoverage(contractFile, observedDir);
    if (!c) return [];
    fs.writeFileSync(path.join(path.dirname(contractFile), 'coverage.json'), JSON.stringify(c, null, 2));
    const lines = ['## Contract coverage', '', `${c.documented.length - c.never.length} of ${c.documented.length} documented operations exercised.`, ''];
    if (c.never.length) lines.push('Never exercised: ' + c.never.map(n => `\`${n}\``).join(', '), '');
    if (c.undocumented.length) lines.push('Served but not in the contract: ' + c.undocumented.map(n => `\`${n}\``).join(', '), '');
    if (c.undocumentedStatus.length) lines.push('Statuses returned but not documented: ' + c.undocumentedStatus.map(n => `\`${n}\``).join(', '), '');
    return lines;
  }

  printsToStdio(): boolean {
    return false;
  }
}
