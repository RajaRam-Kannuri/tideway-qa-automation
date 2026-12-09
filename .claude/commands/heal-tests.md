---
description: Run failing tests, collect failures from results.json, and fix each through test-healer; product defects go to defect-recorder
argument-hint: "[spec file or --grep pattern] (default: whole suite)"
---

Heal failing tests in: **$ARGUMENTS** (this may be a spec path such as `tests/api/cards.spec.ts`, a `--grep` pattern, or empty for everything).

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. Diagnose only from test output, `reports/heal/`, traces in `test-results/heal/`, the contract and the live instance.
- A fix must address the cause. Forbidden as fixes: retries, `waitForTimeout` or any sleep, `test.skip`, `.only`, bare `test.fail()`, longer timeouts to hide a race, loosened assertions (e.g. exact value to `toBeTruthy`, removed checks, broader regexes), expected values copied from the product's response.
- If the product is wrong, the test is right: record a known defect instead of changing the assertion.

Steps:

1. **Run.** `REPORTS_DIR=reports/heal TEST_RESULTS_DIR=test-results/heal npx playwright test $ARGUMENTS`. Do not pass `--reporter`, it would replace the configured reporters and no `results.json` would be written. If the setup project fails (Tideway unreachable or not on fixed rates), stop and tell the user to start it; that is not a test failure.
2. **Collect.** Read `reports/heal/results.json`. List every test whose outcome is `unexpected` or `flaky`: file, line, title, project, first error message. Also read `reports/heal/summary.md` for the business statement and correlation IDs. Known defects failing for their documented reason are expected, not failures. A known defect that "no longer reproduces" or fails differently is a finding: report it, do not heal it.
3. **Triage.** For each failure decide, from evidence: test/framework defect, environment problem, or product defect. Group failures by spec file.
4. **Delegate.** Send each test/framework failure to the **test-healer** subagent with its file, title, error, and evidence paths. Launch one test-healer per independent spec file in the same message, so they run in parallel; failures in the same file, or in a shared file under `src/`, go to one healer. Each healer uses its own `REPORTS_DIR=reports/heal-<n>` and `TEST_RESULTS_DIR=test-results/heal-<n>`.
   Send each product defect to the **defect-recorder** subagent (skill `record-known-defect`).
5. **Re-verify.** After all return: `npm run typecheck`, `npm run lint`, `npx prettier --check <changed files>`, then rerun the healed specs with `REPORTS_DIR=reports/heal TEST_RESULTS_DIR=test-results/heal npx playwright test <files> --repeat-each=3` and read `results.json` again. Review each diff yourself and reject any change that breaks the hard rules.

Final report (measured results only):

```
## Heal report
Initial run: <expected> expected, <unexpected> unexpected, <flaky> flaky, <skipped> skipped

| Test (file:line) | Cause | Classification | Action | Result after --repeat-each=3 |
|---|---|---|---|---|

Defects recorded: <TW-xxx, or none>
Known defects that stopped reproducing: <ids, or none>
Checks: typecheck <pass/fail>, lint <e> errors, prettier <pass/fail>
Still failing: <list, or none>
```
