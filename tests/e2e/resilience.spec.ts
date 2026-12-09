import { test, expect } from '@tideway/fixtures/ui.fixture';
import {
  API_PATHS,
  CARD_DEFAULTS,
  DEFECTS,
  HEADLINES,
  INJECTED_FAILURES,
  JUST_PAST_MS,
  PAGE_OPENING_BALANCES,
  PRICING_POLICY,
  TEST_REFERENCE,
  VALID_EXPIRY_TEXT,
  card,
  escapeRegExp,
  expectedDefaultQuote,
  failPosts,
  idempotencyKeysOf,
  isCardSavePost,
  isQuotePost,
  isTransferPost,
  journey,
  knownDefect,
  last4,
  onlyTransfer,
  type InjectedFailure,
} from '@tideway/testkit';

// What the customer sees when the server, the network or the browser misbehaves around a payment. Failures are
// injected into the page's own traffic with page.route; the account is checked through the API afterwards. Lost
// answers after a successful POST (Send and Convert), a declined card, a double click on Confirm with the balance and
// the quote expiring on the SERVER clock are covered in send-money, convert and pay-by-card.spec.ts, not here.

const TO_PH_BANK = journey();
const usd100 = expectedDefaultQuote();
const OPENING_USD = PAGE_OPENING_BALANCES.USD;
const VISA = card('approved', 'VISA');
const withVisa = { number: VISA.number, expiry: VALID_EXPIRY_TEXT, cvc: CARD_DEFAULTS.cvc, holder: CARD_DEFAULTS.holderName };
/** How the page names the saved test card: "Visa •••• 4242". UI copy. */
const VISA_OPTION = new RegExp(escapeRegExp(`Visa •••• ${last4(VISA.number)}`));
/** The page's message for a request that never got an answer. UI copy, as e2e/send-money.spec.ts pins it. */
const UNREACHABLE = 'We could not reach the server. If your payment went through you will not be charged twice: try again.';
/** The page's message when the quote on the review step has run out. UI copy, as e2e/send-money.spec.ts pins it. */
const QUOTE_EXPIRED = 'This quote has expired. Get a new one to continue.';
/** What a customer whose session ran out needs to read. Expectation of this suite: any of these words. */
const SESSION_EXPIRED = /session|sign in|log in/i;

/** Statuses a server or proxy may answer a payment with, none of which means "paid". */
const SERVER_FAILURES: InjectedFailure[] = [
  INJECTED_FAILURES.internalError,
  INJECTED_FAILURES.unavailable,
  INJECTED_FAILURES.rateLimited,
  INJECTED_FAILURES.preconditionFailed,
  INJECTED_FAILURES.conflict,
];
/** The failures worth repeating on the cheaper calls (quote, card save). */
const TRANSIENT_FAILURES: InjectedFailure[] = [INJECTED_FAILURES.internalError, INJECTED_FAILURES.unavailable, INJECTED_FAILURES.rateLimited];
/** The first line of the stack trace the 500 carries in `message`: it must never reach the screen. */
const STACK_LINE = INJECTED_FAILURES.internalError.leak.split('\n')[0];

