---
description: Trace contract operations and product risks to the tests that cover them, and list the gaps, via coverage-tracer
argument-hint: "[area, endpoint or risk to focus on] (default: everything)"
---

Trace test coverage for: **$ARGUMENTS** (empty means the whole product).

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. Coverage is measured against what the product publishes, not its source.
- Read-only: do not write tests or edit docs in this command. Recommend; `/plan-tests` and `/generate-tests` act.

Steps:

1. Delegate to the **coverage-tracer** subagent, focused on `$ARGUMENTS` if given. Its sources:
   - the contract: `src/data/openapi.pinned.yaml`, and, if a run has happened, the contract the instance published plus the calls observed in `reports/contract/` (or `<REPORTS_DIR>/contract/`), and the contract-coverage section of `reports/summary.md` (operations never exercised);
   - `docs/risk-coverage-matrix.md`: every risk row, its level, and its linked `file#Lline` and title;
   - the tests themselves under `tests/` (titles and tags), counted with `npx playwright test --list --project=<p>` (`unit` needs no settings; `api` and `e2e` need the required settings to be set);
   - `src/data/known-defects.ts` and `src/data/planted-defects.json` (which risks have a guard).
2. Ask it to report:
   - contract operations (method + path) and documented response statuses with no test;
   - matrix rows whose link points to a line that is no longer a `test(...)` declaration, or whose title no longer matches;
   - tests that appear in no matrix row;
   - risks covered at fewer levels than the matrix calls for, and planted defects with no tagged test;
   - known defects with no reproducing test.
3. Check a sample of its claims yourself (open the linked lines) before presenting them.

Final report:

```
## Coverage trace: <scope>
Sources: pinned contract <yes/no>, observed calls from reports/contract <yes/no: run date or "no run found">

### Gaps (untested)
| Priority | Operation / risk | What is missing | Suggested level and file |
|---|---|---|---|

### Stale matrix links
- <row> -> <file:line>: <what changed>

### Tests not in the matrix
- <file:line> "<title>"

Counts: <n> operations in contract, <m> exercised (source: <file>), <k> matrix rows checked
Next step: /plan-tests <top gap>
```

Report only what was read or listed in this session; say "not measured" for anything else.
