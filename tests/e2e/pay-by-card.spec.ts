import { test, expect } from '@tideway/fixtures/ui.fixture';
import {
  API_PATHS,
  ASYNC_SETTLE_TIMEOUT_MS,
  AUTH_FLOW,
  AUTH_RESULT,
  CARD_DEFAULTS,
  FAILURE_REASONS,
  INVALID_CARDS,
  PAGE_OPENING_BALANCES,
  THREE_DS,
  VALID_EXPIRY_TEXT,
  card,
  escapeRegExp,
  expectedDefaultQuote,
  groupCardNumber,
  isCardSavePost,
  isTransferPost,
  journey,
  last4,
  onlyTransfer,
  type CardBrand,
  type Transfer,
} from '@tideway/testkit';

// Paying by card in the browser: the card is turned into a token before any payment, the transfer request carries
// the token and never the card number, declines and the bank's 3-D Secure challenge are explained, and a failed
// payout is refunded to the card. Only the sandbox's published test cards are used.

const TO_PH_BANK = journey();
const usd100 = expectedDefaultQuote();
const OPENING_USD = PAGE_OPENING_BALANCES.USD;
const VISA = card('approved', 'VISA');
const CHALLENGE = card('three_d_secure');
const LOW_FUNDS = card('insufficient_funds');
const { cvc, holderName: holder } = CARD_DEFAULTS;
const withCard = (number: string, expiry = VALID_EXPIRY_TEXT) => ({ number, expiry, cvc, holder });

/** How the page names a saved card: brand and last four digits, "Visa •••• 4242". UI copy (only Visa cards are used here). */
const BRAND_NAMES: Partial<Record<CardBrand, string>> = { VISA: 'Visa' };
const shown = (c: { number: string; brand: CardBrand }) => `${BRAND_NAMES[c.brand]} •••• ${last4(c.number)}`;
const shownAs = (c: { number: string; brand: CardBrand }) => new RegExp(escapeRegExp(shown(c)));
/** "That code is not right. 2 attempts left." for each wrong code but the last. */
const attemptsLeft = (left: number) => `${left} attempt${left === 1 ? '' : 's'} left.`;

