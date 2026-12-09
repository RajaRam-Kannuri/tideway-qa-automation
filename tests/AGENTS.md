# AGENTS.md: tests

## Imports
- API, unit and smoke tests: `import { test, expect } from '@tideway/fixtures'`.
- Browser tests (`e2e/`): `import { test, expect } from '@tideway/fixtures/ui.fixture'`.
- Everything else comes from `@tideway/testkit`.
- Lint blocks every other `@tideway/*` path and any path into `src/`.
- Exception: `tests/unit/framework/` tests the framework itself and imports from `src/` directly.

## Fixtures
- `customer`: an isolated sandbox account, created through the API for this test only and funded with `DEFAULT_OPENING_BALANCES` (5,000.00 USD, from `src/data/defaults.ts`). There is no shared login state, so there is no `playwright/.auth` folder. The payout partner answers only when the test tells it to.
- `tideway`: `newCustomer()`, `platform`, `attach()`.
- `partner`: signed webhooks.
- `evidence`: amounts and entities, attached when a test fails.
- `contract`: the published contract.
- `app` (browser tests only): `{ page, ui, customer }`.

## Test shape
- Arrange, act, assert, one behaviour per test.
- The title states the expected behaviour as a sentence.
- Tags go in the options object: `{ tag: ['@smoke', '@money'] }`. Never put tags in titles.

## Amounts
- Compute expected amounts with `src/utils/expected` (`expectedQuote`, `capturePostings`, ...), through the testkit. Never take them from the product's response, and never do arithmetic on amounts in the test.
- Assert with `expectAmounts`, `expectQuoteMatches` or `expectPostings`, so a failure shows every number.

## No hard-coded values
- Product words come from `src/utils/constants/`, through the testkit: error codes (`ERROR`), failure and refund reasons, timeline entries and payout events (`FAILURE_REASONS`, `REFUND_REASONS`, `TIMELINE_EVENTS`, `PAYOUT_EVENTS`), headers and paths (`HEADERS`, `API_PATHS`), limits (`REFERENCE_MAX_LENGTH`, `WEBHOOK_TOLERANCE_MS`), test cards (`card()`, `INVALID_CARDS`, `THREE_DS`), IBANs (`IBANS`).
- Test data comes from `src/data/`: the default send (`DEFAULT_SEND`), opening balances, the transfer reference (`TEST_REFERENCE`), a browser journey (`journey()`), card defaults (`CARD_DEFAULTS`).
- Wait bounds come from `src/utils/constants/timing.ts` (`ASYNC_SETTLE_TIMEOUT_MS`, `JUST_PAST_MS`). Never type a number of milliseconds into a test.
- If the value you need is not there yet, add it there once, with a comment saying where it comes from (the contract, or the tests), and import it.

## Setup
- Use the helpers `startTransfer`, `sendFunded` and `ensureRecipient` (from `src/helpers/`, through the testkit).
- Build request bodies with the factories (`recipients.build`, `cards.build`).
- Use a precondition call `x()` when the step is setup.
- Use `xRaw()` only when the response itself is under test.

## Time and third parties
- Drive them yourself: `customer.sandbox.advanceClock`, `.simulate`, `partner.completed`.
- The only polling allowed is `waitForStatus`, for a genuinely asynchronous transition. Its limits are `ASYNC_SETTLE_TIMEOUT_MS` and `POLL_INTERVALS_MS`.

## Forbidden (lint rejects these)
- Literal resource IDs and literal idempotency keys. Use `uniqueId`, `perTestKey` or `partner.newEventId()` instead.
- CSS-id locators.
- `waitForTimeout`.
- `expect` inside `if`.
- Floating promises.
- `.only` and `.skip`.

## Planted defects
- Tag a test with `planted('<defect>')` from the testkit; it adds `@planted:<defect>`.
- Each defect's intended failure message is a regex in `src/data/planted-defects.json`. The test's assertion message must match it.
- Don't reword a message without updating its regex.

## Where tests go

| Folder | Project | Contents |
|---|---|---|
| `unit/` | `unit` | expected-value and product-rule checks, no product |
| `unit/framework/` | `unit` | the framework's own tests, no product |
| `api/` | `api` | API tests, including `contract.spec.ts` |
| `e2e/` | `e2e` | browser journeys |
| `smoke/` | `smoke` | the single-file HTML build; the project exists only when `STANDALONE_PAGE` is set |
| `../scripts/global-setup.ts` | `setup` | not a test folder: checks Tideway is reachable and on fixed rates, and downloads its contract. `api` and `e2e` depend on it |

`npm run test:smoke` is different from the `smoke` project: it runs every test tagged `@smoke`, in any project.
