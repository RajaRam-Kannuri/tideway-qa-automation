---
description: Record an open Tideway product defect as a known defect (knownDefect wrapper, registry entry, evidence in docs/defects.md) via defect-recorder
argument-hint: "<test file or title> -- <observed product behaviour>"
---

Record a known product defect for: **$ARGUMENTS**

If `$ARGUMENTS` does not name both a test and the observed behaviour, ask for the missing part and stop.

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. Evidence comes only from requests and responses through `BASE_URL` and the published contract.
- Record a defect only when the product is wrong against its contract, documented behaviour or a product rule in `src/utils/constants/`. If the test is wrong, stop and suggest `/heal-tests` instead.
- Never weaken the assertion, never use `test.skip` or a bare `test.fail()`.

Steps:

1. Delegate to the **defect-recorder** subagent with the test and observation. Tell it to follow the `record-known-defect` skill and the "Known defects" section of `AGENTS.md`:
   - reproduce first: run the test with `REPORTS_DIR=reports/defect TEST_RESULTS_DIR=test-results/defect npx playwright test <file> -g "<title>"` and capture the redacted request/response and correlation ID from the evidence;
   - pick the next free `TW-` id after those in `src/data/known-defects.ts` and add the entry with a title and a severity (`blocker` only when money moves wrongly or fraud is made easier, otherwise `major` or `minor`);
   - add a `## TW-xxx` section to `docs/defects.md` with request, response, expected (with its source: contract or product rule) and actual, all redacted;
   - wrap only the single reproducing assertion in `knownDefect('TW-xxx', /<symptom regex>/, async () => { ... })`, setup outside the wrapper, and add `DEFECTS.tag('TW-xxx')` to the test's tags.
2. Verify: `npm run typecheck`, `npm run lint`, `npx prettier --check <changed files>`, then rerun the test with `--repeat-each=3`. It must be reported as an expected failure each time (the defect reproduces, with the symptom regex matching), not unexpected and not flaky.
3. If the defect is rated `blocker`, remind the user that the README section "Deciding on a release" lists blocker defects and must be updated to include it.

Final report (measured results only):

```
## Known defect recorded
ID: TW-xxx   Severity: <blocker/major/minor>
Title: <title>
Test: <file:line> "<title>"
Symptom regex: /<regex>/
Evidence: docs/defects.md#tw-xxx

| Check | Result |
|---|---|
| typecheck | pass/fail |
| lint | <e> errors |
| prettier (changed files) | pass/fail |
| --repeat-each=3 | <n> expected failures, <u> unexpected, <f> flaky / not run: <reason> |

Files changed: src/data/known-defects.ts, docs/defects.md, <spec>, <README.md if blocker>
```
