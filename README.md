<div align="center">

# Tideway QA

**Black-box test automation for a cross-border money transfer product.**
Playwright and TypeScript. Every amount is checked against an independent calculation, and no retries hide a red result.

[![CI](https://github.com/RajaRam-Kannuri/tideway-qa-automation/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/RajaRam-Kannuri/tideway-qa-automation/actions/workflows/ci.yml)
[![Live dashboard](https://img.shields.io/badge/results-live%20dashboard-0a7cff)](https://rajaram-kannuri.github.io/tideway-qa-automation/)
[![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)](https://playwright.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![Flaky tests](https://img.shields.io/badge/flaky-0-brightgreen)](#status)

**[Live results dashboard](https://rajaram-kannuri.github.io/tideway-qa-automation/)** · [Full Playwright report, with videos](https://rajaram-kannuri.github.io/tideway-qa-automation/report/) · [Defects found](docs/defects.md) · [Risk → test matrix](docs/risk-coverage-matrix.md)

<sub>**Jump to:** [Commands](#all-commands) · [Release gate](#deciding-on-a-release) · [Architecture](#folder-map) · [Design](#design) · [AI agents](#ai-agents) · [Settings](#settings) · [CI/CD](#cicd) · [Status](#status)</sub>

</div>

## At a glance

| **567** checks per run | **29 / 29** API operations exercised | **21** product defects found | **0** flaky | **~80 s** full run in CI |
|:---:|:---:|:---:|:---:|:---:|
| unit 165 · api 347 · browser 54 · setup 1 | every documented endpoint, checked against the contract | 5 rated blocker (money or fraud), with evidence | no retries; stability is measured with `--repeat-each` | on GitHub Actions, against Tideway's Docker image |

## See it run

A real browser test from CI: send 100.00 USD to the Philippines, then check that the page, the receipt and the balance (1,000.00 → 899.50 USD) agree. Each step is asserted against amounts this framework calculates itself, never against what the product says.

<p align="center"><img src=".github/assets/e2e-send-money.gif" alt="A recorded browser test: the customer enters 100 USD, picks a recipient, sees the transfer on its way, and the balance drops by 100.50 USD" width="800"></p>

Every run publishes a **[dashboard](https://rajaram-kannuri.github.io/tideway-qa-automation/)**. It shows the verdict, the trend over the last 60 runs, each project, every known defect and whether it still reproduces, and the slowest tests. From there you can open the full report, with a video of every browser test.

<p align="center"><a href="https://rajaram-kannuri.github.io/tideway-qa-automation/"><img src=".github/assets/dashboard.png" alt="The results dashboard: Run PASSED, 567 checks, 543 passed, 24 expected failures from 19 open known defects, 0 unexpected, 0 flaky" width="800"></a></p>

## How it works

```mermaid
flowchart TB
    subgraph QA["tideway-qa (this repository)"]
        T["tests/<br/>api · e2e · unit"] --> F["fixtures<br/>fresh funded account per test"]
        F --> S["services and page objects"]
        O["independent oracle<br/>(TypeScript BigInt + Python decimal)"] -.expected amounts.-> T
    end
    S -- "HTTP + browser only" --> P["Tideway<br/>BASE_URL"]
    P -- "publishes" --> C["OpenAPI contract"]
    C -- "every response validated" --> F
    QA -- "push to main" --> CI["GitHub Actions<br/>verify → regression"]
    CI --> R["redact + secret scan"] --> D["GitHub Pages<br/>dashboard · report · videos"]
```

## What makes it different

- 🔒 **Black-box.** The framework knows Tideway through only three things: a base URL, the OpenAPI contract that URL publishes, and the documented sandbox controls (`/v1/test-data/*`). It never imports, builds or starts product code, and lint rejects any import that tries.
- 🧮 **An independent money oracle.** Expected fees, FX conversions and ledger postings are calculated twice, in TypeScript with BigInt and in Python with `decimal`, and never read back from the product.
- 🐞 **Known defects stay visible, and narrowly scoped.** `knownDefect('TW-003', …)` wraps the single assertion that reproduces a defect. If the defect stops reproducing, the run goes red until someone confirms the fix.
- 🛡️ **Secrets never reach an artifact.** Card numbers, tokens and webhook secrets are redacted as evidence is recorded and again after the run, then a scan gates every upload. Videos are safe too, because payment fields are blurred inside the page while it records.
- 🎯 **Planted defects prove the tests can fail.** Each test must fail for the right reason against a deliberately broken instance.
- 🤖 **AI agents with guard-rails.** [`.claude/`](.claude/) adds slash commands, such as `/plan-tests`, `/generate-tests`, `/heal-tests` and `/audit-pr`, plus hooks that block sleeps, skips, retries and any access to the product's source.
- 📐 **Standard Playwright layout.** Framework code is in `src/` and tests in `tests/`. Rules for people and agents are in [AGENTS.md](AGENTS.md), and the reasons behind them in [Design](#design).

## Quick start

```sh
npm run setup                 # dependencies + browser
cp .env.example .env          # set BASE_URL, CONTRACT_URL, WEBHOOK_SECRET
npm run verify                # typecheck, lint, unit tests: no product needed
npm test                      # everything, against a Tideway started in fixed-rate mode
npm run report                # open the HTML report
```

## All commands

> [!TIP]
> Start Tideway the way your team does, in fixed-rate mode; the framework never starts it. If it is unreachable or not on fixed rates, the setup check ([scripts/global-setup.ts](scripts/global-setup.ts)) stops the run and says why.

| | Command | What it runs | Needs Tideway |
|:---:|---|---|:---:|
| ✅ | `npm run verify` | typecheck, lint (folder rules included), then 165 unit tests | — |
| 🔌 | `npm run test:api` | setup check, then `tests/api` (347), contract checks included | ✔ |
| 🖥️ | `npm run test:e2e` | setup check, then the browser journeys in `tests/e2e` (54) | ✔ |
| 🚀 | `npm test` | every project: 567 tests | ✔ |
| 🔁 | `npm run test:stability` | api + e2e, each test `REPEAT_EACH` times (default 5), no retries: one flaky test fails the run | ✔ |
| 📊 | `npm run report` | open the HTML report (`reports/html`, or `<REPORTS_DIR>/html`) | — |

One file: `npx playwright test tests/api/cards.spec.ts`.

<details>
<summary><b>Every other command</b>: setup, unit, smoke, planted defects, golden values, redaction, format</summary>

| Command | What it runs | Needs Tideway |
|---|---|---|
| `npm run setup` | `npm ci`, then the browser named by `BROWSER` (default `chromium`) | no |
| `npm run test:unit` | `tests/unit` (165): the expected-value and IBAN checksum oracles against hand-worked, Python-computed and published reference values (78), and the framework's own tests in `tests/unit/framework` (87). Needs no settings at all | no |
| `npm run test:smoke` | every test tagged `@smoke`: one fast path per area | yes |
| `npx playwright test --project=smoke` | `tests/smoke` (2): offline check of the single-file HTML build. The project exists only when `STANDALONE_PAGE` is set | no server |
| `npm run planted -- --stable <url> --planted <defect>=<url> …` | the planted-defect proof ([below](#planted-defect-proof)) | one instance per URL |
| `npm run golden` | regenerates `src/data/golden.ts` from `scripts/golden.py` | no (needs `python3`) |
| `npm run artifacts:redact` / `artifacts:scan` | redact `test-results/` and `reports/` (traces and zips included), then fail if any token, secret or card number survives | no |
| `npm run format` | Prettier check; it reports, it does not rewrite | no |

</details>

### What a run writes

Reports go under `reports/` (or `REPORTS_DIR`), Playwright's per-test output under `test-results/` (or `TEST_RESULTS_DIR`). Both are git-ignored.

| | File | What is in it |
|:---:|---|---|
| 📝 | **`summary.md`** | **Read this first**; CI adds it to the job summary. Outcome counts, each failure as a business statement (amounts expected against actual, transfers and their timelines, correlation IDs), each known defect and whether it still fails for its documented reason, and contract operations never exercised. |
| 🎬 | **`html/`** | The Playwright report. A video of every browser test (`VIDEO`, default `on`). Failing tests also carry `evidence.md` / `evidence.json` (every amount check, timelines, the last API calls with correlation IDs, all redacted), `contract-violations.txt` when a response broke the contract, a masked screenshot for UI tests, and a trace without screenshots. |
| 📜 | **`contract/`** | The contract the instance published for this run, and the calls observed. |
| 🧾 | **`run.json`** | Base URL, build label, environment and rate source. |
| 🤖 | **`junit.xml`**, **`results.json`** | For CI widgets and scripts. |

### Deciding on a release

```mermaid
flowchart TB
    A([Run finishes]) --> U{Unexpected<br/>failure?}
    U -- yes --> X[🛑 Block]
    U -- no --> C{Contract violation<br/>on any response?}
    C -- yes --> X
    C -- no --> S{Secret left in<br/>artifacts?}
    S -- yes --> X
    S -- no --> K{Known defect fixed,<br/>or failing differently?}
    K -- yes --> X
    K -- no --> B{Open defect rated<br/>blocker?}
    B -- yes --> R[⚠️ Risk owner decides<br/>on its merits]
    B -- no --> G[✅ Release]
```

No retries, so a red result is never hidden by a rerun. A known defect that stops reproducing blocks until someone confirms the fix and removes its `knownDefect` wrapper. A contract violation fails the test at teardown. A secret in an artifact fails the scan, and nothing is uploaded. In the planted-defect job, a planted defect not caught for its intended reason means a guard was weakened.

> [!IMPORTANT]
> **Five open defects are rated `blocker`** in [src/data/known-defects.ts](src/data/known-defects.ts): money moving wrongly, or fraud made easier. Money tests can be green while they stay open.

| | Defect | Area | What goes wrong |
|:---:|---|---|---|
| 🛑 | [TW‑003](docs/defects.md#tw-003) | 3-D Secure | a card removed during 3-D Secure is still charged |
| 🛑 | [TW‑004](docs/defects.md#tw-004) | Cash pickup | pickup references are predictable |
| 🛑 | [TW‑110](docs/defects.md#tw-110) | Input validation | a currency sent as a JSON array books real money into a phantom balance |
| 🛑 | [TW‑112](docs/defects.md#tw-112) | Fraud | failed card saves are never throttled, so the API can be used for card testing |
| 🛑 | [TW‑150](docs/defects.md#tw-150) | Idempotency | after a server error on "Confirm and pay", the page retries with a new idempotency key: the customer has paid but is told it failed |

## Folder map

Dependencies only point downward. Lint enforces the order, and [lint-boundaries.spec.ts](tests/unit/framework/lint-boundaries.spec.ts) proves each rule with a deliberate violation.

```mermaid
flowchart TB
    T["🧪 tests/<br/>api · e2e · unit"] --> FX["🧰 fixtures + testkit<br/>what a test is given"]
    FX --> PG["🖥️ pages<br/>page objects"]
    PG --> CP["🧩 components<br/>parts of pages"]
    CP --> H["🔧 helpers<br/>services · funding · sandbox"]
    H --> D["📦 data<br/>factories · defects · golden"]
    D --> L["⚙️ lib<br/>HTTP · contract · redaction<br/>knows nothing of Tideway"]
    L --> U["🧮 utils<br/>money · oracle · constants<br/>pure: no Playwright"]
```

| Folder | One job |
|---|---|
| [`src/pages/`](src/pages), [`src/components/`](src/components) | Page and component objects; role, label and text locators only |
| [`src/fixtures/`](src/fixtures) | A fresh funded customer, the payout partner, contract checking and evidence for every test |
| [`src/helpers/`](src/helpers) | One service per API resource, funding strategies, assertions, the sandbox driver (data, clock, partner) |
| [`src/data/`](src/data) | Factories, defaults, the known-defect register, golden values, planted defects, redaction rules |
| [`src/lib/`](src/lib) | Core libraries with nothing about Tideway: HTTP session, OpenAPI validator, redaction, reporting, settings |
| [`src/utils/`](src/utils) | Pure code: `Money`, the expected-value oracle, product rules and vocabulary, each written once |
| [`tests/`](tests) | `api/`, `e2e/`, `smoke/`, `unit/` (the framework's own tests in `unit/framework/`) |
| [`scripts/`](scripts) | Setup check, planted-defect proof, Python golden table, dashboard, artifact redaction and scan |
| [`docs/`](docs) | [Defects with evidence](docs/defects.md) and the [risk → test matrix](docs/risk-coverage-matrix.md) |
| [`.claude/`](.claude) | The AI agent layer ([below](#ai-agents)) |

<details>
<summary><b>The full tree, file by file</b></summary>

```
package.json, playwright.config.ts, tsconfig.json
.env (local, git-ignored), .env.example
README.md, AGENTS.md, CLAUDE.md
.claude/        the AI agent layer: agents/, commands/, skills/, hooks/, settings.json (see "AI agents" below)
.mcp.json       the Playwright MCP server, for agents to look at the live page
src/
  pages/        page objects: BasePage, AppPage, SendMoneyPage, BalancesPage, ActivityPage, ConvertPage
  components/   parts of pages: BaseComponent, AmountStep, RecipientForm, CardForm, ReviewAndPay,
                CardChallenge, TransferStatus, Navigation, DeveloperTools
  fixtures/     api.fixture.ts (customer, partner, tideway, evidence, contract), ui.fixture.ts (app), index.ts
  helpers/      Tideway-specific building blocks:
    api/          one service per Tideway API resource, the TidewayApi client, the payout partner (signed webhooks),
                  idempotency.ts (Idempotency-Key header and fresh keys)
    funding/      one strategy per funding method: balance, card, bank transfer
    assertions/   expectAmounts, expectPostings, expectNoFinancialChange, ...
    environment/  sandbox driver (test data, clock, partner behaviour), preflight.ts (the fixed-rate check)
    send-money.helper.ts (startTransfer, sendFunded, ...), setup.helper.ts (ensureRecipient, ensureCard),
    ui-network.helper.ts (recognises the page's own API calls), contract.helper.ts, redaction.ts (REDACT),
    problem.ts (problemOf), evidence.ts (transferEntity)
  lib/          core libraries, not about Tideway: anything product-specific (the correlation header, the
                shape of an API id) is passed in by the Tideway code, not written here
    http/         HTTP session (correlation IDs, call log), ApiService base class, ApiResponse
    contract/     OpenAPI response validator, coverage, contract download, openapi.ts (HTTP_METHODS, ...)
    redaction/    removes card numbers, tokens and secrets from evidence and artifacts
    reporting/    per-test evidence, CI summary reporter, conventions.ts (annotation and attachment names,
                  evidence limits)
    settings.ts   the only place environment variables are read (loads .env)
    run-conventions.json  names shared with the .mjs scripts: output folders, report files, tags, projects,
                  browsers, the redaction rules path
    known-defect.ts, matchers.ts, factory.ts (factory base class), ids.ts, step.ts, screenshot.ts,
    recording-mask.ts (blurs payment fields in videos)
  utils/        pure code, no Playwright, imports nothing else in src/:
    constants/    product rules and vocabulary, each written once: corridors and rails (corridors.ts), cards,
                  transfer lifecycle, pricing policy, product limits (product.ts), API error codes (errors.ts),
                  headers, paths and ID shapes (protocol.ts), wait bounds (timing.ts)
    expected/     expected values worked out independently: pricing, ledger postings
    money/        Money, rounding, currencies
    iban.ts       ISO 13616 checksum oracle
    types.ts (API request and response types), text.ts, signing.ts, define-settings.ts
  data/         test data: defaults.ts (default send, opening balances, journey()), recipient and card
                factories, worked-examples.ts, golden.ts (generated by scripts/golden.py), planted-defects.json
                (each planted defect and the failure it must cause), known-defects.ts (the TW-xxx register),
                openapi.pinned.yaml (pinned copy of the published contract), redaction-rules.json
  testkit.ts    everything tests may import, in one place
tests/
  api/          API tests, including contract.spec.ts
  e2e/          browser journeys
  smoke/        single-file HTML build check (runs only when STANDALONE_PAGE is set)
  unit/         expected-value tests; unit/framework/ holds the framework's own tests
test-results/   Playwright output: traces, videos, masked failure screenshots (git-ignored)
reports/        html/, junit.xml, results.json, summary.md, contract/ (git-ignored)
scripts/        global-setup.ts (checks Tideway is reachable and on fixed rates, downloads its contract),
                planted-defects.mjs, golden.py, dashboard.mjs + dashboard/ (the results dashboard), artifacts.mjs + artifacts/ (redact and scan),
                install-browser.mjs (npm run setup), show-report.mjs (npm run report),
                check-playwright-version.mjs (CI), run-conventions.mjs (settings for the .mjs scripts)
docs/           defects.md (defects and evidence), risk-coverage-matrix.md (risk → test)
```

</details>

> [!NOTE]
> **No `playwright/.auth` folder and no global teardown, on purpose.** Every test creates its own sandbox customer through the API, so there is no shared login to save and nothing to clean up afterwards.

## Design

### Goals, and what is deliberately not built

| | Goal | What it means in practice |
|:---:|---|---|
| 🔒 | **Black-box** | Only a base URL, its published contract and the documented sandbox controls. |
| 📖 | **Readable tests** | A test states business intent. It never builds a URL, does arithmetic on amounts, uses a CSS id or sleeps. |
| 🎯 | **Trustworthy results** | No retries. Planted defects prove each test fails for the right reason. Known defects stay visible and narrowly scoped. Evidence is redacted before it leaves the machine. |
| 🧷 | **Nothing hard-coded** | Environment in settings, product rules and vocabulary in `src/utils/constants`, test data in `src/data`, each written once. |
| 🚫 | **Not built** | Performance or load testing, visual regression, the product's own unit tests, and a driver for a deployed environment (the interface exists; `TEST_ENV=remote` is a seam). |

### Patterns, and why

| Pattern | Where | Why |
|---|---|---|
| Service object, one per API resource | `src/helpers/api/*.service.ts` | Paths, headers and field names live in one place. |
| Two method styles | every service | `send()` must succeed and throws `ApiError` with the correlation ID; `sendRaw()` returns the response for tests whose subject is the status. A failed setup reads differently from a failed assertion. |
| Page object + component object | `src/pages`, `src/components` | Role, label and text locators only; a missing label shows up as an accessibility defect. |
| Factory + builder | `src/data/*.factory.ts` | Valid by default; a test states only what matters: `recipients.build({ rail: 'PH/WALLET' }).without('walletNumber')`. |
| Strategy | funding methods, environment driver | A new funding method or environment is one new file; the tables pick it up. |
| Fixture injection | `src/fixtures` | Every test gets a fresh funded customer, an observed session, contract checking and evidence capture. |
| Independent oracle | `src/utils/expected`, `scripts/golden.py` | Expected amounts come from a separate calculation (BigInt in TypeScript, `decimal` in Python), never from the product's answer. |
| Custom matchers | `src/lib/matchers.ts` | Failures read in domain terms: `expect(t.fee).toEqualMoney('0.50 USD')`. |
| Registry | `src/data/known-defects.ts` | Each known defect is declared once and referenced by ID from its test. |

### Isolation and determinism

```mermaid
sequenceDiagram
    autonumber
    participant T as Test
    participant F as Fixtures
    participant S as Sandbox controls<br/>/v1/test-data/*
    participant P as Tideway API
    F->>S: create a funded customer for this test only
    T->>P: quote, send, pay (keys derived from test ID + repeat index)
    P-->>F: every response validated against the contract
    T->>S: advance the clock, or make the payout partner fail
    T->>P: read the transfer and ledger
    T->>T: compare with the independent oracle
    F-->>F: on failure: attach calls, timeline, evidence (redacted)
```

- **Own customer per test**, with its own balances, clock, rates and partner behaviour: full parallelism, no ordering, no shared state.
- **Fixed rates required**: setup refuses to start otherwise.
- **Time is moved, never waited for**: the sandbox clock replaces sleeps. Idempotency keys and event IDs come from the test ID and repeat index, so repeats never collide.
- **No retries**: stability is measured with `--repeat-each`.

### Evidence, redaction and known defects

Every API call is recorded with its correlation ID; on failure the fixture attaches the last calls and the transfer timeline. Redaction runs twice with the same module and rules ([src/data/redaction-rules.json](src/data/redaction-rules.json)), and a scan gates every upload:

```mermaid
flowchart LR
    E[Evidence recorded] --> R1[Redact in-process] --> A[Report, traces, zips, videos] --> R2[Redact again] --> S{Scan: tokens, secrets,<br/>card numbers}
    S -- clean --> U[✅ Upload and publish]
    S -- anything found --> X[🛑 Job fails, nothing uploaded]
```

Videos cannot be redacted after the fact, so payment fields are blurred inside the page before it is first painted ([src/lib/recording-mask.ts](src/lib/recording-mask.ts)).

A known defect wraps only the one assertion that reproduces it: `await knownDefect('TW-003', /symptom/, async () => { … })`. The rest of the test must still pass, and every run lists all known defects, so none disappear from view:

```mermaid
flowchart LR
    K["knownDefect('TW-003', /symptom/, …)"] --> O{The wrapped assertion…}
    O -- fails with the documented symptom --> A[🟧 Expected failure<br/>listed, build stays green]
    O -- fails any other way --> B[🟥 Real failure<br/>the defect changed shape]
    O -- passes --> C[🟥 Real failure<br/>looks fixed: confirm and close]
```

### Planted-defect proof

A planted defect is a deliberate bug in a separately started Tideway instance. There are 15, each mapped to the tests that must catch it:

`refund-no-fee` · `float` · `dupe` · `fee-twice` · `race` · `precision` · `expiry` · `drift` · `webhook-race` · `late-event` · `pan-leak` · `card-refund-balance` · `3ds-skip` · `replay` · `refund-label`

`npm run planted -- --stable <url> --planted refund-no-fee=<url> …` runs the tests tagged `@planted:<defect>`. The stable instance must pass, and each planted instance must fail with that defect's intended-reason message (patterns in [src/data/planted-defects.json](src/data/planted-defects.json)). A timeout or setup error does not count as caught. There are no default URLs; whoever provides the instances starts them.

### Adding to it

| To add… | Change | Picked up by |
|---|---|---|
| An endpoint | the pinned contract, plus an `x()` / `xRaw()` pair on the service that owns the resource | the coverage report, which lists the operation until a test calls it |
| A corridor or payout rail | a row in `src/utils/constants/corridors.ts`, golden cases in `scripts/golden.py` | the table-driven quote, recipient and lifecycle tests |
| A funding method | a `FundingStrategy` in `src/helpers/funding/`, registered in `index.ts` | the lifecycle and refund tables, which iterate over every strategy |
| An environment | an `EnvironmentDriver`, selected with `TEST_ENV`; tag tests needing a missing control (`@needs:clock`) instead of weakening them | every live test |
| Another product | nothing in `src/lib`, `src/utils/money`, `BasePage`, `BaseComponent`: they carry over unchanged | — |

### AI agents

`.claude/` turns the rules in [AGENTS.md](AGENTS.md) into a working team for Claude Code. The commands run common authoring, diagnosis and review workflows.

```mermaid
flowchart LR
    P["/plan-tests"] --> G["/generate-tests"] --> S["/stability"] --> A["/audit-pr"]
    G -. red .-> H["/heal-tests"]
    H -- test or timing bug --> G
    H -- product bug --> D["/record-defect"]
```

| Command | What it does | Agents and skills it uses |
|---|---|---|
| `/bootstrap` | First-time setup: Node version, browsers, `.env` names (never values), Tideway reachable and on fixed rates, `npm run verify` | |
| `/plan-tests <feature>` | A test plan mapped to the risks in the matrix, listing what exists and what must be added | `test-planner` |
| `/generate-tests <plan>` | Writes the tests, API and browser in parallel, then proves them with `--repeat-each=3` | `api-test-author`, `ui-test-author`; skills `create-api-test`, `create-ui-test`, `create-page-object`, `create-api-service`, `create-factory` |
| `/heal-tests [file]` | Runs, then sorts each failure into test bug, timing assumption, product defect or environment, and fixes only the first two | `test-healer`, `defect-recorder` |
| `/record-defect <test>` | Wraps the one reproducing assertion in `knownDefect`, registers TW-xxx, writes the evidence | `defect-recorder`; skill `record-known-defect` |
| `/audit-pr [base]` | Reviews a diff against the six rules and the Definition of done | `pr-auditor` |
| `/trace-coverage` | Contract operations, status codes and risks without a test; stale matrix links | `coverage-tracer` |
| `/validate-selectors` | Role, label and text locators only; checks them against the live page | Playwright MCP |
| `/stability [n]` | `--repeat-each=n`; any flaky test goes to the healer | `test-healer` |
| `/full-pipeline` | Static checks, full suite with preflight, redaction, scan and release decision | |

> [!CAUTION]
> **Guard-rail hooks** ([.claude/hooks/](.claude/hooks/)) check matching Claude Code tool calls. `guard-test-rules.mjs` refuses an edit that adds `waitForTimeout`, `setTimeout`, `test.skip`, `.only`, a bare `test.fail()` or retries. `guard-black-box.mjs` blocks explicit product-source paths and common direct `.env` reads. `check-edited-file.mjs` lints and format-checks each edited file and hands problems straight back to the agent. Healing never weakens a test: a product failure becomes a known defect with evidence.

## What a test looks like

Shortened from [tests/api/financial-integrity.spec.ts](tests/api/financial-integrity.spec.ts):

```ts
import { test, expect } from '@tideway/fixtures';
import { FAILURE_REASONS, expectAmounts, sendFunded } from '@tideway/testkit';

test('a failed payout refunds everything the customer paid, fee included', { tag: ['@money', '@refund'] }, async ({ customer, partner, evidence }) => {
  const { transfer: t, expected } = await sendFunded(customer, { funding: 'CARD' });   // helper: quote, recipient, send, pay
  (await partner.failed(t.payoutId!, FAILURE_REASONS.recipientAccountClosed)).expect(200, 'partner reports the payout failed');

  const after = await customer.transfers.get(t.id);                                     // API service
  expectAmounts(evidence, `refund of ${t.id}`, [                                        // expected values come from src/utils/expected,
    ['paid by customer', expected.debit, after.sourceDebit],                            // never from the product's response
    ['refunded to customer', expected.debit, after.refundedAmount],
  ]);
  expect(after.refundedTo, 'the refund must go back to the original funding source').toBe('CARD');
});
```

| | Rule this example follows |
|:---:|---|
| 📥 | Tests import only from `@tideway/fixtures`, `@tideway/fixtures/ui.fixture` and `@tideway/testkit`. |
| 🧮 | Expected amounts come from `src/utils/expected/`, never from the product's own response. |
| 🧷 | Nothing is typed in twice: product words come from `src/utils/constants/`, test data from `src/data/`. |
| ⚡ | Every test gets its own sandbox customer, so tests run in parallel with no shared state. |

## Settings

All settings are read in [src/lib/settings.ts](src/lib/settings.ts) and checked before any test runs. Copy [.env.example](.env.example) to `.env` (git-ignored); a variable already set in the shell or CI wins. Unit tests need none of them.

> [!IMPORTANT]
> **Three are required for api and e2e, and have no default:** `BASE_URL` (the instance under test), `CONTRACT_URL` (its OpenAPI contract: a URL or file path; `${BASE_URL}` is replaced, e.g. `${BASE_URL}/openapi.yaml`) and `WEBHOOK_SECRET` (the payout-partner webhook secret). A missing one stops the run with a message that names it.

<details>
<summary><b>Every setting</b> (17), with defaults</summary>

| Variable | Meaning | Default |
|---|---|---|
| `BASE_URL` | The Tideway instance under test | none: required for api and e2e |
| `CONTRACT_URL` | Where its OpenAPI contract is: a URL, or a file path if the team hands you a file. `${BASE_URL}` is replaced, e.g. `${BASE_URL}/openapi.yaml`. Ask the team where it is published | none: required for api and e2e |
| `WEBHOOK_SECRET` | Payout-partner webhook secret | none: required for api and e2e |
| `TEST_ENV` | `sandbox` (documented test-data endpoints), or `remote` (a seam, not implemented) | `sandbox` |
| `STANDALONE_PAGE` | Path or URL of the single-file HTML build; the `smoke` project exists only when this is set | unset |
| `TIDEWAY_BUILD_LABEL` | The build name printed in evidence | `stable` |
| `CONTRACT` | `off` disables response validation (for diagnosis only, never in CI) | `on` |
| `BROWSER` | Browser for e2e and smoke: `chromium`, `firefox` or `webkit`. `npm run setup` installs the one named here | `chromium` |
| `WORKERS` | Parallel workers: a number (`4`) or a share of the CPU cores (`50%`) | Playwright's default |
| `TEST_TIMEOUT_MS` | Time limit for one test, in milliseconds | `30000` |
| `E2E_TIMEOUT_MS` | Time limit for one browser journey | `45000` |
| `EXPECT_TIMEOUT_MS` | How long a web-first assertion keeps retrying | `7000` |
| `TRACE` | When to keep a trace: `retain-on-failure`, `retain-on-first-failure`, `on`, `off` | `retain-on-failure` |
| `VIDEO` | Video of browser tests: `on`, `retain-on-failure`, `off` | `on` |
| `REPORTS_DIR` | Where reports go. Give each parallel agent its own, for example `reports/agent-a` | `reports` |
| `TEST_RESULTS_DIR` | Where Playwright's per-test output goes (traces, masked failure screenshots) | `test-results` |
| `REPEAT_EACH` | How many times `npm run test:stability` runs each live test. Read by the npm script, so set it in the shell or CI, not in `.env` | `5` |

`GITHUB_ACTIONS` (set by GitHub) switches on Playwright's GitHub reporter; elsewhere the console shows a plain list.

</details>

Two things are deliberately **not** settings:

- **Retries are always 0.** A retry hides a flaky test and can repeat a payment. Stability is measured with `--repeat-each` instead.
- **Videos always blur payment data.** Redaction cannot remove a card number from pixels, so the fixtures blur the card number, security code and holder name fields and the developer tools panel inside the page, before its first paint ([src/lib/recording-mask.ts](src/lib/recording-mask.ts)). The DOM is untouched, so locators and assertions are unaffected; [tests/e2e/recording-privacy.spec.ts](tests/e2e/recording-privacy.spec.ts) proves it on the real page. Screenshots in traces and automatic screenshots stay off; failure screenshots are taken by the fixture with the same fields masked.

### CI/CD

```mermaid
flowchart LR
    PR(["Pull request"]) --> V1["verify<br/>typecheck · lint · unit · golden current"] --> SM["smoke<br/>tests tagged smoke"]
    M(["Push to main"]) --> V2["verify"] --> RG["regression<br/>full suite vs Tideway's image"]
    DP(["Tideway deployed"]) --> V2
    RG --> PB["publish-report<br/>redact · scan · GitHub Pages"]
    N(["Nightly"]) --> ST["stability<br/>REPEAT_EACH, no retries"]
    MN(["Manual"]) --> PL["planted-defect proof"]
```

| When | What runs | Blocks on failure |
|---|---|---|
| Pull or merge request | verify (typecheck, lint, unit tests, golden values current), then `@smoke` tests | the merge |
| Push to `main` | verify, the full regression, then the published dashboard | — (reports the commit) |
| Tideway is deployed | verify, then the full regression against the instance just deployed | the release, if Tideway's pipeline waits for it |
| Nightly | every live test `REPEAT_EACH` times, no retries | — (flaky counts as failed) |
| Manual | the planted-defect proof, or (GitHub) a regression against any `base_url` | — |

Every test job redacts its output and then scans it; if a secret survives, the job fails and nothing is uploaded. The build label in evidence comes from the commit ref.

<details>
<summary><b>CI variables</b>: how GitHub and GitLab map onto the settings</summary>

Both pipelines ([.gitlab-ci.yml](.gitlab-ci.yml), the primary one, and [.github/workflows/ci.yml](.github/workflows/ci.yml)) map their own variables onto the settings above:

| CI variable | Becomes | Notes |
|---|---|---|
| `TIDEWAY_BASE_URL` | `BASE_URL` | required |
| `TIDEWAY_CONTRACT_URL` | `CONTRACT_URL` | required |
| `TIDEWAY_WEBHOOK_SECRET` | `WEBHOOK_SECRET` | required; a masked variable in GitLab, a repository secret in GitHub |
| `TIDEWAY_TEST_ENV` | `TEST_ENV` | optional |
| `TIDEWAY_IMAGE` (GitHub) | a Tideway service container in each test job | optional; e.g. `ghcr.io/rajaram-kannuri/tideway-app:latest`. Empty: no container, `TIDEWAY_BASE_URL` is tested as is |
| `TIDEWAY_STANDALONE_URL` | `STANDALONE_PAGE` | optional; the smoke project runs only when set |
| `REPEAT_EACH`, `BROWSER` | the same names | optional |
| `ARTIFACT_RETENTION` (GitLab), `ARTIFACT_RETENTION_DAYS` (GitHub) | how long uploaded evidence is kept | default 14 days |
| `PLAYWRIGHT_VERSION` (GitLab) | the CI image's Playwright | the verify job fails if it differs from `@playwright/test` in `package.json` |

</details>

<details>
<summary><b>Testing the published Docker image</b>: a fresh, disposable Tideway in every job</summary>

Tideway publishes a Docker image on every push to its `main`. Set the repository variable `TIDEWAY_IMAGE` to it, and each test job (`smoke`, `regression`, `stability`) starts a fresh copy as a service container, in fixed-rate mode, waits for its health check, tests it and discards it with the job. No hosted instance is needed, and every run starts from the same clean state. Set the other variables to match:

| Variable | Value with the image |
|---|---|
| `TIDEWAY_IMAGE` | `ghcr.io/rajaram-kannuri/tideway-app:latest` (or a `:sha-<commit>` tag to pin one build) |
| `TIDEWAY_BASE_URL` | `http://localhost:4010` |
| `TIDEWAY_CONTRACT_URL` | `${BASE_URL}/openapi.yaml` |
| `TIDEWAY_WEBHOOK_SECRET` (secret) | the image's test webhook secret (Tideway's README: `WEBHOOK_SECRET`) |

This stays black-box: the pipeline runs a released artifact and never checks out, reads or builds Tideway's source. The image is published for linux/amd64 (GitHub's hosted runners) and linux/arm64 (Apple silicon), so the same tag also runs locally.

</details>

<details>
<summary><b>Hooking it to Tideway's deploy</b>: GitLab trigger or GitHub <code>repository_dispatch</code></summary>

The framework never deploys Tideway; Tideway's pipeline tells it where the new build is.

- **GitLab**: from Tideway's pipeline, after deploy, a multi-project trigger with the URL as a variable:

  ```yaml
  qa:
    stage: verify-deploy
    variables: { TIDEWAY_BASE_URL: $DEPLOYED_URL }
    trigger: { project: <group>/tideway-qa-automation, strategy: depend }
  ```

  `strategy: depend` makes Tideway's pipeline fail if the regression fails. Trigger variables override this project's, so the same pipeline tests whichever environment was deployed.

- **GitHub**: Tideway's workflow sends a `repository_dispatch` event:

  ```sh
  gh api repos/<owner>/tideway-qa-automation/dispatches \
    -f event_type=tideway-deployed -F 'client_payload[base_url]=https://<deployed-url>'
  ```

  `client_payload[contract_url]` is optional. The token needs permission to start workflows in this repository.

**Before the first run**: push this repository, set the variables above, and make sure the runner can reach `TIDEWAY_BASE_URL` (a runner in the cloud cannot reach `127.0.0.1` on a laptop). The instance must publish fixed rates; the setup check stops the run with an explanation if it does not.

</details>

## Status

**[Live dashboard](https://rajaram-kannuri.github.io/tideway-qa-automation/)** of the latest regression on `main`: verdict, counts, the trend over the last 60 runs, each project, every known defect and how it behaved, failures and the slowest tests. From there, [report/](https://rajaram-kannuri.github.io/tideway-qa-automation/report/) is the full Playwright report with a video of every browser test, and [summary.md](https://rajaram-kannuri.github.io/tideway-qa-automation/summary.md) is the run summary. The `publish-report` job rebuilds it after every push ([scripts/dashboard.mjs](scripts/dashboard.mjs)), carries the trend over in `history.json`, starts only from evidence that passed the redaction scan, and scans the finished site again before deploying it.

| Latest CI run | Result |
|---|---|
| [10 Dec, push to `main`](https://github.com/RajaRam-Kannuri/tideway-qa-automation/actions/runs/48498521152), against the published image `ghcr.io/rajaram-kannuri/tideway-app:latest` in fixed-rate mode | ✅ **567 checks: 543 passed, 24 expected failures** (19 open known defects, TW-114 in 6 corridors), **0 unexpected, 0 flaky**. 69.9 s of tests; regression job 1 min 56 s including container start. Evidence scan clean |

<details>
<summary><b>Every measurement so far</b>, with how and where it was taken</summary>

Earlier local runs: macOS (Apple silicon), Node 24, Chromium, against one local Tideway instance in fixed-rate mode. That instance was started by hand from the product's folder by the AI assistant working on this repository (the framework itself never starts it), then reached only through `BASE_URL`. Every number comes from `reports/results.json` or the command's own output.

| Check | Result |
|---|---|
| IBAN validation, 10 Dec: `tests/api/recipients.spec.ts` `--repeat-each=3` against a local Tideway (setup skipped: that instance ran live rates; recipient rules do not depend on rates) | 216 runs: 195 passed, 21 known defects failing as documented (TW-114 in all 6 SEPA corridors, TW-101); **0 unexpected, 0 flaky**. `tests/unit/iban.spec.ts`: 7 passed |
| **GitHub Actions pipeline**, 10 Dec, [first run](https://github.com/RajaRam-Kannuri/tideway-qa-automation/actions/runs/48412945782) (push to `main`) | verify passed; regression against the published image `ghcr.io/rajaram-kannuri/tideway-app:latest`, started as a service container in fixed-rate mode: 545 expected outcomes, 527 passed, 18 known defects failing as documented, **0 unexpected, 0 flaky**; 1.2 min; evidence scan clean (52 files) |
| `npm test` (all projects), 10 Dec, against Tideway's Docker image (fixed rates), started as the GitHub pipeline starts it | 545 expected outcomes: 527 passed, 18 known defects failing as documented; **0 unexpected, 0 flaky**; 36.9 s. The image was built natively for Apple silicon from the product's source at the commit that was then published |
| `npm test` (all projects), 9 Dec | 543 expected outcomes: 524 passed, 19 known defects failing as documented; **0 unexpected, 0 flaky**; 39.8 s |
| The five newest files (HTTP protocol, auth and access, documented errors, races, browser resilience), `--repeat-each=3` | 235 expected outcomes, **0 unexpected, 0 flaky** |
| `tests/api/races.spec.ts`, `--repeat-each=10` and `=20` (before the files were combined) | 141 and 281 passed, 0 flaky |
| Stability, api + e2e `--repeat-each=3` (before the five newest files) | 943 runs, **0 unexpected, 0 flaky** |
| `unit` with no settings at all | 148 passed |
| Redaction gate | redact, then scan: clean (76 files). On 8 Dec a deliberately leaky failing test made the scan fail, including inside the HTML report's trace zip; after redaction it was clean. |
| typecheck, lint, format | clean (lint: 0 errors, 2 warnings in framework tests) |
| Planted defects | all 15 have tagged tests (29), all pass on the stable instance; not run against planted instances in this build |

</details>

> [!NOTE]
> **What the first CI run found.** It failed twice, both for real reasons: the product's contract had changed (the pinned copy was reviewed and updated), and TW-111 had stopped reproducing because the product added a 1 MB body limit (the fix was confirmed and the test became a regular regression test). The new test then found that the product's 413 and 429 bodies carried a field outside the contract's `Error` schema; the product moved it into `detail`.

### Not run yet

| | Area | Where it stands |
|:---:|---|---|
| ⬜ | **GitLab pipeline** | No GitLab runner is connected. The file parses and every command it runs passes locally; it does not yet start the published image (GitHub does). GitLab documents variable expansion in `image:` but not in `artifacts:reports`, so the JUnit path is the pattern `**/junit.xml`. |
| ⬜ | **GitHub `smoke`, `stability`, `planted-defects` jobs** | Not triggered yet: they start on a pull request, the nightly schedule and a manual run. |
| ⬜ | **Planted-defect runs** | Not run against planted instances. |
| ⬜ | **The `smoke` project** | No single-file HTML build was supplied. |
| ⬜ | **Other browsers, deployed environments** | Chromium only, local and CI containers only. |
| ⬜ | **Performance, load, accessibility beyond accessible names** | Out of scope. The 405/412/413/415/429 tests assert safety properties, because the contract documents none of those statuses; rate limits were probed on a local instance only. |
