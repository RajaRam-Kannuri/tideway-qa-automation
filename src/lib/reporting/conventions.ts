/**
 * Names and limits shared by the code that records evidence (fixtures, known-defect) and the code that reads it back
 * (the summary reporter). One definition each, so a rename on one side cannot silently break the other.
 */

/** Test annotation types the summary reporter reads. */
export const ANNOTATIONS = {
  /** Added by knownDefect(): the test reproduces a documented defect. */
  knownDefect: 'known-defect',
  /** Added by the API fixture when a known-defect test also broke the contract, so the expected failure is not trusted. */
  contractViolation: 'contract-violation',
} as const;

/** Attachment names. The summary reporter reads `evidenceJson`. */
export const ATTACHMENTS = {
  evidenceJson: 'evidence.json',
  evidenceMarkdown: 'evidence.md',
  contractViolations: 'contract-violations.txt',
} as const;

/** Joins a test's title path in reports: "file › describe › test", as Playwright prints it. */
export const TITLE_SEPARATOR = ' › ';

/** How much evidence is kept and shown. Enough to follow a failure, short enough to read. */
export interface EvidenceLimits {
  /** API calls kept in evidence.json (the most recent ones). */
  calls: number;
  /** API calls listed in evidence.md. */
  callsShown: number;
  /** Lines of the failure message in evidence.md. */
  errorLines: number;
  /** Lines of each failure message in summary.md. */
  summaryErrorLines: number;
}
export const EVIDENCE_LIMITS: Readonly<EvidenceLimits> = Object.freeze({ calls: 40, callsShown: 15, errorLines: 12, summaryErrorLines: 10 });

/** The known-defect annotation: "TW-003 (blocker): <title>. Evidence: <where>". */
export const defectAnnotation = (id: string, d: { severity: string; title: string; evidence: string }): string =>
  `${id} (${d.severity}): ${d.title}. Evidence: ${d.evidence}`;

/** The defect ID back out of a known-defect annotation written by defectAnnotation(). */
export const defectIdOf = (description: string): string => /^(\S+) \(/.exec(description)?.[1] ?? description;