test.describe('paying by card in the browser', () => {
  test(
    'the card is saved as a token, the payment carries the token and never the card number, and the page masks the card everywhere',
    { tag: ['@ui', '@smoke', '@cards'] },
    async ({ app }) => {
      const { ui, page } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      const saved = page.waitForResponse(r => isCardSavePost(r.request()));
      await send.card.add(withCard(VISA.number));
      const token = ((await (await saved).json()) as { id: string }).id;

      await expect(send.review.payOption(shownAs(VISA)), 'the new card is selected').toHaveAttribute('aria-pressed', 'true');
      await expect(send.card.field('Card number'), 'card details do not stay on the page').toHaveValue('');
      await expect(send.card.field('Security code'), 'card details do not stay on the page').toHaveValue('');
      const posted = page.waitForRequest(isTransferPost);
      await send.review.confirm();
      const body = (await posted).postDataJSON();
      expect(body.paymentMethodId, 'the transfer is paid with the saved card token').toBe(token);
      expect(JSON.stringify(body), 'the transfer request never carries the card number').not.toContain(VISA.number);

      await expect(send.status.summary()).toContainText(`We've charged ${usd100.debit.format()} to your ${shown(VISA)}.`);
      await expect(send.valueOf('Paid with', send.status.receipt())).toHaveText(shown(VISA));

      // The page's own network log masks the card number and the security code too.
      await ui.dev.open('Network');
      await ui.dev.call('POST', API_PATHS.cards).click();
      await expect(ui.dev.callDetail()).toContainText(`•••• •••• •••• ${last4(VISA.number)}`);
      await expect(ui.dev.callDetail()).not.toContainText(VISA.number);
      await expect(ui.dev.callDetail()).not.toContainText(`"${cvc}"`);

      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'a card payment leaves the balance alone').toHaveText(OPENING_USD.format());
      await expect(ui.balances.savedCard(shown(VISA))).toBeVisible();
    },
  );

  test(
    'a 3-D Secure challenge: a missing or wrong code is refused, the right one charges the card once, and the balance is untouched',
    { tag: ['@ui', '@cards'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.card.add(withCard(CHALLENGE.number));
      await expect(send.review.payOption(shownAs(CHALLENGE))).toHaveAttribute('aria-pressed', 'true');
      await expect(send.review.confirmButton()).toHaveText(`Confirm and pay ${usd100.debit.format()}`);
      const answered = page.waitForResponse(r => isTransferPost(r.request()));
      await send.review.confirm();
      expect(((await (await answered).json()) as Transfer).status).toBe('AWAITING_AUTHENTICATION');

      await expect(page.getByRole('heading', { name: "Verify it's you" })).toBeVisible();
      await expect(page.getByText(`payment of ${usd100.debit.format()} on your ${shown(CHALLENGE)}. Nothing has been charged yet.`)).toBeVisible();
      expect(await customer.ledger.entries(), 'nothing is booked while the challenge is open').toEqual([]);
      await send.challenge.submit('');
      await expect(send.alert()).toHaveText('Enter the 6-digit code.');
      await send.challenge.submit(THREE_DS.wrongCode);
      await expect(send.alert(), 'a missing code does not use up an attempt').toHaveText(`That code is not right. ${attemptsLeft(THREE_DS.maxAttempts - 1)}`);

      await send.challenge.submit(THREE_DS.code);
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      await expect(page.getByText(`We've charged ${usd100.debit.format()} to your ${shown(CHALLENGE)}.`)).toBeVisible();
      await expect(send.valueOf('Paid with', send.status.receipt())).toHaveText(shown(CHALLENGE));
      await expect(send.status.timeline().getByRole('listitem')).toHaveText([
        /Your bank asked for verification/,
        /Verified by your bank/,
        new RegExp(escapeRegExp(`Payment taken from your ${shown(CHALLENGE)}`)),
        /Converted to PHP/,
        /Sent to our payout partner/,
        /Waiting for delivery confirmation/,
      ]);
      const t = await onlyTransfer(customer);
      expect([t.fundingSource.type, t.authentication]).toEqual(['CARD', { flow: AUTH_FLOW.challenge, result: AUTH_RESULT.authenticated }]);
      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'a card payment leaves the balance alone').toHaveText(OPENING_USD.format());
    },
  );

  test('three wrong codes: the page says the card was not charged and nothing was sent', { tag: ['@ui', '@cards'] }, async ({ app }) => {
    const { ui, customer } = app;
    const send = ui.send;
    const wrong = THREE_DS.otherWrongCode; // not the sandbox's code
    // Every attempt but the last says how many are left: "2 attempts left.", "1 attempt left."
    const countdown = Array.from({ length: THREE_DS.maxAttempts - 1 }, (_, i) => attemptsLeft(THREE_DS.maxAttempts - 1 - i));
    await send.reachReviewAndPay(TO_PH_BANK);
    await send.card.add(withCard(CHALLENGE.number));
    await send.review.confirm();
    for (const left of countdown) {
      await send.challenge.submit(wrong);
      await expect(send.alert()).toHaveText(`That code is not right. ${left}`);
    }
    await send.challenge.submit(wrong);

    await expect(send.status.headline()).toHaveText('Payment not completed');
    await expect(send.status.summary()).toHaveText('Your bank could not verify this payment. Your card was not charged and nothing was sent.');
    expect((await onlyTransfer(customer)).status).toBe('CANCELLED');
    expect(await customer.ledger.entries(), 'nothing was booked').toEqual([]);
  });

  test(
    'a declined card: a clear message, no charge, and a second card completes the same transfer with a new idempotency key',
    { tag: ['@ui', '@cards'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.card.add(withCard(LOW_FUNDS.number));
      await expect(send.review.payOption(shownAs(LOW_FUNDS))).toHaveAttribute('aria-pressed', 'true');
      const keys: string[] = [];
      page.on('request', r => {
        if (isTransferPost(r)) keys.push(r.headers()['idempotency-key']);
      });

      const declined = page.waitForResponse(r => isTransferPost(r.request()));
      await send.review.confirm();
      const res = await declined;
      expect([res.status(), ((await res.json()) as { declineCode: string }).declineCode]).toEqual([402, LOW_FUNDS.outcome]);
      await expect(send.alert()).toHaveText('Your card has insufficient funds. You have not been charged.');
      await expect(send.review.confirmButton()).toBeEnabled();

      await send.card.add(withCard(VISA.number));
      await expect(send.review.payOption(shownAs(VISA))).toHaveAttribute('aria-pressed', 'true');
      await expect(send.alert(), 'the decline message is cleared').toHaveCount(0);
      const accepted = page.waitForResponse(r => isTransferPost(r.request()));
      await send.review.confirm();
      expect((await accepted).status()).toBe(202);
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      expect(keys, 'two payment attempts').toHaveLength(2);
      expect(keys[1], 'a new attempt with another card needs a new idempotency key').not.toBe(keys[0]);
      await onlyTransfer(customer); // the declined attempt left nothing behind
      await ui.open('Activity');
      await expect(ui.activity.entries()).toHaveCount(1);
    },
  );

  test(
    'a failed payout on a card payment is refunded to the card, and summary, timeline and receipt all say so',
    { tag: ['@ui', '@cards', '@refund'] },
    async ({ app, partner }) => {
      const { ui, customer } = app;
      const send = ui.send;
      const refunded = `${usd100.debit.format()} to your ${shown(VISA)}`;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.card.add(withCard(VISA.number));
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      const t = await onlyTransfer(customer);

      (await partner.failed(t.payoutId!, FAILURE_REASONS.recipientAccountClosed)).expect(200, 'partner reports the account closed');
      await expect(send.status.headline(), 'the page notices the failure on its own').toHaveText('This transfer could not be delivered', {
        timeout: ASYNC_SETTLE_TIMEOUT_MS,
      });
      await expect(send.status.summary()).toContainText(`We've refunded ${refunded}`);
      await expect(send.status.timeline().getByRole('listitem').last(), 'the timeline must name the destination the refund actually went to').toContainText(
        `Refunded ${refunded}`,
      );
      await expect(send.status.timeline(), 'the card was charged, so no step mentions the balance').not.toContainText('balance');
      await expect(send.valueOf('Refunded', send.status.receipt())).toHaveText(refunded);
      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'the refund goes to the card, not the balance').toHaveText(OPENING_USD.format());
    },
  );

  test('the card form explains bad details and refuses real card numbers, and saves nothing', { tag: ['@ui', '@cards'] }, async ({ app }) => {
    const { ui } = app;
    const send = ui.send;
    await send.reachReviewAndPay(TO_PH_BANK);
    await send.card.open();
    await send.card.submit(withCard(VISA.number, VALID_EXPIRY_TEXT.replace('/', '')));
    await expect(send.alert()).toHaveText('Enter the expiry as MM/YY.');
    for (const [number, expiry, message] of [
      [groupCardNumber(INVALID_CARDS.luhnFail), VALID_EXPIRY_TEXT, 'Check the card number.'],
      [groupCardNumber(INVALID_CARDS.realCard), VALID_EXPIRY_TEXT, 'This demo accepts only its test cards. Real card numbers are refused.'],
      [VISA.number, INVALID_CARDS.expiredText, 'This card has expired.'],
    ]) {
      await send.card.submit(withCard(number, expiry));
      await expect(send.alert()).toHaveText(message);
    }
    await expect(send.review.payOptions(), 'no card was saved: balance and bank transfer only').toHaveCount(2);
  });
});
