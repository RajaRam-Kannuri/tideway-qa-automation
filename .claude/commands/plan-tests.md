---
description: Plan tests for a feature, endpoint or user story (no code written), using the test-planner subagent
argument-hint: "<feature, endpoint (e.g. POST /v1/transfers) or user story>"
---

Produce a test plan for: **$ARGUMENTS**

If `$ARGUMENTS` is empty, ask the user what to plan for and stop.

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. The only sources of truth about the product are its published contract (`CONTRACT_URL`, pinned copy in `src/data/openapi.pinned.yaml`), the documented `/v1/test-data/*` sandbox endpoints, and the running instance at `BASE_URL`.
- Do not write or edit any code, test or doc in this command. Planning only.

Steps:

1. Delegate to the **test-planner** subagent with the full request text. Tell it to ground the plan in:
   - `AGENTS.md` and `tests/AGENTS.md` (folders, fixtures, test shape, no hard-coded values);
   - `docs/risk-coverage-matrix.md` (existing risks and tests, so it plans only gaps and says which rows it extends);
   - `src/data/known-defects.ts` and `docs/defects.md` (open defects that affect the area);
   - `src/utils/constants/` and `src/utils/expected/` (product rules and expected-value calculators that already exist);
   - the existing services in `src/helpers/api/`, pages in `src/pages/`, components in `src/components/`, and factories in `src/data/`.
2. Ask it to return, for each proposed test: level (unit / api / contract / e2e / smoke), target file under `tests/`, the title as a behaviour sentence, the risk row it covers, preconditions using existing helpers (`startTransfer`, `sendFunded`, `ensureRecipient`, sandbox controls), expected values and where they are computed from (never from the product's response), tags, and any new constant, factory, service method, page object or component that must be added first.
3. Check the plan yourself against the rules before presenting it: one behaviour per test, no retries or sleeps, no `test.skip`, no literal IDs or idempotency keys, amounts computed via `src/utils/expected`. Remove or flag anything that breaks them.

Present the plan to the user in this format and stop:

```
## Test plan: <subject>
Sources read: <files actually read>

| # | Level | File | Test title | Risk (matrix row) | Preconditions | Expected value source | Tags |
|---|---|---|---|---|---|---|---|

### Framework additions needed first
- <constant / factory / service method / page / component, with target path> (or "none")

### Known defects that touch this area
- <TW-xxx: title> (or "none")

### Out of scope / open questions
- ...

Next step: /generate-tests <plan or rows to build>
```

Nothing was run in this command; do not report any test results.
