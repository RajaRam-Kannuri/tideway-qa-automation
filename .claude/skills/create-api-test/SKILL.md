---
name: create-api-test
description: Write a new Tideway API spec (or add tests to one) under tests/api/. Use when asked to test an API endpoint, status code, error code, amount, idempotency or contract behaviour through HTTP, without a browser. Not for browser journeys (use create-ui-test) or framework internals (tests/unit/framework).
---

# Create an API test (tests/api/)

Read first: `tests/AGENTS.md` (the test rules), then the closest existing spec. Model: `tests/api/quotes.spec.ts`
(amounts against the oracle) and `tests/api/recipients.spec.ts` (table-driven, error codes, a known defect).

## When to use
- A new behaviour of a Tideway endpoint: success body, status, error code, idempotency, money movement.
- Not for UI (`create-ui-test`), not for a missing endpoint call (first run `create-api-service`).

## Checklist
1. Pick the file by resource (`tests/api/<resource>.spec.ts`); add to an existing spec before making a new one.
2. Imports: `test, expect` from `@tideway/fixtures`; everything else from `@tideway/testkit`. Nothing else.
3. Start the file with a `// Risk: ...` comment, as the existing specs do.
4. One behaviour per test; the title is a sentence stating the expected behaviour. Tags in the options object.
5. Arrange with helpers and precondition calls (`x()`): `prepare`, `startTransfer`, `sendFunded`, `ensureRecipient`,
   `ensureCard`, `customer.quotes.create(...)`. Build bodies with factories (`recipients.build`, `cards.build`).
6. Act with `xRaw()` only when the response itself is under test.
7. Assert error codes with `problemOf(r).error` against `ERROR.*`; never a string literal.
8. Expected amounts come from `expectedQuote` / `capturePostings` etc.; assert with `expectAmounts`,
   `expectQuoteMatches`, `expectPostings`. Never take the expected value from the product, never do arithmetic.
9. Need another account? `tideway.newCustomer({ balances, settings })`. Each test owns its accounts; no cleanup.
10. If the product is wrong: do NOT weaken the assertion. Use the `record-known-defect` skill.
11. Add the row to `docs/risk-coverage-matrix.md` (file, line of `test(`, exact title).

## Template (shape copied from tests/api/quotes.spec.ts and tests/api/recipients.spec.ts)

```ts
import { test, expect } from '@tideway/fixtures';
import { DEFAULT_RAIL_KEY, DEFAULT_SEND, ERROR, expectQuoteMatches, expectedQuote, money, prepare, problemOf, rail, recipients } from '@tideway/testkit';

// Risk: <what goes wrong for a customer or for money if this behaviour breaks>.

const PH_BANK = rail(DEFAULT_RAIL_KEY);
const defaultSend = () => money(DEFAULT_SEND.amount, DEFAULT_SEND.currency);

test('a quote for the default send matches the independent calculation', { tag: ['@money'] }, async ({ customer, evidence }) => {
  const q = await customer.quotes.create(defaultSend(), PH_BANK.currency); // precondition: must succeed
  expectQuoteMatches(evidence, q, expectedQuote(defaultSend(), PH_BANK.currency));
});

test('a recipient missing its account number is refused, naming the field', { tag: ['@recipients'] }, async ({ customer }) => {
  const r = await customer.recipients.createRaw(recipients.build({}, { variant: PH_BANK, without: ['accountNumber'] })); // response under test
  expect([r.status, problemOf(r).error, problemOf(r).field]).toEqual([422, ERROR.invalidField, 'accountNumber']);
});

test.describe('paying by card', () => {
  test('<expected behaviour as a sentence>', async ({ customer }) => {
    const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD' }); // saves an approved card
    const t = (await customer.transfers.sendRaw({ quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId })).expect(202, 'card payment accepted');
    expect(t.fundingSource.type).toBe('CARD');
  });
});
```

Check every name you use exists: `grep -n "<name>" src/testkit.ts src/utils/constants/*.ts src/helpers/*.ts`
(e.g. confirm the exact `ERROR` key in `src/utils/constants/errors.ts` and the rail's field names in
`src/utils/constants/corridors.ts`). If a value is missing, add it once in `src/utils/constants/` (with a comment
naming the contract or test as its source) or `src/data/`, export through `src/testkit.ts`, and import it.

Table-driven tests: loop over a constant (`for (const r of RAILS) test(...)`) as in recipients.spec.ts. Conditionals
may change setup per row; an `expect` inside an `if` is a lint error.

## Where each piece goes
| Piece | Place |
|---|---|
| The test | `tests/api/<resource>.spec.ts` |
| A new endpoint call | `src/helpers/api/<resource>.service.ts` (skill `create-api-service`) |
| A request body builder | `src/data/<thing>.factory.ts` (skill `create-factory`) |
| Error code / header / path / limit | `src/utils/constants/{errors,protocol,product}.ts` |
| Expected value | `src/utils/expected/` |
| Wait bound | `src/utils/constants/timing.ts` (`ASYNC_SETTLE_TIMEOUT_MS`) |

## Forbidden
- Imports from `src/**` or any `@tideway/*` other than fixtures/testkit (lint). Never touch the product's source.
- Literal resource IDs (`trf_...`, `rcp_...`) or idempotency keys: use `uniqueId`, `perTestKey`, `partner.newEventId()`.
- Hard-coded error codes, headers, paths, amounts, milliseconds, base URLs, secrets.
- `waitForTimeout`, sleeps, retries, polling other than `waitForStatus`.
- `expect` inside `if`; floating promises (missing `await`); `.only`, `.skip`, bare `test.fail()`.
- Tags in titles; asserting several behaviours in one test; weakening an assertion to make it pass.
- Reading expected amounts from the product response.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check tests/api/<file>.spec.ts
npx playwright test tests/api/<file>.spec.ts --repeat-each=3   # needs BASE_URL (fixed-rate mode), CONTRACT_URL, WEBHOOK_SECRET
```
Every run must be green with no flaky result. The fixture also fails a test whose responses break the published
contract; fix the test or record the defect, never silence the check. Do not claim a result you did not run.
