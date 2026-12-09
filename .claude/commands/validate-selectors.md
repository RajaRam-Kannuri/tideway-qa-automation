---
description: Check page objects and components use accessible locators only, then (if Tideway is reachable) run the e2e project and report locator failures
argument-hint: "[page or component file] (default: all of src/pages and src/components)"
---

Validate locators in: **$ARGUMENTS** (empty means every file in `src/pages/` and `src/components/`).

Hard rules:
- Black-box. Never read, list or grep the Tideway product source. The page is inspected only as a user sees it, through `BASE_URL`.
- Read-only in this command: report findings; do not edit page objects. Fixes go through `/heal-tests` or the `create-page-object` skill.

What the repository actually enforces (state this in the report, do not overstate it):
- `src/pages/BasePage.ts` documents the policy: accessible locators only (role, label, visible text). A control that cannot be found by its label is an accessibility defect to report, not a reason for a CSS id.
- Lint (`eslint.config.mjs`) rejects CSS-id locators (`locator('#...')`, `fill('#...')`, `click('#...')`, etc.) and `waitForTimeout` in `tests/**` only. No lint rule checks `src/pages` or `src/components`, so this command is the check there.
- In use today: `getByRole`, `getByLabel`, `getByText`. `getByPlaceholder` and `getByTestId` are not used anywhere and are not part of the stated policy: flag any occurrence.
- Accepted baseline: relative XPath steps chained off an accessible anchor (`xpath=following-sibling::...`, `xpath=..`), e.g. in `BasePage.valueOf`, `ActivityPage`, `AmountStep`, `RecipientForm`, `TransferStatus`, and `page.locator('body')` for the `data-ready` attribute in `BasePage` and `SendMoneyPage`.

Steps:

1. **Static check.** Grep the target files for every locator call: `grep -nE "getBy[A-Za-z]+|\.locator\(|waitForSelector|waitForTimeout" <files>`. Classify each hit:
   - OK: `getByRole`, `getByLabel`, `getByText`, or a baseline relative XPath / `body` locator chained as above;
   - Violation: CSS selectors (`#id`, `.class`, `[attr=...]`, tag chains), absolute XPath (`//...`, `xpath=/...`), `nth()`/`first()` used to pick among unlabeled elements, `getByTestId`, `getByPlaceholder`, `waitForSelector`, `waitForTimeout`;
   - Also flag literal UI strings in locators that duplicate vocabulary already in `src/utils/constants/` or `src/data/`.
2. **Live check.** If `BASE_URL`, `CONTRACT_URL` and `WEBHOOK_SECRET` are set and `BASE_URL` answers (`curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL"`, loading `.env` without printing values), run:
   `REPORTS_DIR=reports/selectors TEST_RESULTS_DIR=test-results/selectors npm run test:e2e`
   Do not pass `--reporter`. From `reports/selectors/results.json`, list unexpected and flaky e2e tests whose error is a locator problem (strict-mode violation, "waiting for getBy...", element not found / not visible, timeout on a locator). Map each to the page object or component method that built the locator. If unreachable, report the live check as not run.
3. **Optional accessibility-tree look.** If `.mcp.json` configures an MCP server named `playwright` and its tools are available, open the failing screen at `BASE_URL` and read its accessibility snapshot to find the role and accessible name a failing locator should use. If the control has no accessible name, that is an accessibility defect to report, not a reason to switch to CSS.

Final report (measured results only):

```
## Selector validation
Policy enforced: BasePage doc (role/label/text); lint CSS-id rule covers tests/** only

| File:line | Locator | Status (OK / baseline / violation) | Suggested accessible locator |
|---|---|---|---|

Static: <n> locator calls in <f> files, <v> violations
Live e2e: <expected> expected, <unexpected> unexpected, <flaky> flaky / not run: <reason>
Locator failures: <file:line, test title, method, error>, or none
Accessibility defects found: <list, or none>
```
