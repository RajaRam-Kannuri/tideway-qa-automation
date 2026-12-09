---
name: create-ui-test
description: Write a new Tideway browser journey under tests/e2e/ using the `app` fixture ({ page, ui, customer }) and page objects. Use when asked to test what the customer sees or does in the web page (amounts shown, receipts, error messages, the requests the page sends). Not for pure API behaviour (use create-api-test) or for adding locators (use create-page-object).
---

# Create a browser journey (tests/e2e/)

Read first: `tests/AGENTS.md`, `src/fixtures/ui.fixture.ts` (what `app` gives you) and `src/pages/AppPage.ts` (the
`ui` tree). Model specs: `tests/e2e/send-money.spec.ts`, `tests/e2e/convert.spec.ts`, `tests/e2e/resilience.spec.ts`.

## When to use
Only what needs a browser to verify: what the page shows before/after paying, the requests the page itself sends,
how it explains failures. Everything else is cheaper and stronger as an API test.

## What the fixture gives you
- `app.page`: the customer page, loaded and `data-ready`.
- `app.ui`: the `AppPage` tree: `ui.send` (`SendMoneyPage`: `amount`, `recipient`, `review`, `card`, `challenge`,
  `status`), `ui.balances`, `ui.activity`, `ui.convert`, `ui.nav`, `ui.dev`; `ui.open('Activity')` switches view.
- `app.customer`: the account the PAGE created, attached through the API, so the test can drive the sandbox
  (`customer.sandbox.advanceClock`, `.simulate`) and read the truth (`onlyTransfer(customer)`, `customer.balances`).
- `partner` (from the API fixtures): play the payout partner (`partner.completed(t.payoutId!)`).
- Fonts are blocked; card fields and dev tools are masked in the failure screenshot automatically.

## Checklist
1. Imports: `test, expect` from `@tideway/fixtures/ui.fixture`; everything else from `@tideway/testkit`.
2. Test data from `journey()` / `rail(...)` / `TEST_REFERENCE` / `PAGE_OPENING_BALANCES` (src/data/defaults.ts).
3. Expected amounts from the oracle: `expectedDefaultQuote()`, `expectedQuote(money(..), to)`; compare with `.format()`.
4. Interact only through page objects. Missing control? Add it with `create-page-object` first.
5. Waits are web-first assertions (`await expect(locator).toHaveText(...)`) or `page.waitForRequest/Response` with a
   predicate from `src/helpers/ui-network.helper.ts` (`isTransferPost`, `isQuotePost`, `isCardSavePost`). Long
   asynchronous transitions use `{ timeout: ASYNC_SETTLE_TIMEOUT_MS }`, never a number.
6. Headline and label text comes from `HEADLINES`, `SummaryTerm` (`send.valueOf('Total you pay')`), `CARD_FIELDS`.
7. Cross-check what the screen showed with what the API booked (`onlyTransfer(customer)`).
8. Tags: always `'@ui'`, plus `'@money'`, `'@smoke'`, `'@resilience'` as applicable.
9. Add the row to `docs/risk-coverage-matrix.md`.

## Template (shape copied from tests/e2e/send-money.spec.ts)

```ts
import { test, expect } from '@tideway/fixtures/ui.fixture';
import { ASYNC_SETTLE_TIMEOUT_MS, HEADLINES, TEST_REFERENCE, expectedDefaultQuote, isTransferPost, journey, onlyTransfer, transferEntity } from '@tideway/testkit';

// <What this journey protects, and why it needs a browser.>

const TO_PH_BANK = journey();
const usd100 = expectedDefaultQuote();

test.describe('<feature> in the browser', () => {
  test('<the expected behaviour, as a sentence>', { tag: ['@ui', '@money'] }, async ({ app, partner, evidence }) => {
    const { ui, page, customer } = app;
    const send = ui.send;
    await send.reachReviewAndPay(TO_PH_BANK);
    await expect(send.valueOf('Total you pay')).toHaveText(usd100.debit.format());
    await send.review.setReference(TEST_REFERENCE);

    const posted = page.waitForRequest(isTransferPost);
    await send.review.confirm();
    expect((await posted).postDataJSON().sourceAmount, 'the page sends the quoted amount in minor units').toBe(usd100.source.toMinorString());
    await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);

    const t = await onlyTransfer(customer);
    evidence.track(transferEntity(t));
    (await partner.completed(t.payoutId!)).expect(200, 'partner confirms delivery');
    await expect(send.status.headline(), 'the page notices the delivery on its own').toHaveText(HEADLINES.delivered, { timeout: ASYNC_SETTLE_TIMEOUT_MS });
    await expect(send.valueOf('Transfer ID', send.status.receipt())).toHaveText(t.id);
  });
});
```

Network faults: use `failPosts(page, API_PATHS.transfers, INJECTED_FAILURES.internalError)` from the testkit, as
`tests/e2e/resilience.spec.ts` does. If the page behaves wrongly, use the `record-known-defect` skill (tags
`'@known-defect', DEFECTS.tag('TW-xxx')`, wrapper around one `await expect(...)`).

## Where each piece goes
| Piece | Place |
|---|---|
| The journey | `tests/e2e/<feature>.spec.ts` |
| A locator or action | `src/pages/<Name>Page.ts` / `src/components/<Name>.ts` (skill `create-page-object`) |
| A request predicate or route fault | `src/helpers/ui-network.helper.ts` |
| Journey data | `src/data/defaults.ts` (`journey()`, `PAGE_OPENING_BALANCES`) |
| Visible text the tests match | next to its page object (`HEADLINES`, `CARD_FIELDS`), exported via `src/testkit.ts` |

## Forbidden
- `page.locator('#id')`, CSS/XPath selectors in tests (lint rejects `#` locators); raw locators belong in page objects.
- `page.waitForTimeout`, sleeps, retries, `{ timeout: 5000 }` literals.
- `expect` inside `if`; floating promises; `.only` / `.skip` / bare `test.fail()`.
- Logging in or sharing state between tests: every test gets its own page account; there is no storage state.
- Hard-coded amounts, card numbers, headlines or labels in the test; expected values read off the page itself.
- Imports from `src/**` or the product's source.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check tests/e2e/<file>.spec.ts
npx playwright test tests/e2e/<file>.spec.ts --repeat-each=3   # needs BASE_URL etc.; BROWSER selects the engine
```
All three repeats green, none flaky. Do not report a result you did not run.