test.describe('the payment survives a failing server, network or browser', () => {
  for (const failure of SERVER_FAILURES) {
    test(
      `a ${failure.status} on "Confirm and pay": an error, no success, no stack trace, the reference is kept, and the retry pays once`,
      { tag: ['@ui', '@money', '@resilience'] },
      async ({ app }) => {
        const { ui, page, customer } = app;
        const send = ui.send;
        await send.reachReviewAndPay(TO_PH_BANK);
        await send.review.setReference(TEST_REFERENCE);
        const recover = await failPosts(page, API_PATHS.transfers, failure);

        await send.review.confirm();
        await expect(send.alert(), 'the customer is told it did not work').toBeVisible();
        await expect(page.getByRole('main'), 'never a success screen').not.toContainText(HEADLINES.onItsWay);
        await expect(page.getByRole('main'), 'the stack trace stays on the server').not.toContainText(STACK_LINE);
        await expect(send.progressStep('Review and pay'), 'still on the review step').toHaveAttribute('aria-current', 'step');
        await expect(send.review.referenceField(), 'what the customer typed is kept').toHaveValue(TEST_REFERENCE);
        await expect(send.review.confirmButton(), 'the customer can try again').toBeEnabled();
        expect(await customer.transfers.list(), 'nothing was created').toEqual([]);

        await recover();
        await send.review.confirm();
        await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
        expect((await onlyTransfer(customer)).reference, 'the kept reference is the one sent').toBe(TEST_REFERENCE);
        expect((await customer.balances.available('USD')).format(), 'charged once').toBe(OPENING_USD.minus(usd100.debit).format());
      },
    );
  }

  test(
    'the server applied the payment but answered 503: the retry reuses the idempotency key, so the customer is charged once and sees it',
    { tag: ['@ui', '@money', '@resilience', '@known-defect', DEFECTS.tag('TW-150')] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      const keys = idempotencyKeysOf(page, isTransferPost);
      await failPosts(page, API_PATHS.transfers, INJECTED_FAILURES.unavailable, { applied: true, once: true });

      const first = page.waitForResponse(r => isTransferPost(r.request()));
      await send.review.confirm();
      await first;
      await expect(send.alert()).toBeVisible();
      const second = page.waitForResponse(r => isTransferPost(r.request()));
      await send.review.confirm(); // the customer tries again
      await second;
      await onlyTransfer(customer);
      expect((await customer.balances.available('USD')).format(), 'charged once').toBe(OPENING_USD.minus(usd100.debit).format());
      expect(keys, 'two attempts').toHaveLength(2);

      await knownDefect('TW-150', /must reuse the idempotency key/, () => {
        expect(keys[1], 'after a 5xx the payment may have been applied: the retry must reuse the idempotency key').toBe(keys[0]);
      });
    },
  );

  test(
    'a server error is explained in words, without the raw error code',
    { tag: ['@ui', '@resilience', '@known-defect', DEFECTS.tag('TW-152')] },
    async ({ app }) => {
      const { ui, page } = app;
      const send = ui.send;
      const failure = INJECTED_FAILURES.internalError;
      await send.reachReviewAndPay(TO_PH_BANK);
      await failPosts(page, API_PATHS.transfers, failure);

      await send.review.confirm();
      await expect(send.alert()).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText(STACK_LINE);

      await knownDefect('TW-152', /shows the raw error code/, async () => {
        await expect(send.alert(), 'the page shows the raw error code').not.toContainText(failure.error);
      });
    },
  );

  test(
    'the session expires (401) on "Confirm and pay": nothing is paid and the customer is told why',
    { tag: ['@ui', '@money', '@resilience', '@known-defect', DEFECTS.tag('TW-153')] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await failPosts(page, API_PATHS.transfers, INJECTED_FAILURES.unauthorized);

      await send.review.confirm();
      await expect(send.alert()).toBeVisible();
      await expect(page.getByRole('main'), 'never a success screen').not.toContainText(HEADLINES.onItsWay);
      expect(await customer.transfers.list(), 'nothing was created').toEqual([]);
      expect((await customer.balances.available('USD')).format(), 'nothing was taken').toBe(OPENING_USD.format());

      await knownDefect('TW-153', /told the session expired/, async () => {
        await expect(send.alert(), 'the customer is told the session expired').toHaveText(SESSION_EXPIRED);
      });
    },
  );

  for (const failure of TRANSIENT_FAILURES) {
    test(
      `a ${failure.status} on the price quote: Continue stays disabled, the amount is kept, and a later quote recovers`,
      { tag: ['@ui', '@quotes', '@resilience'] },
      async ({ app }) => {
        const { ui, page } = app;
        const send = ui.send;
        const recover = await failPosts(page, API_PATHS.quotes, failure);

        await send.amount.fillIn(TO_PH_BANK.amount, TO_PH_BANK.corridor);
        await expect(send.alert(), 'the customer is told there is no price').toBeVisible();
        await expect(page.getByRole('main')).not.toContainText(STACK_LINE);
        await expect(send.amount.continueButton(), 'no continuing without a price').toBeDisabled();
        await expect(send.amount.amountField(), 'what the customer typed is kept').toHaveValue(TO_PH_BANK.amount);

        await recover();
        await send.amount.enter(TO_PH_BANK.amount, TO_PH_BANK.corridor);
        await expect(send.amount.recipientGetsPreview()).toHaveText(usd100.target.format());
      },
    );

    test(
      `a ${failure.status} on saving a card: no card is offered, the details stay in the form, and a later save pays by card once`,
      { tag: ['@ui', '@cards', '@resilience'] },
      async ({ app }) => {
        const { ui, page, customer } = app;
        const send = ui.send;
        await send.reachReviewAndPay(TO_PH_BANK);
        const recover = await failPosts(page, API_PATHS.cards, failure);

        await send.card.add(withVisa);
        await expect(send.alert()).toBeVisible();
        await expect(page.getByRole('main')).not.toContainText(STACK_LINE);
        await expect(send.review.payOption(VISA_OPTION), 'no card is offered').toHaveCount(0);
        await expect(send.card.field('Card number'), 'the card number is kept').not.toHaveValue('');
        await expect(send.card.field('Name on card'), 'the name is kept').toHaveValue(withVisa.holder);

        await recover();
        await send.card.submit(withVisa);
        await expect(send.review.payOption(VISA_OPTION)).toHaveAttribute('aria-pressed', 'true');
        await send.review.confirm();
        await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
        expect((await onlyTransfer(customer)).fundingSource.type).toBe('CARD');
      },
    );
  }

  test(
    'the server saved the card but answered 503: the retry offers the saved card instead of only saying it exists',
    { tag: ['@ui', '@cards', '@resilience', '@known-defect', DEFECTS.tag('TW-151')] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await failPosts(page, API_PATHS.cards, INJECTED_FAILURES.unavailable, { applied: true, once: true });
      await send.card.add(withVisa);
      await expect(send.alert()).toBeVisible();

      const retried = page.waitForResponse(r => isCardSavePost(r.request()));
      await send.card.submit(withVisa);
      await retried;
      expect(await customer.cards.list(), 'one card, saved once').toHaveLength(1);

      await knownDefect('TW-151', /saved by the failed attempt/, async () => {
        await expect(send.review.payOption(VISA_OPTION), 'the card saved by the failed attempt is offered').toBeVisible();
      });
    },
  );

  test(
    'the browser goes offline on "Confirm and pay": the page says so, and back online the retry pays once with the same key',
    { tag: ['@ui', '@money', '@resilience'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      const keys = idempotencyKeysOf(page, isTransferPost);

      await page.context().setOffline(true);
      await send.review.confirm();
      await expect(send.alert()).toHaveText(UNREACHABLE);
      await expect(page.getByRole('main')).not.toContainText(HEADLINES.onItsWay);
      await page.context().setOffline(false);
      await send.review.confirm();

      await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
      await onlyTransfer(customer);
      expect(new Set(keys).size, 'every attempt carried the same key').toBe(1);
      expect((await customer.balances.available('USD')).format(), 'charged once').toBe(OPENING_USD.minus(usd100.debit).format());
    },
  );

  test(
    'the payment request is aborted before it reaches the server: the page says so, and the retry pays once with the same key',
    { tag: ['@ui', '@money', '@resilience'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      const keys = idempotencyKeysOf(page, isTransferPost);
      let aborted = false;
      await page.route(
        url => url.pathname === API_PATHS.transfers,
        route => {
          if (route.request().method() !== 'POST' || aborted) return route.fallback();
          aborted = true;
          return route.abort('failed');
        },
      );

      await send.review.confirm();
      await expect(send.alert()).toHaveText(UNREACHABLE);
      expect(await customer.transfers.list(), 'the server never saw it').toEqual([]);
      await send.review.confirm();

      await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
      await onlyTransfer(customer);
      expect(keys, 'two attempts').toHaveLength(2);
      expect(keys[1], 'the retry reuses the key').toBe(keys[0]);
    },
  );

  test(
    'a second submit while a card payment is in flight sends nothing more: one request, one transfer',
    { tag: ['@ui', '@cards', '@money'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.card.add(withVisa);
      await expect(send.review.payOption(VISA_OPTION)).toHaveAttribute('aria-pressed', 'true');
      let sent = 0;
      let release: () => void = () => {};
      const held = new Promise<void>(resolve => (release = resolve));
      await page.route(
        url => url.pathname === API_PATHS.transfers,
        async route => {
          if (route.request().method() !== 'POST') return route.fallback();
          sent++;
          await held; // the card network is slow: the answer waits until the customer has tried again
          return route.fallback();
        },
      );

      await send.review.confirm();
      await expect(send.review.confirmButton(), 'Pay is disabled while the payment is in flight').toBeDisabled();
      await page.keyboard.press('Enter');
      // eslint-disable-next-line playwright/no-force-option -- the point is that a click on the disabled button does nothing
      await send.review.confirmButton().click({ force: true });
      release();

      await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
      expect(sent, 'one payment request').toBe(1);
      expect((await onlyTransfer(customer)).fundingSource.type).toBe('CARD');
    },
  );

  test(
    "the quote expires on the browser's countdown: Pay is withdrawn, nothing is sent at the old quote, and a new quote pays once",
    { tag: ['@ui', '@quotes', '@resilience'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await page.clock.install();
      const quoted = page.waitForResponse(r => isQuotePost(r.request()) && r.ok());
      const posts = idempotencyKeysOf(page, isTransferPost);
      await send.reachReviewAndPay(TO_PH_BANK);
      const reviewed = ((await (await quoted).json()) as { id: string }).id;

      await page.clock.fastForward(PRICING_POLICY.quoteTtlMs + JUST_PAST_MS);
      await expect(send.alert()).toHaveText(QUOTE_EXPIRED);
      await expect(send.review.confirmButton(), 'no paying at the expired quote').toBeHidden();
      expect(posts, 'nothing was sent').toEqual([]);

      await send.review.requote();
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);
      expect((await onlyTransfer(customer)).quoteId, 'paid at the new quote, not the expired one').not.toBe(reviewed);
    },
  );

  test(
    'reload, back and forward after paying send no second payment: the account has one transfer, charged once',
    { tag: ['@ui', '@money', '@resilience'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      const posts = idempotencyKeysOf(page, isTransferPost);
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText(HEADLINES.onItsWay);

      await page.reload();
      await expect(send.amount.continueButton(), 'the reloaded page starts a new send').toBeVisible();
      await page.goBack();
      await page.goForward();
      await expect(send.amount.continueButton()).toBeVisible();
      await expect(page.getByRole('main'), 'no page shows a second payment').not.toContainText(HEADLINES.onItsWay);

      expect(posts, 'one payment request in all').toHaveLength(1);
      await onlyTransfer(customer);
      expect((await customer.balances.available('USD')).format(), 'charged once').toBe(OPENING_USD.minus(usd100.debit).format());
    },
  );
});
