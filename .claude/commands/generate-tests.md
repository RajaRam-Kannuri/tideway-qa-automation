---
description: Write tests from a plan or a described behaviour, routing API work to api-test-author and browser work to ui-test-author, then prove them with typecheck, lint, format and --repeat-each=3
argument-hint: "<plan from /plan-tests, or a behaviour to test>"
---

Write the tests for: **$ARGUMENTS**

If `$ARGUMENTS` is empty, ask for a plan or behaviour and stop. If it is a bare feature name with no plan, suggest `/plan-tests` first.

Hard rules (from `AGENTS.md` and `tests/AGENTS.md`):
- Black-box. Never read, list or grep the Tideway product source.
- No retries, no sleeps (`waitForTimeout`), no `.only` / `.skip` / bare `test.fail()`. Never weaken an assertion to make it pass.
- Nothing hard-coded: vocabulary from `src/utils/constants/`, data from `src/data/`, expected amounts from `src/utils/expected/`. Tests import only `@tideway/fixtures`, `@tideway/fixtures/ui.fixture` and `@tideway/testkit`.
- If the product behaves wrongly, the test stays strict and the defect is recorded (step 5), never hidden.

Steps:

1. **Split the work.** Classify each planned test as API/contract/unit (goes under `tests/api/` or `tests/unit/`) or browser (goes under `tests/e2e/`).
2. **Delegate.** Send API items to the **api-test-author** subagent and browser items to the **ui-test-author** subagent. When both kinds exist, launch both in the same message so they run in parallel, and give each a disjoint list of files to own so they never edit the same file. Tell them to use the skills `create-api-test`, `create-ui-test`, `create-page-object`, `create-api-service` and `create-factory` as needed, and to add any new constant, service method, factory, page or component in the folder `AGENTS.md` assigns it. When running tests in parallel, each agent sets its own `REPORTS_DIR=reports/<agent>` and `TEST_RESULTS_DIR=test-results/<agent>`.
3. **Prove it.** After both return, run on the changed files:
   - `npm run typecheck` (must pass)
   - `npm run lint` (0 errors)
   - `npx prettier --check <changed files>`; fix with `npx prettier --write <changed files>` and re-check
   - `REPORTS_DIR=reports/generate TEST_RESULTS_DIR=test-results/generate npx playwright test <new or changed spec files> --repeat-each=3`
   Read outcomes from `reports/generate/results.json` (`stats.expected`, `stats.unexpected`, `stats.flaky`, `stats.skipped`). Any unexpected or flaky outcome means the work is not done: send it back to the author that wrote it with the failure message.
   API and e2e runs need `BASE_URL`, `CONTRACT_URL`, `WEBHOOK_SECRET` and a reachable instance on fixed rates. If unavailable, say so and report the run as "not run".
4. **Coverage matrix.** Update `docs/risk-coverage-matrix.md`: add or extend the risk rows the new tests cover, linking each test as `file#Lline` to its `test(...)` line with the exact title, and adjust the Suite size counts only if you re-counted with `npx playwright test --list --project=<p>`.
5. **Product defects.** If a new test fails because the product is wrong (not the test), hand it to the **defect-recorder** subagent (skill `record-known-defect`) rather than loosening the test.

Final report (measured results only; "not run" with a reason otherwise):

```
## Generated tests
| File | Tests added | Author |
|---|---|---|

Framework additions: <paths, or none>

| Check | Result |
|---|---|
| npm run typecheck | pass/fail |
| npm run lint | <e> errors, <w> warnings |
| prettier --check (changed files) | pass/fail |
| --repeat-each=3 on new specs | <expected> expected, <unexpected> unexpected, <flaky> flaky, <skipped> skipped / not run: <reason> |

Coverage matrix rows updated: <rows, or none>
Defects recorded: <TW-xxx, or none>
```
