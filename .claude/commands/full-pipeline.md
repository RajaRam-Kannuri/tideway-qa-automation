---
description: Run the full suite and report the release decision from this run's sanitized evidence
argument-hint: "[optional build label]"
---

Run the release gate for **$ARGUMENTS**. If supplied, use the argument as the build label. Use fresh output subdirectories under the configured report and test-results roots. Resolve those roots through `scripts/run-conventions.mjs`; export the chosen `REPORTS_DIR` and `TEST_RESULTS_DIR` for every step.

1. Run `npm run typecheck`, `npm run lint` and `npm run format`. Stop on failure.
2. Run `CONTRACT=on npm test` once. This includes unit tests and the setup project that checks Tideway before API and e2e tests. Preserve the exit status.
3. Even on test failure, run `npm run artifacts:redact` then `npm run artifacts:scan` against the same directories. Stop if either fails.
4. Read the summary and JSON results from this run's report directory using the filenames in `src/lib/run-conventions.json`. If evidence is missing or the suite failed to complete, report the gate as incomplete.
5. Apply the README's “Deciding on a release” rules. Report measured outcomes, reasons for any block, and currently open blocker defects from `src/data/known-defects.ts`. Do not publish artifacts or rerun tests to change the result.
