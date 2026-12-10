# Risk coverage matrix

This document maps each product risk of Tideway to the tests that check it. Tideway is tested as a black box: through its HTTP API, its published contract, its documented sandbox controls, and its web page.

For each risk it gives:

- the case that can go wrong,
- the test level that checks it (framework, unit, api, contract, e2e, smoke),
- the file, the line of the `test(...)` declaration, and the exact test title,
- the guard: a planted defect the test must catch (`@planted:<name>`), or an open product defect the test reproduces (`TW-xxx`).

You can check any row in three ways:

- **Read the test.** Each link opens the file at the `test(...)` line.
- **Run the level.** Point `BASE_URL` at a running Tideway instance on fixed rates, and set `CONTRACT_URL` and `WEBHOOK_SECRET` (there are no defaults; see `.env.example`). Then run `npm run test:unit`, `test:api` or `test:e2e`. The `framework` and `unit` levels both run in the `unit` project and need no product.
- **Plant the defect.** `node scripts/planted-defects.mjs --stable <url> --planted <defect>=<url>` runs the tests tagged `@planted:<defect>` against a stable instance (all must pass) and then against an instance with that defect (at least one must fail, with a message that matches the regex for that defect in [src/data/planted-defects.json](../src/data/planted-defects.json)). Whoever provides the instances starts them. The script never starts anything.

## Suite size

Unit tests were recounted after the agent-tool checks were added. Product counts were measured with `npx playwright test --list --project=<p>` on 9 Dec, after the practical-scenarios pass (HTTP protocol, auth and access, documented errors, races, browser resilience). Since the 8 Dec count the framework tests changed (68 → 77) and 80 product tests were added. The earlier counts are retained as the product baseline. The smoke count used `STANDALONE_PAGE=/nonexistent.html npx playwright test --list --project=smoke`; the setting only switches the project on.

| Project | Level | Tests | Per file |
|---|---|---|---|
| unit | framework + unit | 165 | framework (`tests/unit/framework`) 87: agent-tools 2, money 19, rounding 18, lint-boundaries 12, contract-validator 8, dashboard 8, known-defect 4, redaction 4, settings 4, factory 3, http-session 3, contract-source 2. Unit 78: oracle 34, golden 23, pricing-and-ledger 14, iban 7 |
| setup | (precondition) | 1 | global-setup 1 (`scripts/global-setup.ts`) |
| api | api + contract | 347 | quotes 82, recipients 72, cards 37, transfer-lifecycle 33, documented-errors 24, conversions 19, financial-integrity 18, races 14, partner-webhooks 14, http-protocol 12, contract 8, auth-and-access 8, access-and-input 6 |
| e2e | e2e | 54 | resilience 20, convert 14, send-money 8, pay-by-card 6, transfer-outcomes 5, recording-privacy 1 |
| smoke | smoke | 2 | standalone 2 (`tests/smoke`; the project exists only when `STANDALONE_PAGE` is set) |
| **total** | | **567**, or **569** with `STANDALONE_PAGE` | |

Notes on the counts:

- `--list --project=api` prints 342 and `--list --project=e2e` prints 54. Each includes the one setup test, because both projects depend on `setup`. `npx playwright test --list` with no project prints "Total: 545 tests in 33 files".
- The `contract` level is the file [tests/api/contract.spec.ts](../tests/api/contract.spec.ts). It sits in `tests/api` and runs in the `api` project ([playwright.config.ts](../playwright.config.ts)).
- 19 tests reproduce open product defects and run as expected failures: 15 api and 4 e2e (see [defects.md](defects.md)).
- 29 api tests carry at least one `@planted:` tag, covering 15 planted defects (`refund-no-fee` 3 tests, `float` 6, `dupe` 2, `fee-twice` 8, `race` 1, `precision` 1, `expiry` 1, `drift` 1, `webhook-race` 1, `late-event` 1, `pan-leak` 1, `card-refund-balance` 1, `3ds-skip` 1, `replay` 2, `refund-label` 2). Counted with `--list --project=api --grep @planted:<name> --grep-invert @known-defect`, which is the selection the script uses. Some refund tests carry several tags.

## Priority and level

**Priority** is set by the worst plausible outcome for a customer or for Tideway.

| Priority | Meaning |
|---|---|
| P0 | Money is wrong, lost, created, duplicated, or moved without authority. |
| P1 | A customer is blocked, misinformed about money, or exposed to fraud or a privacy leak, but no money moves incorrectly. |
| P2 | An integration consumer (mobile app, partner, generated client) builds against something the product does not do. |
| P3 | Diagnostics, cosmetics, or documentation only. |

**Level** is the cheapest place where the risk can be checked with full confidence.

| Level | What it is for |
|---|---|
| **framework** | The framework's own tests in [tests/unit/framework](../tests/unit/framework) (run by the `unit` project): money arithmetic, rounding, redaction, the contract checker, known-defect handling, lint rules. No product. |
| **unit** | Tideway's expected-value engine ([src/utils/expected/pricing.ts](../src/utils/expected/pricing.ts)) checked against hand-worked tables and against a second implementation in Python ([scripts/golden.py](../scripts/golden.py)). No product. It proves the judge is right before the judge is used. |
| **api** | Most of the risk. Amounts, state, ledger and access are all readable over HTTP. The per-account clock and the sandbox controls make every transition deterministic without sleeping. |
| **contract** | The published contract against the pinned copy, every documented operation, and the route inventory. |
| **e2e** | Browser journeys in `tests/e2e`. Only what a person sees and what the page itself sends: totals before paying, the 3-D Secure screen, refund messages, retries after a lost answer. Amounts on screen are checked against the oracle and the API. |
| **smoke** | A single-file HTML build (`tests/smoke`), only when someone hands one over (`STANDALONE_PAGE`). |

Checks that apply to every api, contract and e2e test, and are not repeated in each row ([src/fixtures/api.fixture.ts](../src/fixtures/api.fixture.ts)):

