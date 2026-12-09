# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor, Copilot) and for people working in this repository.
Test-writing rules are in [tests/AGENTS.md](tests/AGENTS.md). The design and the reasons for it are in the [README](README.md#design).

## What this repository is

A black-box test automation framework for the Tideway money transfer product, built with Playwright and TypeScript. It follows the standard Playwright layout.

- `src/`: the framework. Each folder has one job (table below).
- `tests/`: the tests (`api/`, `e2e/`, `smoke/`, `unit/`).
- `scripts/`: the setup check run before product tests, planted-defect proof, Python golden table, artifact redaction and scan.
- `test-results/` (Playwright output) and `reports/` (HTML, JUnit, JSON, summary): written by a run, git-ignored.

## Non-negotiable rules

1. **Black-box.** Tideway is a separate project, run by someone else.
   - Never read, import, build or start its source code.
   - The only links to the product are `BASE_URL`, its contract (`CONTRACT_URL`), and the documented `/v1/test-data/*` sandbox endpoints.
   - The one exception is CI: the GitHub pipeline may start Tideway's published Docker image (`vars.TIDEWAY_IMAGE`) as a service container. That is a released artifact, run exactly as published, not its source; tests still reach it only through `BASE_URL`.
   - No hard-coded instance, contract location or secret: they come from `.env` or CI variables only. A missing one stops the run with a message naming it.
   - Lint enforces the import rule.
2. **Dependencies point downward.** The order is tests → fixtures and testkit → pages → components → helpers → data → lib → utils.
   - `src/utils/` is pure: no Playwright, and no imports from anywhere else in `src/`. Expected values (`src/utils/expected/`) and product rules (`src/utils/constants/`) live there, so they are worked out independently of the product.
   - `src/lib/` holds core libraries (HTTP, contract checking, redaction, reporting, settings). It knows nothing of Tideway: product details it needs, such as the correlation header and the API id pattern, are passed in by the fixtures and `src/helpers/contract.helper.ts`.
   - Tests import only from `@tideway/fixtures`, `@tideway/fixtures/ui.fixture` and `@tideway/testkit`. The exception is `tests/unit/framework/`, which tests framework internals.
   - `eslint.config.mjs` enforces this, and `tests/unit/framework/lint-boundaries.spec.ts` proves it.
3. **No retries and no sleeps.** A test that needs either has a defect or a timing assumption. Fix the cause.
4. **Never weaken a test so that it passes.** If the product is wrong, record a known defect (see "Known defects" below).
5. **Secrets never reach artifacts.** Card numbers, CVCs, tokens and webhook secrets are redacted in-process (`src/data/redaction-rules.json`) and again after the run. CI refuses to upload artifacts if the scan finds anything.
6. **Nothing hard-coded.** No environment values, product vocabulary or test data written into code or tests. The environment comes from settings, product rules and vocabulary (error codes, headers, paths, statuses, limits) from `src/utils/constants/`, and test data from `src/data/`. Each value is written once and imported everywhere else.

## Where things go

| You need… | Put it in | Example |
|---|---|---|
| A setting | `src/lib/settings.ts`, the only module that reads `process.env` (it also loads `.env`); document it in `.env.example` | `BASE_URL` |
| A call to a Tideway endpoint | `src/helpers/api/<resource>.service.ts`, as a method pair: `x()` must succeed and returns the body; `xRaw()` returns the `ApiResponse` | `transfers.send()` / `transfers.sendRaw()` |
| A request or response type | `src/utils/types.ts` | `Transfer`, `Quote` |
| An API error code | `src/utils/constants/errors.ts` | `ERROR.unsupportedPair` |
| A header name, API path or ID shape | `src/utils/constants/protocol.ts` | `HEADERS`, `API_PATHS`, `ID_PREFIX`, `ID_PATH_PATTERN` |
| A bound on waiting for real asynchronous behaviour | `src/utils/constants/timing.ts` | `ASYNC_SETTLE_TIMEOUT_MS`, `POLL_INTERVALS_MS` |
| A payout event, failure or refund reason, timeline entry | `src/utils/constants/lifecycle.ts` | `PAYOUT_EVENTS`, `FAILURE_REASONS`, `TIMELINE_EVENTS` |
| A product limit or time window | `src/utils/constants/product.ts` | `WEBHOOK_TOLERANCE_MS`, `REFERENCE_MAX_LENGTH` |
| HTTP plumbing (session, base service, response, call log) | `src/lib/http/` | `HttpSession`, `ApiService`, `ApiResponse` |
| The Idempotency-Key header and fresh keys | `src/helpers/api/idempotency.ts` | `idempotencyHeader`, `newIdempotencyKey` |
| A screen | `src/pages/<Name>Page.ts`, extending `BasePage` (role, label or text locators only) | `SendMoneyPage` |
| A part of a screen | `src/components/<Name>.ts`, extending `BaseComponent` | `CardForm` |
| What a test is given | `src/fixtures/` | `customer`, `partner`, `app` |
| A business step made of several calls | `src/helpers/send-money.helper.ts` or `src/helpers/setup.helper.ts` | `startTransfer`, `sendFunded`, `ensureRecipient` |
| A new funding method | `src/helpers/funding/<method>.strategy.ts`, registered in `index.ts` | `cardFunding` |
| A reusable check that records evidence | `src/helpers/assertions/` | `expectAmounts`, `expectPostings` |
| A custom `expect` matcher | `src/lib/matchers.ts` | `toEqualMoney`, `toHaveStatus` |
| A valid request body with overrides | `src/data/<thing>.factory.ts` (base class in `src/lib/factory.ts`) | `recipients.build()`, `cards.build()` |
| A product rule, corridor, rail, card or state | `src/utils/constants/` | `RAILS`, `IBANS`, `INVALID_CARDS`, `THREE_DS`, `TRANSITIONS`, `PRICING_POLICY` |
| An expected value computed independently | `src/utils/expected/` | `expectedQuote`, `capturePostings` |
| Default test data (amount, opening balances, reference, a browser journey) | `src/data/defaults.ts` | `DEFAULT_SEND`, `DEFAULT_OPENING_BALANCES`, `journey()` |
| Fixed test data (worked examples, golden table, pinned contract) | `src/data/` | `worked-examples.ts`, `golden.ts`, `openapi.pinned.yaml` |
| A planted defect and the failure it must cause | `src/data/planted-defects.json` | `refund-no-fee` |
| Test data, time, or a third-party control | `src/helpers/environment/` (sandbox driver) | `sandbox.advanceClock` |
| An open product defect | `src/data/known-defects.ts`, with evidence in `docs/defects.md` | `TW-003` |
| A small Tideway-specific helper | `src/helpers/` | `problemOf`, `transferEntity` |
| A generic library used by the framework (nothing about Tideway: product details such as the correlation header are passed in) | `src/lib/` | `uniqueId`, `perTestKey`, `step`, masked screenshots |
| A name shared by TypeScript and the `.mjs` scripts (folders, report files, tags, projects, browsers) | `src/lib/run-conventions.json`, read by the scripts through `scripts/run-conventions.mjs` | `reportFiles.summary` |
| An evidence name or limit (annotations, attachments) | `src/lib/reporting/conventions.ts` | `ATTACHMENTS`, `EVIDENCE_LIMITS` |
| Tideway's redaction (the rules file, loaded once) | `src/helpers/redaction.ts` | `REDACT` |
| A pure utility (no Playwright, no other `src/` imports) | `src/utils/` | `hmacSignature`, `escapeRegExp`, `Money` |
| A check that must pass before product tests run | `scripts/global-setup.ts` (the `setup` project), with the check itself in `src/helpers/environment/preflight.ts` | Tideway reachable, fixed rates |
| Something tests need | export it from `src/testkit.ts` | |
| An AI agent, slash command, skill or guard hook | `.claude/agents/`, `.claude/commands/`, `.claude/skills/<name>/SKILL.md`, `.claude/hooks/` (wired in `.claude/settings.json`) | `test-healer`, `/heal-tests`, `create-api-test` |

There is no `playwright/.auth` folder: every test creates its own sandbox customer through the API, so there is no shared login to store. There is no global teardown either: sandbox customers belong to one test, so there is nothing to clean up.

## Commands

```sh
npm run setup                 # npm ci + the browser in BROWSER (default chromium)
npm run verify                # typecheck + lint + unit tests (no product needed)
npm test                      # everything (product at BASE_URL must run in fixed-rate mode)
npm run test:unit | test:api | test:e2e | test:smoke | test:stability
npm run format                # prettier check (code only)
npm run artifacts:redact && npm run artifacts:scan   # over test-results/ and reports/
npm run report                # open reports/html
```

Settings come from the shell, CI, or a local `.env` (copy `.env.example`). To run a single file: `npx playwright test tests/api/cards.spec.ts`. When working alongside other agents, set `REPORTS_DIR=reports/<name>` and `TEST_RESULTS_DIR=test-results/<name>` so output does not collide. Every setting is listed in `.env.example` and in the README.

## Definition of done for any change

1. `npm run typecheck` passes, and `npm run lint` shows 0 errors.
2. `npm run format` passes. To fix formatting, run `npx prettier --write <files>`.
3. The affected tests pass 3 times with `--repeat-each=3`, and no test is flaky.
4. New behaviour has a test. A new framework capability is exported through `src/testkit.ts`, and a generic one also gets a test in `tests/unit/framework/`.
5. The README, `docs/defects.md` and `docs/risk-coverage-matrix.md` are updated when behaviour, commands or structure change. Never claim a result you did not run: the README's Status section separates what was measured from what was not.

## Known defects

To record a defect, wrap the single assertion that reproduces it:

```ts
await knownDefect('TW-003', /withdrew this card/, async () => { expect(...)... });
```

- Setup stays outside the wrapper.
- Add `DEFECTS.tag('TW-003')` to the test's tags.
- Add the defect to `src/data/known-defects.ts`, with request and response evidence in `docs/defects.md`.
- Never use `test.skip` or a bare `test.fail()`.
