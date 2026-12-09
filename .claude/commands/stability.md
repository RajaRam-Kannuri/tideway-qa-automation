---
description: Run the api and e2e projects REPEAT_EACH times (default 5) with no retries and report flaky or unexpected tests; flaky ones go to test-healer
argument-hint: "[repeat count] (default 5)"
---

Run the stability check with repeat count **$ARGUMENTS** (use `5` if empty; it must be a positive integer, otherwise ask and stop).

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. Never start Tideway.
- A flaky test is a defect, not noise. Never "fix" flakiness with retries, sleeps, `waitForTimeout`, longer timeouts, `test.skip` or looser assertions. The cause is a race, shared state, or a timing assumption; the only allowed polling is `waitForStatus` for a genuinely asynchronous transition.

Steps:

1. **Preconditions.** `BASE_URL`, `CONTRACT_URL` and `WEBHOOK_SECRET` must be set (check names only, never print values). The `setup` project runs first and stops the run if Tideway is unreachable or not on fixed rates; if so, tell the user to start it and stop.
2. **Run.** `REPEAT_EACH` is read from the shell only (not from `.env`), so pass it inline:
   `REPEAT_EACH=<n> REPORTS_DIR=reports/stability TEST_RESULTS_DIR=test-results/stability npm run test:stability`
   This is `playwright test --project=api --project=e2e --repeat-each=<n>`. Do not add `--reporter`; it would replace the configured reporters and `results.json` would not be written. Run it in the background if it is long, and wait for it to finish.
3. **Read results.** From `reports/stability/results.json` take `stats.expected`, `stats.unexpected`, `stats.flaky`, `stats.skipped` and `stats.duration`. Walk the suites and list each test whose status is `unexpected` or `flaky`, with file, line, title, project, how many of its repeats failed, and the first error. Also read `reports/stability/summary.md` for the business statement and correlation IDs. Known defects failing for their documented reason count as expected.
Group repeats by project, file and full test title. With retries disabled, mixed expected and unexpected outcomes across repeats identify an intermittent failure even when Playwright reports zero flaky tests. Classify skipped repeats separately.
4. **Delegate.** Send each flaky test to the **test-healer** subagent with its failing repeats' errors and trace paths under `test-results/stability/`. Launch one healer per independent spec file in the same message so they run in parallel; each uses its own `REPORTS_DIR=reports/stability-<n>` and `TEST_RESULTS_DIR=test-results/stability-<n>`. Unexpected (consistently failing) tests: report them and suggest `/heal-tests <file>`; if the product is wrong, suggest `/record-defect`.
5. **Re-check.** After healers return, rerun only the healed files with `--repeat-each=<n>` and report the new counts. Review every diff against the hard rules and reject violations.

Final report (measured results only):

```
## Stability: --repeat-each=<n> (api + e2e)
Runs: <total> | expected <e> | unexpected <u> | flaky <f> | skipped <s> | duration <d> s

| Test (file:line) | Project | Status | Failed repeats | Cause | Action | After re-run |
|---|---|---|---|---|---|---|

Verdict: stable (0 unexpected, 0 flaky) / not stable
```