- **Contract validation.** Every response is validated against the contract the instance publishes. A violation fails the test at teardown, naming the call and its correlation ID. In a known-defect test, a new violation turns the expected failure back into a real one.
- **Correlation ID.** Every API response must echo the `X-Correlation-ID` it was sent. A request sent without one must get a fresh, unique one ([tests/api/contract.spec.ts:246](../tests/api/contract.spec.ts#L246)).
- **Evidence on failure.** A failing test gets `evidence.md` and `evidence.json` attached: the scenario, the amount checks, the transfer timelines and the last calls, redacted.

## Matrix

Guard column: `@planted:<name>` means the test is tagged to catch that planted defect. `TW-xxx` means the test reproduces that open product defect through `knownDefect(...)`. A dash means neither.

### R1. The customer is charged the wrong amount (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| The expected values are wrong, so a wrong price passes | unit | [tests/unit/oracle.spec.ts:9](../tests/unit/oracle.spec.ts#L9) `the pricing oracle agrees with the hand-worked tables › <amount> -> <currency>: <why>` (32 rows: 12 corridor, 6 rounding-tie, 14 fee-edge) | — |
| The card funding fee is computed wrongly by the oracle | unit | [tests/unit/oracle.spec.ts:20](../tests/unit/oracle.spec.ts#L20) `a card funding fee of 150 bps on <amount> is its own half-up line: <why>` (2 rows) | — |
| The oracle and an independent Python calculation disagree | unit | [tests/unit/golden.spec.ts:10](../tests/unit/golden.spec.ts#L10) `the pricing oracle agrees with the independent Python calculation › <amount> -> <currency> at <rate>: <why>` (21 rows) | — |
| The golden table uses rates the product does not publish | unit | [tests/unit/golden.spec.ts:21](../tests/unit/golden.spec.ts#L21) `the golden table is computed at the rates Tideway publishes` | — |
| The golden table and the hand-worked tables disagree | unit | [tests/unit/golden.spec.ts:28](../tests/unit/golden.spec.ts#L28) `where the golden table and the hand-worked examples price the same amount, they agree` | — |
| A quoted amount differs from the Python calculation | api | [tests/api/quotes.spec.ts:73](../tests/api/quotes.spec.ts#L73) `every quoted amount matches the independent Python calculation, to the minor unit` | — |
| Corridor pricing differs from the published rules, in 0-, 2- and 3-decimal currencies | api | [tests/api/quotes.spec.ts:94](../tests/api/quotes.spec.ts#L94) `quote amounts by corridor, across zero-, two- and three-decimal currencies › <amount> -> <currency>: <why>` (12 rows) | — |
| The conversion rounds half-up or in floating point on exact ties | api | [tests/api/quotes.spec.ts:106](../tests/api/quotes.spec.ts#L106) `rounding ties use half-even on the converted amount › <amount> -> <currency>: <why>` (6 rows) | `@planted:float` |
| The fee is not floored, not capped, or rounded the wrong way | api | [tests/api/quotes.spec.ts:114](../tests/api/quotes.spec.ts#L114) `fee floor, cap and half-up rounding at their edges › <amount> -> <currency>: <why>` (14 rows) | — |
| A rounding defect that shows only on about 1 amount in 100 | api | [tests/api/quotes.spec.ts:121](../tests/api/quotes.spec.ts#L121) `rounding sweep and rounding abuse › every amount from 1 to 400 minor units matches the oracle on four pairs` (1,600 quotes) | — |
| A send over the maximum is accepted | api | [tests/api/quotes.spec.ts:200](../tests/api/quotes.spec.ts#L200) `send limits › <limit> is accepted; one minor unit more is refused` (3 rows: USD, JPY, KWD) | — |
| An amount that converts to nothing is accepted | api | [tests/api/quotes.spec.ts:212](../tests/api/quotes.spec.ts#L212) `send limits › an amount that converts to less than one minor unit is refused: <why>` (2 rows) | — |
| An amount is coerced (`"1e3"`, `"100.00"`, a JSON number, full-width digits) instead of refused | api | [tests/api/quotes.spec.ts:246](../tests/api/quotes.spec.ts#L246) `malformed amounts are refused, never coerced › a sourceAmount that is <why> (<value>) is refused as invalid_amount` (22 rows) | — |
| A pair that is not offered gets priced | api | [tests/api/quotes.spec.ts:264](../tests/api/quotes.spec.ts#L264) `only published pairs can be quoted › <from> -> <to> is refused as <error>` (7 rows) | — |
| An unknown funding method gets priced | api | [tests/api/quotes.spec.ts:270](../tests/api/quotes.spec.ts#L270) `only published pairs can be quoted › an unknown funding method is refused` | — |
| A rate change after quoting reaches the quote | api | [tests/api/quotes.spec.ts:277](../tests/api/quotes.spec.ts#L277) `rate lock, expiry and single use › a quoted rate is locked: a later rate change does not reach the quote, a new quote uses the new rate` | — |
| A quote is refused before its guarantee ends | api | [tests/api/quotes.spec.ts:297](../tests/api/quotes.spec.ts#L297) `rate lock, expiry and single use › a quote is usable 59 s after issue, on the account clock` | — |
| An expired quote is honoured at a stale price | api | [tests/api/quotes.spec.ts:304](../tests/api/quotes.spec.ts#L304) `rate lock, expiry and single use › an expired quote is refused and nothing is charged` | `@planted:expiry` |
| Expiry is off by a fraction of a second | api | [tests/api/quotes.spec.ts:314](../tests/api/quotes.spec.ts#L314) `rate lock, expiry and single use › expiry is exact to the millisecond: a conversion is accepted at 59.0 s and refused from 60.001 s on` | — |
| The card fee is missing from the total | api | [tests/api/quotes.spec.ts:372](../tests/api/quotes.spec.ts#L372) `funding fees and requoting › a card funding fee is its own fee line, half-up, and part of the total` | — |
| A fee change after quoting is charged without a new quote | api | [tests/api/quotes.spec.ts:384](../tests/api/quotes.spec.ts#L384) `funding fees and requoting › when the funding fee changes after quoting, the payment is refused until the customer sees a new quote` | — |
| A cheap quote is paid with a dearer method | api | [tests/api/quotes.spec.ts:405](../tests/api/quotes.spec.ts#L405) `funding fees and requoting › a quote priced for one funding method cannot be paid with a method that costs more` | — |
| A transfer is paid at a different total, or the fee is taken twice, per funding method | api | [tests/api/transfer-lifecycle.spec.ts:77](../tests/api/transfer-lifecycle.spec.ts#L77) `each funding method, start to delivery › <BALANCE / CARD / BANK_TRANSFER>: paid once at the quoted total, delivered, and the books settle to the partner` (3 rows) | `@planted:fee-twice` |
| A card is charged at the wrong total, or the balance is charged instead | api | [tests/api/cards.spec.ts:150](../tests/api/cards.spec.ts#L150) `issuer outcome for every test card › <approved / three_ds_frictionless>: charged once, at the quoted total, with no challenge` (2 rows) | — |
| A declined card still charges, creates a transfer, or uses up the quote | api | [tests/api/cards.spec.ts:174](../tests/api/cards.spec.ts#L174) `issuer outcome for every test card › <outcome>: declined (retryable <flag>), nothing charged, no transfer, and the same quote works with another card` (6 rows) | — |
| A declined card in the browser charges, or blocks the second card | e2e | [tests/e2e/pay-by-card.spec.ts:145](../tests/e2e/pay-by-card.spec.ts#L145) `paying by card in the browser › a declined card: a clear message, no charge, and a second card completes the same transfer with a new idempotency key` | — |
| The page sends at a stale price because the browser countdown still runs | e2e | [tests/e2e/send-money.spec.ts:98](../tests/e2e/send-money.spec.ts#L98) `sending money in the browser › the quote expires on the review screen: nothing is sent at the old price, and a new quote recovers the payment` | — |
| The page accepts more decimals than the currency has, or sends more than the balance | e2e | [tests/e2e/send-money.spec.ts:181](../tests/e2e/send-money.spec.ts#L181) `sending money in the browser › amount rules: too many decimals and not enough balance are stopped with a clear message` | — |
| The convert page sends an amount with too many decimals | e2e | [tests/e2e/convert.spec.ts:178](../tests/e2e/convert.spec.ts#L178) `converting between balances in the browser › too many decimals are stopped on the page, with no API call` | — |

### R2. Money is created or lost (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| Balances move by more or less than quoted when converting, or the fee is taken twice | api | [tests/api/conversions.spec.ts:36](../tests/api/conversions.spec.ts#L36) `converting between own balances › <amount> <from> -> <to> (<why>): balances move by exactly the quoted amounts, with five postings` (5 rows) | `@planted:fee-twice` |
| A balance one minor unit short is accepted (overdraft) | api | [tests/api/conversions.spec.ts:70](../tests/api/conversions.spec.ts#L70) `converting between own balances › a balance one minor unit short of amount plus fee is refused, with nothing booked` | — |
| An exact balance is refused, or leaves a residue | api | [tests/api/conversions.spec.ts:85](../tests/api/conversions.spec.ts#L85) `converting between own balances › a balance exactly equal to amount plus fee converts and leaves zero` | — |
| A balance passes through a JavaScript number and loses units above 2^53 | api | [tests/api/conversions.spec.ts:125](../tests/api/conversions.spec.ts#L125) `converting between own balances › balances above 2^53 minor units stay exact to the last unit` | `@planted:precision` |
| A rounding or counter error builds up over many operations | api | [tests/api/conversions.spec.ts:136](../tests/api/conversions.spec.ts#L136) `converting between own balances › 25 conversions in a row: balances always equal opening plus the ledger` | `@planted:drift` |
| A reversal keeps the fee, or does not take back exactly what was given | api | [tests/api/conversions.spec.ts:228](../tests/api/conversions.spec.ts#L228) `reversing a conversion › a reversal returns exactly what was taken, fee included, and takes back exactly what was given` | — |
| A conversion is reversed twice | api | [tests/api/conversions.spec.ts:267](../tests/api/conversions.spec.ts#L267) `reversing a conversion › a conversion can be reversed once; a retry with the same key replays, a new key is refused` | — |
| A reversal is allowed after the money was spent | api | [tests/api/conversions.spec.ts:278](../tests/api/conversions.spec.ts#L278) `reversing a conversion › a reversal is refused once the converted money has been spent` | — |
| Splitting an amount into small conversions harvests rounding (salami slicing) | api | [tests/api/quotes.spec.ts:158](../tests/api/quotes.spec.ts#L158) `rounding sweep and rounding abuse › splitting an amount into 200 small conversions never beats one conversion` | — |
| A round trip returns more than was put in | api | [tests/api/quotes.spec.ts:178](../tests/api/quotes.spec.ts#L178) `rounding sweep and rounding abuse › a round trip never returns more than was put in` | — |
| The published pricing lets rounding deliver more than was paid | unit | [tests/unit/pricing-and-ledger.spec.ts:12](../tests/unit/pricing-and-ledger.spec.ts#L12) `money cannot be created by rounding under the published pricing › <from> to <to> at <rate>: no amount up to 2,000 minor units delivers more than the exact value of what the customer paid` (10 rows, one per published pair) | — |
| The ledger verifier misses a wrong posting | unit | [tests/unit/pricing-and-ledger.spec.ts:57](../tests/unit/pricing-and-ledger.spec.ts#L57) `the ledger verifier › accepts the five postings of a correct conversion`; [:62](../tests/unit/pricing-and-ledger.spec.ts#L62) `› catches a ledger that is one cent out`; [:67](../tests/unit/pricing-and-ledger.spec.ts#L67) `› catches a customer credited one centavo too much`; [:72](../tests/unit/pricing-and-ledger.spec.ts#L72) `› catches a fee booked twice, even though the ledger still balances` | — |
| Each transfer reconciles but the totals do not, or the product's report disagrees with a recount | api | [tests/api/financial-integrity.spec.ts:306](../tests/api/financial-integrity.spec.ts#L306) `reconciliation across a mixed day of business › every transfer reconciles per currency, the customer balance equals the ledger, and the product report agrees` | — |
| A command on a delivered transfer moves money | api | [tests/api/financial-integrity.spec.ts:392](../tests/api/financial-integrity.spec.ts#L392) `refused actions on a finished transfer leave the money where it is` | — |
| An event valid in one state is applied in another | api | [tests/api/transfer-lifecycle.spec.ts:354](../tests/api/transfer-lifecycle.spec.ts#L354) `state machine: every simulated event in every state › from <state>: allowed events follow the published transitions, all others are refused with nothing changed` (9 rows; 9 states × 7 events) | — |
| Commands and partner events fired together move a finished transfer | api | [tests/api/transfer-lifecycle.spec.ts:381](../tests/api/transfer-lifecycle.spec.ts#L381) `state machine: every simulated event in every state › no command or partner event, fired together, can move a finished transfer` | — |
| A bank transfer that is returned still books money | api | [tests/api/transfer-lifecycle.spec.ts:117](../tests/api/transfer-lifecycle.spec.ts#L117) `bank transfer funding › returned by the bank: cancelled, nothing booked` | — |
| Bank money arriving after expiry is applied | api | [tests/api/transfer-lifecycle.spec.ts:128](../tests/api/transfer-lifecycle.spec.ts#L128) `bank transfer funding › never arrives: expires after 24 hours on the account clock; money arriving later is refused` | — |

The exact set of ledger postings, from [src/utils/expected/postings.ts](../src/utils/expected/postings.ts), is also asserted in the conversion, reversal, lifecycle, card, review and refund tests listed in other sections.

A balanced ledger alone proves little. A refund that keeps the fee still balances, because the fee stays in revenue. So the refund tests assert the amount the customer gets back first, and the postings second.

### R3. A payment, conversion or event is applied twice (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| A network retry creates a second transfer | api | [tests/api/financial-integrity.spec.ts:115](../tests/api/financial-integrity.spec.ts#L115) `idempotent money movement › an identical retry returns the same transfer and charges once` | `@planted:dupe` |
| 10 concurrent copies of one request create several transfers | api | [tests/api/financial-integrity.spec.ts:126](../tests/api/financial-integrity.spec.ts#L126) `idempotent money movement › ten copies of one request arriving together create one transfer` | `@planted:dupe` |
| One key is reused for a different amount or reference and replays the wrong result | api | [tests/api/financial-integrity.spec.ts:137](../tests/api/financial-integrity.spec.ts#L137) `idempotent money movement › a different request under the same key is refused and changes nothing` | — |
| Two different requests race under one key and both act | api | [tests/api/financial-integrity.spec.ts:154](../tests/api/financial-integrity.spec.ts#L154) `idempotent money movement › two different requests racing under one key: exactly one is accepted, the other is refused` | — |
| A money movement without a key is accepted | api | [tests/api/financial-integrity.spec.ts:177](../tests/api/financial-integrity.spec.ts#L177) `idempotent money movement › a key is required on every money movement` | — |
| Keys collide across accounts | api | [tests/api/financial-integrity.spec.ts:183](../tests/api/financial-integrity.spec.ts#L183) `idempotent money movement › keys are scoped to the account: two customers may use the same key` | — |
| A retry with the same fields in another JSON order gets a false conflict | api | [tests/api/financial-integrity.spec.ts:192](../tests/api/financial-integrity.spec.ts#L192) `idempotent money movement › TW-104: a retry with the same fields in a different JSON order is recognised as the same request` | `TW-104` |
| The balance check and the debit are not atomic | api | [tests/api/financial-integrity.spec.ts:218](../tests/api/financial-integrity.spec.ts#L218) `concurrency against limited funds › eight transfers fired together against funds for three: exactly three succeed and the balance never goes below zero` | `@planted:race` |
| A redelivered partner event is applied twice | api | [tests/api/financial-integrity.spec.ts:249](../tests/api/financial-integrity.spec.ts#L249) `payout events: repeated, late and concurrent › the same event delivered twice is applied once` | — |
| A conversion retry converts twice | api | [tests/api/conversions.spec.ts:156](../tests/api/conversions.spec.ts#L156) `idempotent and concurrent conversions › a retry with the same key and body converts once and replays the first answer` | — |
| 10 concurrent copies of one conversion convert several times | api | [tests/api/conversions.spec.ts:167](../tests/api/conversions.spec.ts#L167) `idempotent and concurrent conversions › ten copies of one conversion sent at once convert exactly once` | — |
| Conversion keys: missing, reused, or shared across accounts | api | [tests/api/conversions.spec.ts:180](../tests/api/conversions.spec.ts#L180) `idempotent and concurrent conversions › a key is required, cannot be reused for a different conversion, and is scoped to the account` | — |
| Concurrent conversions overdraw the balance | api | [tests/api/conversions.spec.ts:205](../tests/api/conversions.spec.ts#L205) `idempotent and concurrent conversions › twenty conversions fired at once against funds for one: exactly one succeeds and the balance never goes below zero` | — |
| One quote is spent twice | api | [tests/api/quotes.spec.ts:346](../tests/api/quotes.spec.ts#L346) `rate lock, expiry and single use › a quote is used once: a second conversion or a transfer on it is refused with nothing charged` | — |
| Bank money for one transfer is applied twice | api | [tests/api/transfer-lifecycle.spec.ts:140](../tests/api/transfer-lifecycle.spec.ts#L140) `bank transfer funding › funds are applied once: a second arrival for the same transfer is refused` | — |
| 10 concurrent copies of one card payment charge several times | api | [tests/api/cards.spec.ts:222](../tests/api/cards.spec.ts#L222) `issuer outcome for every test card › ten copies of one card payment arriving together charge the card once` | — |
| A declined card retry, or a key reused for another card | api | [tests/api/cards.spec.ts:193](../tests/api/cards.spec.ts#L193) `issuer outcome for every test card › a retryable decline is retried with a new idempotency key; the same key replays the decline` | — |
| The page loses the server's answer and the retry pays again | e2e | [tests/e2e/send-money.spec.ts:128](../tests/e2e/send-money.spec.ts#L128) `sending money in the browser › the server accepted the transfer but the answer was lost: the retry sends the same idempotency key and pays once` | — |
| A double click on Confirm pays twice | e2e | [tests/e2e/send-money.spec.ts:165](../tests/e2e/send-money.spec.ts#L165) `sending money in the browser › a double click on Confirm creates one transfer` | — |
| A conversion in flight is sent again | e2e | [tests/e2e/convert.spec.ts:137](../tests/e2e/convert.spec.ts#L137) `converting between balances in the browser › while a conversion is in flight, Convert stays disabled so it cannot be sent twice` | — |
| A double click on Convert converts twice | e2e | [tests/e2e/convert.spec.ts:162](../tests/e2e/convert.spec.ts#L162) `converting between balances in the browser › a double click on Convert sends one conversion` | — |
| The convert page loses the answer and the retry converts again | e2e | [tests/e2e/convert.spec.ts:205](../tests/e2e/convert.spec.ts#L205) `converting between balances in the browser › a lost answer on Convert does not show success, and the retry converts once under the same idempotency key` | — |

### R4. A refund is wrong: it keeps the fee, goes to the wrong place, happens twice, or happens when it should not (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| A failed payout refund keeps the fee, goes to the balance instead of the card or bank, names the wrong destination on the timeline, or refunds the fee twice | api | [tests/api/financial-integrity.spec.ts:55](../tests/api/financial-integrity.spec.ts#L55) `refund after a failed payout › BALANCE: the customer gets back everything they paid, fee included exactly once, to where it came from` | `@planted:refund-no-fee` |
| (same, card-funded) | api | same line, `› CARD: the customer gets back everything they paid, fee included exactly once, to where it came from` | `@planted:refund-no-fee`, `@planted:card-refund-balance`, `@planted:refund-label` |
| (same, bank-funded) | api | same line, `› BANK_TRANSFER: the customer gets back everything they paid, fee included exactly once, to where it came from` | `@planted:refund-no-fee`, `@planted:refund-label` |
| The 1.50 % card funding fee is kept on refund | api | [tests/api/financial-integrity.spec.ts:103](../tests/api/financial-integrity.spec.ts#L103) `refund after a failed payout › a card funding fee is refunded too` | — |
| A failure reported after delivery refunds money the recipient already has | api | [tests/api/financial-integrity.spec.ts:261](../tests/api/financial-integrity.spec.ts#L261) `payout events: repeated, late and concurrent › a failure reported after delivery is ignored: no refund of money the recipient already has` | `@planted:late-event` |
| A completion after a refund settles again | api | [tests/api/financial-integrity.spec.ts:277](../tests/api/financial-integrity.spec.ts#L277) `payout events: repeated, late and concurrent › a completion reported after a failed payout was refunded is ignored` | — |
| 10 concurrent copies of one failure each refund | api | [tests/api/financial-integrity.spec.ts:286](../tests/api/financial-integrity.spec.ts#L286) `payout events: repeated, late and concurrent › ten copies of a failure event arriving together refund exactly once` | `@planted:webhook-race` |
| A compliance rejection keeps the fee or refunds to the wrong place | api | [tests/api/transfer-lifecycle.spec.ts:165](../tests/api/transfer-lifecycle.spec.ts#L165) `compliance review › rejected (<BALANCE / CARD>): refunded in full, fee included, to where the money came from` (2 rows) | — |
| Cancelling before payment charges anyway | api | [tests/api/transfer-lifecycle.spec.ts:185](../tests/api/transfer-lifecycle.spec.ts#L185) `sender cancellation › before payment (bank transfer not yet sent, card challenge open): cancelled, nothing charged` | — |
| Cancelling after payment keeps the fee, or a repeat cancel refunds twice | api | [tests/api/transfer-lifecycle.spec.ts:197](../tests/api/transfer-lifecycle.spec.ts#L197) `sender cancellation › after payment, while <PROCESSING / UNDER_REVIEW>: refunded in full, fee included; asking twice changes nothing` (2 rows) | — |
| Cancelling after hand-off to the partner is allowed | api | [tests/api/transfer-lifecycle.spec.ts:222](../tests/api/transfer-lifecycle.spec.ts#L222) `sender cancellation › after hand-off to the partner: refused, nothing changes` | — |
| The page does not show the failure, or the refund shown differs from the refund made (balance-funded) | e2e | [tests/e2e/transfer-outcomes.spec.ts:27](../tests/e2e/transfer-outcomes.spec.ts#L27) `transfer outcomes in the browser › a failed payout: the page says so plainly, shows the full refund to the balance, and the balance is restored` | — |
| The page shows a card refund as going to the balance | e2e | [tests/e2e/pay-by-card.spec.ts:181](../tests/e2e/pay-by-card.spec.ts#L181) `paying by card in the browser › a failed payout on a card payment is refunded to the card, and summary, timeline and receipt all say so` | — |
| A held transfer cancelled in the browser shows a different refund than was made | e2e | [tests/e2e/transfer-outcomes.spec.ts:129](../tests/e2e/transfer-outcomes.spec.ts#L129) `transfer outcomes in the browser › a transfer held for checks explains itself, can be cancelled, and the refund is shown consistently` | — |

### R5. A payment or access happens without authority (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| A money endpoint works without a token, or with a forged one | api | [tests/api/access-and-input.spec.ts:20](../tests/api/access-and-input.spec.ts#L20) `every money endpoint refuses a missing or unknown token` | — |
| Balances are readable by anyone who knows the account ID | api | [tests/api/access-and-input.spec.ts:28](../tests/api/access-and-input.spec.ts#L28) `an account's balances cannot be read without a valid token, even by someone who knows the account ID` | — |
| One customer reads, cancels, traces or simulates another customer's transfer, quote, ledger or balances | api | [tests/api/access-and-input.spec.ts:46](../tests/api/access-and-input.spec.ts#L46) `one customer cannot see, pay with, cancel or trace another customer's things` | — |
| Another account uses a quote | api | [tests/api/quotes.spec.ts:362](../tests/api/quotes.spec.ts#L362) `rate lock, expiry and single use › a quote belongs to the account that asked for it` | — |
| Another account pays to, deletes or lists a recipient | api | [tests/api/recipients.spec.ts:204](../tests/api/recipients.spec.ts#L204) `recipient rules that apply to every corridor › a recipient belongs to one account` | — |
| Another account pays with, sees or removes a saved card | api | [tests/api/cards.spec.ts:98](../tests/api/cards.spec.ts#L98) `saving a card › a saved card belongs to one account: another account can neither pay with it, nor see it, nor remove it` | — |
| Another account reverses a conversion | api | [tests/api/conversions.spec.ts:289](../tests/api/conversions.spec.ts#L289) `reversing a conversion › one customer cannot reverse another customer's conversion` | — |
| The client sets its own rate or converts on another account | api | [tests/api/conversions.spec.ts:92](../tests/api/conversions.spec.ts#L92) `converting between own balances › the client cannot set its own rate, fee or account on a conversion` | — |
| The client sets the credited amount, fee or debit, or converts an amount other than the one quoted | api | [tests/api/conversions.spec.ts:102](../tests/api/conversions.spec.ts#L102) `converting between own balances › the client cannot set the credited amount, fee or debit, nor convert an amount other than the one quoted` | — |
| The client sets the amount, fee, status or account of a transfer | api | [tests/api/transfer-lifecycle.spec.ts:278](../tests/api/transfer-lifecycle.spec.ts#L278) `what the client may not decide › the client cannot set the amount, fee, status or account of a transfer, and nothing moves` | — |
| The card is charged before 3-D Secure, or charged twice by a second code | api | [tests/api/cards.spec.ts:249](../tests/api/cards.spec.ts#L249) `3-D Secure challenge › nothing is charged while the challenge is open; the right code charges once and sends` | — |
| Wrong codes are not limited | api | [tests/api/cards.spec.ts:270](../tests/api/cards.spec.ts#L270) `3-D Secure challenge › three wrong codes cancel the payment and the card is never charged` | — |
| A missing or malformed code authenticates | api | [tests/api/cards.spec.ts:295](../tests/api/cards.spec.ts#L295) `3-D Secure challenge › a malformed or missing code is rejected without using up an attempt` | `@planted:3ds-skip` |
| An unanswered challenge never expires | api | [tests/api/cards.spec.ts:306](../tests/api/cards.spec.ts#L306) `3-D Secure challenge › an unanswered challenge expires after 10 minutes on the account clock; the code then no longer works` | — |
| Another account answers the challenge | api | [tests/api/cards.spec.ts:317](../tests/api/cards.spec.ts#L317) `3-D Secure challenge › only the account that started the payment can answer its challenge` | — |
| A card removed during 3-D Secure is still charged | api | [tests/api/cards.spec.ts:334](../tests/api/cards.spec.ts#L334) `TW-003: a card removed while its payment awaits verification is not charged` | `TW-003` |
| A removed card can still pay; the same card is stored twice | api | [tests/api/cards.spec.ts:85](../tests/api/cards.spec.ts#L85) `saving a card › the same card twice is a duplicate; after removal it can be saved again; removed cards cannot pay` | — |
| A card that fails Luhn, is outside the test set, is expired, or has a bad security code, name or field is stored | api | [tests/api/cards.spec.ts:78](../tests/api/cards.spec.ts#L78) `saving a card › a card is refused when it <why>` (15 rows) | — |
| A card that expired by payment time is charged | api | [tests/api/cards.spec.ts:210](../tests/api/cards.spec.ts#L210) `issuer outcome for every test card › a card that has expired by payment time is declined as expired_card` | — |
| An unsigned, wrongly signed, tampered, replayed or future-dated partner event is applied | api | [tests/api/partner-webhooks.spec.ts:58](../tests/api/partner-webhooks.spec.ts#L58) `only a correctly signed, recent partner event is accepted › refused: <why>` (11 rows) | `@planted:replay` on 2 rows (`signed 6 minutes ago (captured and replayed)`, `dated 6 minutes in the future`) |
| An event inside the 5-minute window is refused | api | [tests/api/partner-webhooks.spec.ts:67](../tests/api/partner-webhooks.spec.ts#L67) `only a correctly signed, recent partner event is accepted › accepted: signed 4 minutes ago, inside the 5-minute window` | — |
| The replay window is judged on the account's simulated clock | api | [tests/api/partner-webhooks.spec.ts:73](../tests/api/partner-webhooks.spec.ts#L73) `only a correctly signed, recent partner event is accepted › the replay window is judged on the partner clock, not the account's simulated clock` | — |
| An event for an unknown payout, of an unknown type, or not JSON is accepted | api | [tests/api/partner-webhooks.spec.ts:92](../tests/api/partner-webhooks.spec.ts#L92) `only a correctly signed, recent partner event is accepted › a well-signed event for an unknown payout, of an unknown type, or not JSON is refused` | — |
| Cash pickup references can be guessed from one another | api | [tests/api/access-and-input.spec.ts:92](../tests/api/access-and-input.spec.ts#L92) `TW-004: cash pickup references cannot be predicted from one another` | `TW-004` |
| The page charges before verification, or does not limit wrong codes | e2e | [tests/e2e/pay-by-card.spec.ts:83](../tests/e2e/pay-by-card.spec.ts#L83) `paying by card in the browser › a 3-D Secure challenge: a missing or wrong code is refused, the right one charges the card once, and the balance is untouched` | — |
| After three wrong codes the page charges or sends | e2e | [tests/e2e/pay-by-card.spec.ts:124](../tests/e2e/pay-by-card.spec.ts#L124) `paying by card in the browser › three wrong codes: the page says the card was not charged and nothing was sent` | — |
| The card form accepts bad details or real card numbers | e2e | [tests/e2e/pay-by-card.spec.ts:209](../tests/e2e/pay-by-card.spec.ts#L209) `paying by card in the browser › the card form explains bad details and refuses real card numbers, and saves nothing` | — |
| A money call from the page goes without the account's token | e2e | [tests/e2e/convert.spec.ts:128](../tests/e2e/convert.spec.ts#L128) `converting between balances in the browser › every money call carries the account's token` | — |

### R6. Data leaks (P0 for card data, P1 otherwise)

| Case | Level | Test | Guard |
|---|---|---|---|
| The full card number, security code or holder name is echoed or listed | api | [tests/api/cards.spec.ts:38](../tests/api/cards.spec.ts#L38) `saving a card › a card is stored as a token: brand, last four and expiry only` | `@planted:pan-leak` |
| Card data appears in any response, error responses included | api | [tests/api/cards.spec.ts:116](../tests/api/cards.spec.ts#L116) `saving a card › the full card number and security code never appear in any response, error responses included` | — |
| 403 and 404 reveal which accounts exist | api | [tests/api/access-and-input.spec.ts:79](../tests/api/access-and-input.spec.ts#L79) `TW-005: another account's balance and a missing account answer the same way` | `TW-005` |
| A full account identifier comes back in the recipient list | api | [tests/api/recipients.spec.ts:38](../tests/api/recipients.spec.ts#L38) (listed under R7; asserts `full identifiers never come back`) | — |
| The page sends or shows the card number instead of the token | e2e | [tests/e2e/pay-by-card.spec.ts:47](../tests/e2e/pay-by-card.spec.ts#L47) `paying by card in the browser › the card is saved as a token, the payment carries the token and never the card number, and the page masks the card everywhere` | — |
| Test fixtures (verification code, test card numbers) appear on customer screens | e2e | [tests/e2e/send-money.spec.ts:254](../tests/e2e/send-money.spec.ts#L254) (listed under R11) | — |
| Evidence and reports keep tokens or card numbers | framework | [tests/unit/framework/redaction.spec.ts:15](../tests/unit/framework/redaction.spec.ts#L15) `Luhn decides what is a card number`; [:21](../tests/unit/framework/redaction.spec.ts#L21) `text: tokens and Luhn-valid card numbers are removed; amounts, IDs and non-card digit runs stay`; [:27](../tests/unit/framework/redaction.spec.ts#L27) `values: secret keys are replaced, identifiers keep their last four, nesting and arrays are followed`; [:42](../tests/unit/framework/redaction.spec.ts#L42) `the scan finds what redaction would remove, and prints only masked samples` | — |
| A test video shows a card number, security code, holder name or a raw request with a token (pixels cannot be redacted) | e2e | [tests/e2e/recording-privacy.spec.ts:8](../tests/e2e/recording-privacy.spec.ts#L8) `card fields and the developer tools are blurred on screen, so a test video never shows card data` | — |
| The call log records secrets | framework | [tests/unit/framework/http-session.spec.ts:61](../tests/unit/framework/http-session.spec.ts#L61) `every call gets a unique correlation ID, is logged redacted, and is seen by observers` | — |

### R7. Money goes to the wrong or an undeliverable destination (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| Typed details are not normalised, a destination is stored twice, a full identifier leaks, or the rail cannot be paid | api | [tests/api/recipients.spec.ts:38](../tests/api/recipients.spec.ts#L38) `every corridor and payout rail › <rail>: valid details are accepted, normalised, masked, and payable` (13 rows: PH ×3, IN ×3, GB, FR, DE, IE, IT, NL, ES) | — |
| An invalid account, IBAN, BIC, IFSC, UPI handle or mobile number is accepted | api | [tests/api/recipients.spec.ts:73](../tests/api/recipients.spec.ts#L73) `every corridor and payout rail › <rail>: <field> refused when <why>` (16 rows, one per distinct field rule) | — |
| A mistyped IBAN (wrong ISO 13616 check digits) is accepted | api | [tests/api/recipients.spec.ts:83](../tests/api/recipients.spec.ts#L83) `every corridor and payout rail › <IBAN rail>: TW-114: an IBAN with wrong check digits is refused` (6 corridors); test data guarded by [tests/unit/iban.spec.ts:7](../tests/unit/iban.spec.ts#L7) | TW-114 |
| A required field is not required | api | [tests/api/recipients.spec.ts:100](../tests/api/recipients.spec.ts#L100) `every corridor and payout rail › <rail>: every required field is required` (13 rows) | — |
| An unsupported corridor is accepted | api | [tests/api/recipients.spec.ts:111](../tests/api/recipients.spec.ts#L111) `recipient rules that apply to every corridor › <country> in <currency> is not a corridor` (4 rows) | — |
| An unsupported rail is accepted | api | [tests/api/recipients.spec.ts:119](../tests/api/recipients.spec.ts#L119) `recipient rules that apply to every corridor › <country> has no <method> rail` (3 rows) | — |
| A value that is not a country, currency or method is accepted | api | [tests/api/recipients.spec.ts:137](../tests/api/recipients.spec.ts#L137) `recipient rules that apply to every corridor › a recipient is refused for <why>` (3 rows) | — |
| An invalid name is accepted | api | [tests/api/recipients.spec.ts:152](../tests/api/recipients.spec.ts#L152) `recipient rules that apply to every corridor › a recipient name is refused: <why>` (5 rows) | — |
| Valid names with accents, apostrophes or hyphens are rejected | api | [tests/api/recipients.spec.ts:162](../tests/api/recipients.spec.ts#L162) `recipient rules that apply to every corridor › names keep accents, apostrophes and hyphens` | — |
| A field from another rail is silently stored | api | [tests/api/recipients.spec.ts:167](../tests/api/recipients.spec.ts#L167) `recipient rules that apply to every corridor › a field from another rail is refused rather than silently stored` | — |
| The same UPI handle in another letter case is stored twice | api | [tests/api/recipients.spec.ts:172](../tests/api/recipients.spec.ts#L172) `recipient rules that apply to every corridor › a UPI handle is the same destination whatever its letter case` | — |
| Duplicates are scoped too widely | api | [tests/api/recipients.spec.ts:179](../tests/api/recipients.spec.ts#L179) `recipient rules that apply to every corridor › the same account number on another rail or for another account is not a duplicate` | — |
| A deleted recipient can still be paid, or past transfers lose their snapshot | api | [tests/api/recipients.spec.ts:188](../tests/api/recipients.spec.ts#L188) `recipient rules that apply to every corridor › deleting a recipient: gone from the list, cannot be paid, can be added again, and past transfers keep their snapshot` | — |
| A recipient receives a quote in another currency | api | [tests/api/recipients.spec.ts:213](../tests/api/recipients.spec.ts#L213) `recipient rules that apply to every corridor › a recipient in one currency cannot receive a quote in another` | — |
| The page offers a recipient from another country, or accepts bad or duplicate details | e2e | [tests/e2e/send-money.spec.ts:196](../tests/e2e/send-money.spec.ts#L196) `sending money in the browser › only recipients for the chosen country are offered, and bad or duplicate details are explained` | — |
| The page shows the wrong rail fields, shows the full UPI ID, or lets the customer continue without confirming | e2e | [tests/e2e/send-money.spec.ts:225](../tests/e2e/send-money.spec.ts#L225) `sending money in the browser › India by UPI: rail-specific fields, a masked confirmation, and no continuing without the tick` | — |

### R8. A compliance hold is skipped (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| The review threshold is off by one | api | [tests/api/transfer-lifecycle.spec.ts:150](../tests/api/transfer-lifecycle.spec.ts#L150) `compliance review › the review threshold is exact: 2,999.99 USD goes straight out, 3,000.00 USD is held` | — |
| A cleared review takes the payment twice | api | [tests/api/transfer-lifecycle.spec.ts:156](../tests/api/transfer-lifecycle.spec.ts#L156) `compliance review › cleared: sent to the partner; the payment was taken once, before review` | — |

Rejection and cancellation during review are in R4.

### R9. A transfer is stuck, or the customer is blocked (P1)

| Case | Level | Test | Guard |
|---|---|---|---|
| The partner's automatic answer never lands | api | [tests/api/transfer-lifecycle.spec.ts:99](../tests/api/transfer-lifecycle.spec.ts#L99) `each funding method, start to delivery › a real asynchronous payout: the simulated partner answers on its own and the transfer is delivered` | — |
| No pickup reference is issued for cash pickup | api | [tests/api/transfer-lifecycle.spec.ts:107](../tests/api/transfer-lifecycle.spec.ts#L107) `each funding method, start to delivery › cash pickup gives the sender a pickup reference to share` | — |
| A late transfer is not flagged, a trace opens two cases, or a trace triggers a second payout | api | [tests/api/transfer-lifecycle.spec.ts:238](../tests/api/transfer-lifecycle.spec.ts#L238) `a transfer later than promised › <PH/WALLET / GB/BANK / DE/BANK>: becomes overdue after its availability window, can be traced once, and moves no money` (3 rows) | — |
| After a failed challenge the customer cannot pay | api | [tests/api/cards.spec.ts:324](../tests/api/cards.spec.ts#L324) `3-D Secure challenge › after a failed challenge the customer can start again with a new quote and another card` | — |
| The page shows a false "Delivered" or "Failed" while the partner is silent, or does not offer a trace | e2e | [tests/e2e/transfer-outcomes.spec.ts:59](../tests/e2e/transfer-outcomes.spec.ts#L59) `transfer outcomes in the browser › a silent partner: the page keeps saying "on its way", says plainly when it is late, offers one trace, then updates itself on delivery` | — |

### R10. The screen shows something different from the books (P0)

| Case | Level | Test | Guard |
|---|---|---|---|
| The total shown before paying differs from the amount charged; receipt, activity or balance disagree; the page sends its own rate or fee | e2e | [tests/e2e/send-money.spec.ts:37](../tests/e2e/send-money.spec.ts#L37) `sending money in the browser › a delivered transfer: the exact total is shown before paying, the page sends only IDs and the quoted amount, and receipt, activity and balance agree` | — |
| The convert page sends a float, or re-rounds the quote it shows | e2e | [tests/e2e/convert.spec.ts:36](../tests/e2e/convert.spec.ts#L36) `converting between balances in the browser › <amount> <from> to <to>: the page sends minor units, and shows exactly the quote the API returned, which equals the oracle` (6 rows) | — |
| A conversion sends a rate or fee, or the balances and ledger shown disagree | e2e | [tests/e2e/convert.spec.ts:62](../tests/e2e/convert.spec.ts#L62) `converting between balances in the browser › a conversion sends only IDs and the quoted amount, updates the balances, and the page logs every call and five ledger entries` | — |
| A reversal shown in the browser does not restore the balances, or can be repeated | e2e | [tests/e2e/convert.spec.ts:105](../tests/e2e/convert.spec.ts#L105) `converting between balances in the browser › reversing a conversion restores both balances exactly, once` | — |
| A failing quote API leaves a stale quote that can be converted | e2e | [tests/e2e/convert.spec.ts:193](../tests/e2e/convert.spec.ts#L193) `converting between balances in the browser › a failing quote API shows an error and keeps Convert disabled` | — |
| A bank-transfer payment is shown as paid before the money arrives | e2e | [tests/e2e/transfer-outcomes.spec.ts:88](../tests/e2e/transfer-outcomes.spec.ts#L88) `transfer outcomes in the browser › paying by bank transfer: instructions first and nothing taken, then the money arrives and the transfer is delivered` | — |
| The transfer record names the wrong funding method in its fee breakdown | api | [tests/api/quotes.spec.ts:414](../tests/api/quotes.spec.ts#L414) `TW-102: a transfer's fee breakdown names the funding method actually used` | `TW-102` |

The refund screens are in R4, the card screens in R5 and R6.

### R11. The customer is misinformed about the service, or cannot use the page (P1)

| Case | Level | Test | Guard |
|---|---|---|---|
| The demo profile is not labelled as synthetic and not a licensed bank | api | [tests/api/transfer-lifecycle.spec.ts:63](../tests/api/transfer-lifecycle.spec.ts#L63) `the published configuration labels the demo profile as synthetic and not a licensed bank` | — |
| The receipt lacks availability, fees, cancellation, refund or support information, or does not mark demo wording | e2e | [tests/e2e/transfer-outcomes.spec.ts:158](../tests/e2e/transfer-outcomes.spec.ts#L158) `transfer outcomes in the browser › the receipt carries availability, fees, cancellation, refund and support information, marked as demo wording` | — |
| A form control has no accessible name, the current step is not announced, or test fixtures show on customer screens | e2e | [tests/e2e/send-money.spec.ts:254](../tests/e2e/send-money.spec.ts#L254) `sending money in the browser › every form control has an accessible name, the current step is announced, and test fixtures stay out of the customer screens` | — |

### R12. Malformed input crashes a money endpoint or books something (P1)

| Case | Level | Test | Guard |
|---|---|---|---|
| A body that is not JSON crashes a money endpoint or books something | api | [tests/api/access-and-input.spec.ts:68](../tests/api/access-and-input.spec.ts#L68) `a body that is not JSON is a 400, never a crash, and nothing is booked` | — |
| A transfer reference that is too long, not text, or carries markup or SQL is stored | api | [tests/api/transfer-lifecycle.spec.ts:263](../tests/api/transfer-lifecycle.spec.ts#L263) `what the client may not decide › a reference that is too long, not text, or carries markup or SQL is refused, and nothing moves` | — |
| A payout method named like a JavaScript built-in crashes the server | api | [tests/api/recipients.spec.ts:221](../tests/api/recipients.spec.ts#L221) `TW-101: a payout method named like a JavaScript built-in is refused, not a server crash` | `TW-101` |

Malformed amounts, card fields and recipient fields are in R1, R5 and R7.

### R13. Contract drift: a consumer builds against something the product does not do (P2)

| Case | Level | Test | Guard |
|---|---|---|---|
| The published contract changes without the suite noticing | contract | [tests/api/contract.spec.ts:34](../tests/api/contract.spec.ts#L34) `the pinned contract in the repository is exactly the one at CONTRACT_URL` | — |
| The validator misses a leaked field or a float amount | contract | [tests/api/contract.spec.ts:45](../tests/api/contract.spec.ts#L45) `the validator itself › catches a leaked field, a float amount and a wrong type; ignores what the contract does not describe` | — |
| A documented operation is missing, or answers an undocumented status | contract | [tests/api/contract.spec.ts:145](../tests/api/contract.spec.ts#L145) `every documented operation answers its documented status with a body that matches the contract` (29 operations) | — |
| The published OpenAPI is not valid 3.0 | contract | [tests/api/contract.spec.ts:164](../tests/api/contract.spec.ts#L164) `TW-105: the published contract is a valid OpenAPI 3.0 document` | `TW-105` |
| The product returns currencies the contract forbids | contract | [tests/api/contract.spec.ts:175](../tests/api/contract.spec.ts#L175) `TW-103: every currency the product returns is one the contract allows` | `TW-103` |
| A documented route is not served, or undocumented routes appear or disappear | contract | [tests/api/contract.spec.ts:211](../tests/api/contract.spec.ts#L211) `route inventory: every documented route is served (contract gaps are reported, not hidden)` | `TW-106` (pinned list, not `knownDefect`: the test passes today and fails if the list changes) |
| A caller that sends no correlation ID gets none, or two calls share one | contract | [tests/api/contract.spec.ts:246](../tests/api/contract.spec.ts#L246) `a request sent without a correlation ID gets a fresh one generated for it, on success and on error` | — |
| Some responses do not echo `X-Correlation-ID` | contract | [tests/api/contract.spec.ts:261](../tests/api/contract.spec.ts#L261) `TW-107: every response carries the caller's correlation ID, including the page and the contract download` | `TW-107` |
| The product changes its rates, rounding, floors, caps, limit or quote TTL silently | api | [tests/api/quotes.spec.ts:58](../tests/api/quotes.spec.ts#L58) `the product publishes exactly the pricing rules this suite checks against` | — |
| A corridor or rail ships without tests | api | [tests/api/recipients.spec.ts:26](../tests/api/recipients.spec.ts#L26) `the product offers exactly the corridors and rails this suite covers` | — |
| The state machine drifts from what the suite tests | api | [tests/api/transfer-lifecycle.spec.ts:57](../tests/api/transfer-lifecycle.spec.ts#L57) `the product publishes the same state machine this suite tests` | — |
| The contract checker itself is wrong | framework | [tests/unit/framework/contract-validator.spec.ts:18](../tests/unit/framework/contract-validator.spec.ts#L18) `accepts a response that matches, including OpenAPI 3.0 nullable`; [:22](../tests/unit/framework/contract-validator.spec.ts#L22) `rejects an extra field (such as a leaked secret), a missing field, a wrong type and a float amount`; [:31](../tests/unit/framework/contract-validator.spec.ts#L31) `a literal path wins over a templated one`; [:35](../tests/unit/framework/contract-validator.spec.ts#L35) `error bodies must match the error schema, on documented and common statuses`; [:42](../tests/unit/framework/contract-validator.spec.ts#L42) `undocumented operations and statuses are reported to coverage, not failed`; [:64](../tests/unit/framework/contract-validator.spec.ts#L64) `waive removes only the matching violations, for a test that asserts a known contract defect itself`; [:73](../tests/unit/framework/contract-validator.spec.ts#L73) `lint finds keys that are not valid in an OpenAPI 3.0 operation or schema`; [:84](../tests/unit/framework/contract-validator.spec.ts#L84) `paths are normalised so reports group calls by resource` | — |

### R14. The suite itself judges wrongly, or hides a failure

These tests protect the results of every row above. They need no product, except the setup test.

| Case | Level | Test | Guard |
|---|---|---|---|
| Money arithmetic is inexact, mixes currencies, or rounds its own input | framework | [tests/unit/framework/money.spec.ts](../tests/unit/framework/money.spec.ts): `parsing › exact arithmetic where floating point fails` (:7), `› refuses more decimals than the currency has: a test must never round its own input` (:12), `› refuses an amount on the wire that is not a string of minor units` (:19), `› refuses a currency it has no minor-unit rule for, until one is registered` (:26), `formatting › <minor> <currency> reads "<text>"` (:43, 6 rows), `arithmetic › never mixes currencies` (:51), `› sums, negates and compares exactly` (:56), `› basis points are rounded once, by the rule given` (:62), `conversion › two decimals to two decimals, exact` (:70), `› zero-decimal target: the rounding rule decides the yen on an exact half` (:74), `› three-decimal target and zero-decimal source` (:81), `› the smallest amount does not make money from nothing` (:86), `› a rate that is not an exact decimal is refused` (:90) | — |
| A rounding rule is implemented wrongly | framework | [tests/unit/framework/rounding.spec.ts:25](../tests/unit/framework/rounding.spec.ts#L25) `<n>/<d> rounded <rule> is <result>` (16 rows); [:30](../tests/unit/framework/rounding.spec.ts#L30) `a zero or negative denominator is refused`; [:34](../tests/unit/framework/rounding.spec.ts#L34) `decimal strings become exact fractions, and only plain decimals are accepted` | — |
| A known product defect hides a new failure, or a fix goes unnoticed | framework | [tests/unit/framework/known-defect.spec.ts:13](../tests/unit/framework/known-defect.spec.ts#L13) `a defect that no longer reproduces fails loudly, asking for promotion to the regular suite`; [:18](../tests/unit/framework/known-defect.spec.ts#L18) `a failure with a different symptom is a real failure, not absorbed`; [:22](../tests/unit/framework/known-defect.spec.ts#L22) `the documented symptom marks the test as an expected failure`; [:30](../tests/unit/framework/known-defect.spec.ts#L30) `tags name the defect and the planted defects a test must catch` | — |
| A test reaches into product source, or breaks the folder rules | framework | [tests/unit/framework/lint-boundaries.spec.ts:20](../tests/unit/framework/lint-boundaries.spec.ts#L20) `utils is pure TypeScript: it may not import lib, helpers, data or Playwright…`; [:27](../tests/unit/framework/lint-boundaries.spec.ts#L27) `lib may not import helpers, data, pages, components or fixtures`; [:44](../tests/unit/framework/lint-boundaries.spec.ts#L44) `helpers may not import pages, components or fixtures`; [:70](../tests/unit/framework/lint-boundaries.spec.ts#L70) `tests import only the fixtures and the testkit`; [:81](../tests/unit/framework/lint-boundaries.spec.ts#L81) `nothing may import product source`; [:88](../tests/unit/framework/lint-boundaries.spec.ts#L88) `tests may not use literal IDs, literal idempotency keys or CSS-id locators`; [:104](../tests/unit/framework/lint-boundaries.spec.ts#L104) `only the settings module reads process.env` | — |
| A failed setup reads like a failed assertion; retries collide on keys | framework | [tests/unit/framework/http-session.spec.ts:85](../tests/unit/framework/http-session.spec.ts#L85) `a failed precondition throws ApiError naming the purpose, the call and its correlation ID`; [:92](../tests/unit/framework/http-session.spec.ts#L92) `a per-test key is stable within a test and differs between labels` | — |
| Agent workflows fail to load or stop checking test edits after a checkout is renamed | framework | [agent, command and skill descriptions have valid YAML frontmatter](../tests/unit/framework/agent-tools.spec.ts#L9); [the edit guard enforces test rules in a renamed checkout](../tests/unit/framework/agent-tools.spec.ts#L17) | — |
| Test data is invalid by default, or shared between tests | framework | [tests/unit/framework/factory.spec.ts:16](../tests/unit/framework/factory.spec.ts#L16) `valid by default; a test states only the field it is about`; [:21](../tests/unit/framework/factory.spec.ts#L21) `variants, missing fields and lists`; [:27](../tests/unit/framework/factory.spec.ts#L27) `every build is a fresh object` | — |
| A bad setting runs the suite against the wrong thing | framework | [tests/unit/framework/settings.spec.ts:11](../tests/unit/framework/settings.spec.ts#L11) `defaults apply, and a blank CI variable counts as unset rather than overriding the default`; [:20](../tests/unit/framework/settings.spec.ts#L20) `values are validated and normalised`; [:29](../tests/unit/framework/settings.spec.ts#L29) `an invalid setting stops the run with every problem named`; [:34](../tests/unit/framework/settings.spec.ts#L34) `settings are frozen` | — |
| The contract comes from the wrong place, or a missing contract file goes unnoticed | framework | [tests/unit/framework/contract-source.spec.ts:7](../tests/unit/framework/contract-source.spec.ts#L7) `a contract given as a file path is copied to where the validator reads it`; [:15](../tests/unit/framework/contract-source.spec.ts#L15) `a missing contract file stops the run and names the missing file` | — |
| The suite runs against an unreachable instance or live rates, and every amount fails for the wrong reason | setup | [scripts/global-setup.ts:45](../scripts/global-setup.ts#L45) `Tideway is reachable, on fixed rates, and its published contract is downloaded` | — |

The oracle's own checks against hand-worked and Python values are in R1.

### R15. The single-file build is broken (P3)

Runs only when `STANDALONE_PAGE` is set. The framework does not build the page.

| Case | Level | Test | Guard |
|---|---|---|---|
| The page needs the network, or prices differently | smoke | [tests/smoke/standalone.spec.ts:18](../tests/smoke/standalone.spec.ts#L18) `the standalone page loads offline, says the API runs inside the page, and quotes the published price` | — |
| A transfer cannot complete inside the page | smoke | [tests/smoke/standalone.spec.ts:31](../tests/smoke/standalone.spec.ts#L31) `a balance transfer completes inside the page and is delivered` | — |

### R16. The service misbehaves under real-world HTTP, access, error and failure conditions (P0 for money and access, P1 otherwise)

Added 9 Dec. The contract documents no 405, 412, 413, 415 or 429, so where it is silent these tests assert only what is always correct (no 5xx for a client mistake, the error envelope, nothing moves) and record a defect where a missing behaviour is a real risk. Rows whose test is generated per row (statuses, credentials, operations) link the loop's `test(` line.

**HTTP protocol (412, 429, 405, 413, 415 and friends)**

| Case | Level | Test | Guard |
|---|---|---|---|
| A wrong method on a known path crashes, or overwrites a resource | api | [tests/api/http-protocol.spec.ts:61](../tests/api/http-protocol.spec.ts#L61) `a method a known path does not offer is refused with the error envelope, and the recipient, card and transfer are untouched` | — |
| Routes can be mapped without a token; unknown or trailing-slash paths are misanswered | api | [tests/api/http-protocol.spec.ts:96](../tests/api/http-protocol.spec.ts#L96) `an unknown path, or a known one with a trailing slash, is 404 not_found; without a token every path is 401, so routes cannot be mapped` | — |
| Monitors probing with HEAD see the service as down | api | [tests/api/http-protocol.spec.ts:118](../tests/api/http-protocol.spec.ts#L118) `TW-113: HEAD on a readable route answers with the same status as GET` | `TW-113` |
| A non-object or empty JSON body creates something, books money or crashes | api | [tests/api/http-protocol.spec.ts:136](../tests/api/http-protocol.spec.ts#L136) `a JSON body that is not an object, or no body at all, is refused with the error envelope, and nothing is created or booked` | — |
| A form or XML body is misread as a valid request (no 415) | api | [tests/api/http-protocol.spec.ts:156](../tests/api/http-protocol.spec.ts#L156) `a body sent as a form or as XML is 400 invalid_json, and nothing is booked` | — |
| Unbounded request bodies (no 413): memory exhaustion | api | [tests/api/http-protocol.spec.ts:174](../tests/api/http-protocol.spec.ts#L174) `a request body far larger than any valid request is refused with 413` | `TW-111` (fixed 10 Dec) |
| JSON type confusion: a currency sent as an array books money to a phantom balance | api | [tests/api/http-protocol.spec.ts:183](../tests/api/http-protocol.spec.ts#L183) `TW-110: a currency sent as a JSON array instead of a string is refused, not quoted` | `TW-110` |
| Very long IDs or URLs crash the API | api | [tests/api/http-protocol.spec.ts:200](../tests/api/http-protocol.spec.ts#L200) `a resource ID thousands of characters long is 404, and a URL past the server limit is refused with a 4xx, never a 5xx` | — |
| A repeated query parameter widens the ledger filter | api | [tests/api/http-protocol.spec.ts:219](../tests/api/http-protocol.spec.ts#L219) `a repeated query parameter never widens the ledger filter to another transfer` | — |
| A stale `If-Match` (no ETag or 412 support) lets a cancel refund twice | api | [tests/api/http-protocol.spec.ts:234](../tests/api/http-protocol.spec.ts#L234) `a cancel sent with a stale If-Match cannot refund twice: after a plain cancel the transfer is refunded exactly once` | — |
| A foreign web origin is granted CORS access | api | [tests/api/http-protocol.spec.ts:253](../tests/api/http-protocol.spec.ts#L253) `a request from a foreign web origin, or its CORS preflight, is never granted access` | — |
| Card testing through unthrottled card saves (no 429) | api | [tests/api/http-protocol.spec.ts:268](../tests/api/http-protocol.spec.ts#L268) `TW-112: repeated failed card saves from one account are throttled, so the API cannot be used to test card numbers` | `TW-112` |

**Authentication and access**

| Case | Level | Test | Guard |
|---|---|---|---|
| Missing, empty, wrong-scheme, malformed, unknown or padded credentials are accepted on any operation the contract secures, or change state (generated from the contract, 2 credential groups) | api | [tests/api/auth-and-access.spec.ts:173](../tests/api/auth-and-access.spec.ts#L173) `every operation the contract secures answers 401 to {group}, and the account is unchanged` | — |
| A 401 does not tell the client how to authenticate | api | [tests/api/auth-and-access.spec.ts:201](../tests/api/auth-and-access.spec.ts#L201) `TW-120: a 401 names the Bearer scheme in WWW-Authenticate` | `TW-120` |
| Another customer reads, acts on, or learns of this customer's transfer, quote, recipient, card, conversion or balance through any `{id}` operation | api | [tests/api/auth-and-access.spec.ts:214](../tests/api/auth-and-access.spec.ts#L214) `another customer gets the same answer for this customer's resources as for ones that do not exist, on every operation the contract addresses by ID, and nothing changes` | — |
| Another customer uses up this customer's 3-D Secure attempts | api | [tests/api/auth-and-access.spec.ts:247](../tests/api/auth-and-access.spec.ts#L247) `another customer cannot use up this customer's 3-D Secure attempts` | — |
| A ledger filter or `accountId` override shows one customer another's records | api | [tests/api/auth-and-access.spec.ts:261](../tests/api/auth-and-access.spec.ts#L261) `no list, ledger filter or account override shows one customer another customer's records` | — |
| A client sets fields the server owns (account, ID, status, rate, fee, amounts) on a create | api | [tests/api/auth-and-access.spec.ts:330](../tests/api/auth-and-access.spec.ts#L330) `fields the server owns (account, ID, status, price, timestamps) sent on a create are refused or ignored, never honoured` | — |
| One customer's sandbox controls change another customer's account | api | [tests/api/auth-and-access.spec.ts:396](../tests/api/auth-and-access.spec.ts#L396) `a customer's sandbox controls act on its own account only, even when the body names another account` | — |

**Every documented error, triggered the way a client would**

Before this pass all 58 documented (operation, status) pairs were already exercised, and 29 of 31 documented error codes were asserted. After it, 31 of 31 are, plus 12 "not found or not yours" and 403 codes the contract describes only in prose.

| Case | Level | Test | Guard |
|---|---|---|---|
| The documented 422 codes for sending money drift from the table the tests use | contract | [tests/api/documented-errors.spec.ts:139](../tests/api/documented-errors.spec.ts#L139) `the table below triggers exactly the 422 codes the contract documents for sending money` | — |
| A documented 422 on sending money changes code, or moves money (9 rows) | api | [tests/api/documented-errors.spec.ts:145](../tests/api/documented-errors.spec.ts#L145) `a transfer is refused as {row.code} when {row.why}, and nothing moves` | — |
| Sending money answers a 422 code the contract does not document | api | [tests/api/documented-errors.spec.ts:155](../tests/api/documented-errors.spec.ts#L155) `TW-130: a transfer whose amount differs from its quote is refused with a documented code` | `TW-130` |
| The documented card decline codes drift from the ones the decline tests cover | contract | [tests/api/documented-errors.spec.ts:176](../tests/api/documented-errors.spec.ts#L176) `the card decline codes the contract documents are exactly the ones the decline tests cover` | — |
| An operation on another account's resource answers anything but its 404 code, or changes the owner's state (8 rows) | api | [tests/api/documented-errors.spec.ts:224](../tests/api/documented-errors.spec.ts#L224) `{operation} on another account's resource is 404 {code}, and nothing of the owner's changes` | — |
| A partner event for an unknown payout moves money | api | [tests/api/documented-errors.spec.ts:240](../tests/api/documented-errors.spec.ts#L240) `a well-signed partner event for a payout that does not exist is 404 payout_not_found, and no transfer moves` | — |
| One account reads balances or converts for another (403, 3 rows) | api | [tests/api/documented-errors.spec.ts:269](../tests/api/documented-errors.spec.ts#L269) `{operation} naming another account is 403 forbidden, and neither account's money moves` | — |

**Races between different operations** (same-key bursts are in R3)

Each race fires its requests together and checks the end state for every outcome the product may choose. Over 10 runs only two races took both paths (quote shared by a transfer and a conversion; transfer against conversion for one balance). The others always resolved the same way, so their other branch is written but has not been exercised.

| Case | Level | Test | Guard |
|---|---|---|---|
| One quote spent twice by a client sending a fresh key per tap | api | [tests/api/races.spec.ts:44](../tests/api/races.spec.ts#L44) `one quote sent as two transfers with different keys at once: exactly one is accepted, the other refused as already used, charged once` | — |
| One quote spent by a transfer and a conversion at once | api | [tests/api/races.spec.ts:68](../tests/api/races.spec.ts#L68) `one quote spent by a transfer and a conversion at once: exactly one succeeds, the other is refused, money moves once` | — |
| A transfer and a conversion together overdraw one balance | api | [tests/api/races.spec.ts:101](../tests/api/races.spec.ts#L101) `a transfer and a conversion fired together against funds for one: exactly one succeeds, never overdrawn, ledger balanced` | — |
| A double cancel refunds twice | api | [tests/api/races.spec.ts:152](../tests/api/races.spec.ts#L152) `cancel sent twice at once while processing: both answered REFUNDED, refunded exactly once, one entry each on the timeline` | — |
| A cancel racing the hand-off to the partner leaves money and timeline inconsistent | api | [tests/api/races.spec.ts:182](../tests/api/races.spec.ts#L182) `cancel racing the hand-off to the partner: exactly one wins, and money and timeline agree with the winner` | — |
| A cancel racing a payout-completed or payout-failed event (2 tests) | api | [tests/api/races.spec.ts:214](../tests/api/races.spec.ts#L214) `cancel racing a payout-{result} webhook: the cancel is refused once handed off, the partner result is applied once` | — |
| A cancel racing 3-D Secure charges a cancelled payment | api | [tests/api/races.spec.ts:251](../tests/api/races.spec.ts#L251) `cancel racing the correct 3-D Secure code: exactly one wins; a cancelled payment is never charged` | — |
| A double-tapped 3-D Secure code charges twice | api | [tests/api/races.spec.ts:281](../tests/api/races.spec.ts#L281) `the correct code submitted twice at once (double tap): one authenticates, the other is refused, the card is charged once` | — |
| A card removed during the send creates a half-made transfer | api | [tests/api/races.spec.ts:306](../tests/api/races.spec.ts#L306) `a card removed while a payment with it is being sent: either the payment is refused with nothing charged, or it was charged once before removal` | — |
| A recipient removed during the send creates a half-made transfer | api | [tests/api/races.spec.ts:334](../tests/api/races.spec.ts#L334) `a recipient deleted while a transfer to them is being sent: either refused with nothing charged, or sent once with the recipient snapshot kept` | — |
| A quote is honoured once the account clock reaches `expiresAt` | api | [tests/api/races.spec.ts:367](../tests/api/races.spec.ts#L367) `once the account clock reaches expiresAt, a transfer and a conversion fired together on quotes of that age are both refused as expired, nothing charged` | — |
| A send racing the clock past expiry is charged at a stale price | api | [tests/api/races.spec.ts:386](../tests/api/races.spec.ts#L386) `a send racing the clock past the quote expiry: either accepted and charged at the quoted price, or refused as expired with nothing charged` | — |
| A conversion is reversed after its proceeds were spent | api | [tests/api/races.spec.ts:409](../tests/api/races.spec.ts#L409) `a reversal and a transfer spending the converted funds, fired together: exactly one succeeds and no balance goes below zero` | — |

**The page under server, network and browser failures**

| Case | Level | Test | Guard |
|---|---|---|---|
| 500, 503, 429, 412 or 409 on "Confirm and pay" shows success, leaks a stack trace, loses input, or the retry pays twice (5 statuses) | e2e | [tests/e2e/resilience.spec.ts:62](../tests/e2e/resilience.spec.ts#L62) `a {failure.status} on "Confirm and pay": an error, no success, no stack trace, the reference is kept, and the retry pays once` | — |
| The server applied the payment but answered 503, and the retry is not recognised as the same payment | e2e | [tests/e2e/resilience.spec.ts:90](../tests/e2e/resilience.spec.ts#L90) `the server applied the payment but answered 503: the retry reuses the idempotency key, so the customer is charged once and sees it` | `TW-150` |
| Raw error codes are shown to the customer | e2e | [tests/e2e/resilience.spec.ts:117](../tests/e2e/resilience.spec.ts#L117) `a server error is explained in words, without the raw error code` | `TW-152` |
| A 401 mid-payment charges, or is not explained | e2e | [tests/e2e/resilience.spec.ts:137](../tests/e2e/resilience.spec.ts#L137) `the session expires (401) on "Confirm and pay": nothing is paid and the customer is told why` | `TW-153` |
| 500, 503 or 429 on the quote: Continue enabled or amount lost (3 statuses) | e2e | [tests/e2e/resilience.spec.ts:159](../tests/e2e/resilience.spec.ts#L159) `a {failure.status} on the price quote: Continue stays disabled, the amount is kept, and a later quote recovers` | — |
| 500, 503 or 429 on saving a card: card offered, details lost, or the retry pays twice (3 statuses) | e2e | [tests/e2e/resilience.spec.ts:179](../tests/e2e/resilience.spec.ts#L179) `a {failure.status} on saving a card: no card is offered, the details stay in the form, and a later save pays by card once` | — |
| The card was saved but the answer failed, and the retry hides it | e2e | [tests/e2e/resilience.spec.ts:205](../tests/e2e/resilience.spec.ts#L205) `the server saved the card but answered 503: the retry offers the saved card instead of only saying it exists` | `TW-151` |
| Offline on "Confirm and pay": the retry pays twice | e2e | [tests/e2e/resilience.spec.ts:227](../tests/e2e/resilience.spec.ts#L227) `the browser goes offline on "Confirm and pay": the page says so, and back online the retry pays once with the same key` | — |
| The request is aborted before reaching the server: the retry pays twice | e2e | [tests/e2e/resilience.spec.ts:250](../tests/e2e/resilience.spec.ts#L250) `the payment request is aborted before it reaches the server: the page says so, and the retry pays once with the same key` | — |
| A second submit while a card payment is in flight | e2e | [tests/e2e/resilience.spec.ts:280](../tests/e2e/resilience.spec.ts#L280) `a second submit while a card payment is in flight sends nothing more: one request, one transfer` | — |
| The quote expires on the browser's own countdown | e2e | [tests/e2e/resilience.spec.ts:315](../tests/e2e/resilience.spec.ts#L315) `the quote expires on the browser's countdown: Pay is withdrawn, nothing is sent at the old quote, and a new quote pays once` | — |
| Reload, back or forward after paying sends a second payment | e2e | [tests/e2e/resilience.spec.ts:339](../tests/e2e/resilience.spec.ts#L339) `reload, back and forward after paying send no second payment: the account has one transfer, charged once` | — |

## Which combinations are covered, and why

The suite is table-driven. Each table holds one row for each value that changes the product's behaviour.

| Dimension | Rows | Where |
|---|---|---|
| Pricing (API) | 12 corridor + 6 rounding-tie + 14 fee-edge rows, 21 golden rows in one test, and a 1,600-amount sweep on 4 pairs | quotes.spec.ts:73, :94, :106, :114, :121 |
| Card funding fee | 2 | quotes.spec.ts:372, oracle.spec.ts:20 |
| Corridor × rail | 13 | recipients.spec.ts:38 |
| Invalid recipient field values | 16, one per distinct rule | recipients.spec.ts:73 |
| Card issuer outcomes | 2 approved paths + 6 declines | cards.spec.ts:150, :174 |
| Funding method × delivery | 3 | transfer-lifecycle.spec.ts:77 |
| Funding method × failed-payout refund | 3 | financial-integrity.spec.ts:55 |
| State × simulated event | 9 × 7 = 63, in 9 tests | transfer-lifecycle.spec.ts:354 |
| Malformed amounts, unsupported pairs, forged webhooks, bad cards | 22, 7, 11, 15 | quotes.spec.ts:246, :264; partner-webhooks.spec.ts:58; cards.spec.ts:78 |

The suite does **not** multiply out corridor × rail × funding method × card outcome × amount. The reasons:

- **Pricing does not depend on the rail.** A quote is requested with `from`, `to`, `sourceAmount` and `fundingMethod`. The recipient is not part of it.
- **Rail validation does not depend on funding.** A recipient is created before a funding method is chosen. Each rail test still pays its recipient once (recipients.spec.ts:38).
- **The card outcome does not depend on the corridor.** Card tests use PH/BANK.
- **The refund destination depends only on the funding method.** The mixed-day reconciliation test (financial-integrity.spec.ts:305) mixes rails and funding methods as a guard against a hidden coupling.

## Gaps

These risks are not covered.

**Not built (non-goals in the [README](../README.md#goals-and-what-is-deliberately-not-built))**

- **Performance, load and soak.** Nothing measures latency or throughput. The largest concurrent bursts are 20 conversions (conversions.spec.ts:205) and 48 commands and events against finished transfers (transfer-lifecycle.spec.ts:381).
- **Visual regression.** No screenshot comparison.

**Accessibility beyond accessible names**

- One test (send-money.spec.ts:254) checks that form controls have accessible names and that the current step is announced. The page objects use role- and label-based locators.
- There is no axe or WCAG scan, no keyboard-only pass, no colour-contrast check, and no screen-reader check.

**Browsers other than Chromium**

- The `e2e` and `smoke` projects use `devices['Desktop Chrome']` only ([playwright.config.ts](../playwright.config.ts)). There is no Firefox, no WebKit, and no mobile viewport.

**A deployed environment**

- Every test runs against one instance at `BASE_URL`, using the sandbox controls (`/v1/test-data/*`) for accounts, the clock, rates and the partner.
- The remote driver ([src/helpers/environment/remote.driver.ts](../src/helpers/environment/remote.driver.ts)) is a seam. It throws `CapabilityMissing` for every capability. Nothing in this repository has been run against a deployed Tideway.
- The card acquirer, the 3-D Secure server, the payout partner and the rate feed are all simulated by the instance under test.
- Live rates are not covered. Setup refuses to run unless the instance publishes `rateSource: fixed` ([scripts/global-setup.ts](../scripts/global-setup.ts)).
- Persistence, restart, recovery of in-flight transfers and multi-instance idempotency are not tested. The suite does not control the instance's process.

**The standalone page is not run by default**

- The `smoke` project exists only when `STANDALONE_PAGE` is set (locally, or `TIDEWAY_STANDALONE_URL` in CI). Without it, the single-file build is untested.
- The project does not depend on `setup`, so its tests do not check that the page matches a running instance.

**Planted-defect proof needs supplied instances**

- The proof runs only when someone provides a stable instance and one separately started instance per planted defect. Without them, the claim that a tagged test catches its planted defect rests on the last recorded run.

**Functional cells not covered**

- BANK_TRANSFER compliance rejection (transfer-lifecycle.spec.ts:165 covers BALANCE and CARD).
- CARD and BANK_TRANSFER cancellation after payment (transfer-lifecycle.spec.ts:197 uses a balance-funded transfer).
- A bank-transfer-funded refund shown in the browser. The browser refund journeys cover balance and card.
- Rate lock is checked on USD→PHP only.
- Send limits are checked for USD, JPY and KWD sends only.
- Overdue and trace are checked on 3 of 13 rails.
- A second 3-D Secure challenge on the same transfer.
- Randomness of tokens and IDs, except pickup references (TW-004).
- Rate limiting and throttling.

**Contract**

- Request bodies are not validated against the contract. Only responses are ([src/lib/contract/validator.ts](../src/lib/contract/validator.ts)).
- The contract lint ([src/lib/contract/lint.ts](../src/lib/contract/lint.ts)) checks Path Item, Operation and Schema object keys. It does not check Response objects (see TW-105 in [defects.md](defects.md)).
