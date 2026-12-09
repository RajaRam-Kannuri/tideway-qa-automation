import { test, expect } from '@tideway/fixtures/ui.fixture';
import {
  API_PATHS,
  ASYNC_SETTLE_TIMEOUT_MS,
  CARDS,
  DEFAULT_SEND,
  JUST_PAST_MS,
  PAGE_OPENING_BALANCES,
  PRICING_POLICY,
  TEST_REFERENCE,
  THREE_DS,
  expectedDefaultQuote,
  expectedQuote,
  groupCardNumber,
  isTransferPost,
  journey,
  money,
  onlyTransfer,
  rail,
  transferEntity,
} from '@tideway/testkit';

// Sending money in the browser: only what needs a browser to verify. The totals the customer sees before paying, the
// requests the page itself makes, what it says when something is wrong, the receipt and the activity list. Amounts are
// checked against the independent oracle and against what the API says happened. The page funds its own account
// with 1,000.00 USD, and the partner answers only when the test says so (ui fixture).

const TO_PH_BANK = journey();
const PH_BANK = TO_PH_BANK.rail;
const TO_INDIA = journey({ rail: rail('IN/BANK') });
const usd100 = expectedDefaultQuote(); // 5,643.21 PHP for 100.50 USD
const OPENING_USD = PAGE_OPENING_BALANCES.USD;
/** A recipient in India, typed by hand on the recipient step (not the factory's default name). */
const INDIA_RECIPIENT = 'Asha Rao';

test.describe('sending money in the browser', () => {
  test(
    'a delivered transfer: the exact total is shown before paying, the page sends only IDs and the quoted amount, and receipt, activity and balance agree',
    { tag: ['@ui', '@smoke', '@money'] },
    async ({ app, partner, evidence }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.amount.enter(TO_PH_BANK.amount, TO_PH_BANK.corridor);
      await expect(send.amount.recipientGetsPreview()).toHaveText(usd100.target.format());
      await expect(send.valueOf('Transfer fee')).toHaveText(usd100.transferFee.format());
      await expect(send.valueOf('Total you pay')).toHaveText(usd100.debit.format());
      await send.amount.continue();

      await send.recipient.add(TO_PH_BANK.recipient, PH_BANK);
      await expect(send.valueOf('Account')).toHaveText(PH_BANK.masked);
      await send.recipient.confirmDetails();
      await expect(send.valueOf('You send')).toHaveText(usd100.source.format());
      await expect(send.valueOf('Recipient gets')).toHaveText(usd100.target.format());
      await expect(send.valueOf('Total you pay')).toHaveText(usd100.debit.format());
      await send.review.setReference(TEST_REFERENCE);
      const posted = page.waitForRequest(isTransferPost);
      await send.review.confirm();

      const request = await posted;
      expect(Object.keys(request.postDataJSON()).sort(), 'the page sends IDs and the quoted amount only: the server decides rate, fee and total').toEqual([
        'quoteId',
        'recipientId',
        'reference',
        'sourceAmount',
      ]);
      expect(request.headers()['idempotency-key'], 'every payment carries an idempotency key').toBeTruthy();
      await expect(send.status.headline(), 'accepted is not delivered: the page says "on its way" first').toHaveText('Your transfer is on its way');
      await expect(send.status.summary()).toHaveText(
        `We've taken ${usd100.debit.format()} from your balance. ${TO_PH_BANK.recipient} will receive ${usd100.target.format()}.`,
      );
      const t = await onlyTransfer(customer);
      evidence.track(transferEntity(t));
      expect([t.sourceDebit, t.targetAmount], 'the API booked what the screen showed').toEqual([usd100.debit.toMinorString(), usd100.target.toMinorString()]);

      (await partner.completed(t.payoutId!)).expect(200, 'partner confirms delivery');
      await expect(send.status.headline(), 'the page notices the delivery on its own').toHaveText('Delivered', { timeout: ASYNC_SETTLE_TIMEOUT_MS });
      await expect(send.status.summary()).toHaveText(`${TO_PH_BANK.recipient} received ${usd100.target.format()}.`);
      await expect(send.status.timeline().getByRole('listitem')).toHaveText([
        /Payment taken from your Tideway balance/,
        /Converted to PHP/,
        /Sent to our payout partner/,
        /Delivered to recipient/,
      ]);
      await expect(send.valueOf('Total paid', send.status.receipt())).toHaveText(usd100.debit.format());
      await expect(send.valueOf('Recipient gets', send.status.receipt())).toHaveText(usd100.target.format());
      await expect(send.valueOf('Transfer ID', send.status.receipt())).toHaveText(t.id);
      await expect(send.valueOf('Reference', send.status.receipt())).toHaveText(TEST_REFERENCE);
      await expect(page.getByRole('main'), 'the receipt masks the account number').not.toContainText(PH_BANK.fields.accountNumber);

      await ui.open('Activity');
      await expect(ui.activity.entries()).toHaveCount(1);
      await expect(ui.activity.entryFor(TO_PH_BANK.recipient)).toContainText('Delivered');
      await ui.open('Balances');
      await expect(ui.balances.balance('USD')).toHaveText(OPENING_USD.minus(usd100.debit).format());
    },
  );

  test(
    'the quote expires on the review screen: nothing is sent at the old price, and a new quote recovers the payment',
    { tag: ['@ui', '@quotes'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);

      // The page's countdown runs on the BROWSER clock; the guarantee is enforced on the SERVER (account) clock.
      // Moving only the server clock shows that the server, not the countdown, decides.
      await customer.sandbox.advanceClock(PRICING_POLICY.quoteTtlMs + JUST_PAST_MS);
      (await customer.sandbox.setRate('USD', 'PHP', '57.0')).expect(200, 'the market moves while the quote is stale');
      await expect(page.getByText(/Rate and amounts guaranteed for \d+ seconds/).filter({ visible: true }), 'the browser countdown still runs').toBeVisible();
      await send.review.confirm();
      await expect(send.alert()).toHaveText('This quote has expired. Get a new one to continue.');
      await expect(send.review.confirmButton()).toBeHidden();
      expect(await customer.transfers.list(), 'nothing was sent at the expired price').toEqual([]);
      expect((await customer.balances.available('USD')).format(), 'nothing was taken').toBe(OPENING_USD.format());

      await send.review.requote();
      const fresh = expectedQuote(money(DEFAULT_SEND.amount, DEFAULT_SEND.currency), PH_BANK.currency, { rate: '57.0' });
      await expect(page.getByText('The rate has been updated. Check the amounts before you confirm.')).toBeVisible();
      await expect(send.valueOf('Recipient gets')).toHaveText(fresh.target.format());
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      const t = await onlyTransfer(customer);
      expect([t.rate, t.targetAmount]).toEqual(['57.0', fresh.target.toMinorString()]);
    },
  );

  test(
    'the server accepted the transfer but the answer was lost: the retry sends the same idempotency key and pays once',
    { tag: ['@ui', '@money'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      const keys: string[] = [];
      page.on('request', r => {
        if (isTransferPost(r)) keys.push(r.headers()['idempotency-key']);
      });
      let dropped = false;
      await page.route(
        url => url.pathname === API_PATHS.transfers,
        async route => {
          if (route.request().method() !== 'POST' || dropped) return route.fallback();
          dropped = true;
          await route.fetch(); // the server receives and processes it ...
          await route.abort('connectionreset'); // ... but the answer never reaches the page
        },
      );

      await send.review.confirm();
      await expect(send.alert()).toHaveText('We could not reach the server. If your payment went through you will not be charged twice: try again.');
      await send.review.confirm(); // the customer tries again
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      expect(keys, 'two attempts, one key').toHaveLength(2);
      expect(keys[1], 'the retry must reuse the key of the lost attempt').toBe(keys[0]);
      await onlyTransfer(customer);

      await ui.open('Activity');
      await expect(ui.activity.entries()).toHaveCount(1);
      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'charged once').toHaveText(OPENING_USD.minus(usd100.debit).format());
    },
  );

  test('a double click on Confirm creates one transfer', { tag: ['@ui', '@money'] }, async ({ app }) => {
    const { ui, page, customer } = app;
    const send = ui.send;
    await send.reachReviewAndPay({ ...TO_PH_BANK, amount: '25.00' });
    const posts: string[] = [];
    page.on('request', r => {
      if (isTransferPost(r)) posts.push(r.url());
    });

    await send.review.confirmButton().dblclick();

    await expect(send.status.headline()).toHaveText('Your transfer is on its way');
    expect(posts, 'one payment request').toHaveLength(1);
    await onlyTransfer(customer);
  });

  test('amount rules: too many decimals and not enough balance are stopped with a clear message', { tag: ['@ui'] }, async ({ app }) => {
    const { ui, page, customer } = app;
    const send = ui.send;
    await send.amount.type('10.005');
    await expect(send.alert()).toHaveText('USD allows 2 decimal places');
    await expect(send.amount.continueButton()).toBeDisabled();

    await send.reachReviewAndPay({ ...TO_PH_BANK, amount: '1000.00' }); // needs 1,005.00; the balance is 1,000.00 (PAGE_OPENING_BALANCES)
    const answered = page.waitForResponse(r => isTransferPost(r.request()));
    await send.review.confirm();
    expect((await answered).status()).toBe(422);
    await expect(send.alert()).toHaveText("You don't have enough balance for this transfer. Choose another way to pay or a smaller amount.");
    expect(await customer.transfers.list(), 'nothing was created').toEqual([]);
  });

  test('only recipients for the chosen country are offered, and bad or duplicate details are explained', { tag: ['@ui', '@recipients'] }, async ({ app }) => {
    const { ui, page } = app;
    const send = ui.send;
    const wallet = rail('PH/WALLET');
    const bad = wallet.invalid[0];
    await send.amount.enter('50.00', TO_PH_BANK.corridor);
    await send.amount.continue();
    await expect(page.getByText('You have no recipients in Philippines yet. Add one to continue.')).toBeVisible();
    await expect(send.recipient.continueButton()).toBeDisabled();

    await send.recipient.fillIn(TO_PH_BANK.recipient, wallet, { [bad.field]: bad.value });
    await expect(send.alert(), `explains why: ${bad.why}`).toHaveText('Wallet mobile number: +63 followed by 10 digits starting with 9.');
    await send.recipient.fillIn(TO_PH_BANK.recipient, wallet);
    await expect(send.recipient.saved(TO_PH_BANK.recipient), 'the new recipient is selected').toHaveAttribute('aria-pressed', 'true');
    await expect(send.recipient.continueButton(), 'cannot continue before confirming the details').toBeDisabled();

    await send.recipient.addAnother(); // the same wallet a second time
    await send.recipient.fillIn(TO_PH_BANK.recipient, wallet);
    await expect(send.alert()).toHaveText('You already have this recipient.');

    // A recipient in the Philippines must not be offered for a transfer to India.
    await send.recipient.back();
    await send.amount.enter('50.00', TO_INDIA.corridor);
    await send.amount.continue();
    await expect(page.getByText('You have no recipients in India yet. Add one to continue.')).toBeVisible();
    await expect(send.recipient.saved(TO_PH_BANK.recipient)).toHaveCount(0);
    await expect(send.recipient.continueButton()).toBeDisabled();
  });

  test('India by UPI: rail-specific fields, a masked confirmation, and no continuing without the tick', { tag: ['@ui', '@recipients'] }, async ({ app }) => {
    const { ui, page } = app;
    const send = ui.send;
    const bank = TO_INDIA.rail;
    const upi = rail('IN/WALLET');
    const badIfsc = bank.invalid.find(i => i.field === 'ifsc')!;
    await send.amount.enter(TO_INDIA.amount, TO_INDIA.corridor);
    await send.amount.continue();
    await expect(send.recipient.railOptions()).toHaveText(['Bank account', 'UPI ID', 'Cash pickup']);

    await send.recipient.fillIn(INDIA_RECIPIENT, bank, { ...bank.fields, ifsc: badIfsc.value });
    await expect(send.alert(), `explains why: ${badIfsc.why}`).toHaveText('IFSC code: 11 characters: 4 letters, a zero, then 6 letters or digits.');

    await send.recipient.fillIn(INDIA_RECIPIENT, upi);
    await expect(send.recipient.detailsCheck()).toHaveText(
      new RegExp(
        `Name\\s*${INDIA_RECIPIENT}\\s*Country\\s*India\\s*Receives\\s*INR by upi id\\s*Account\\s*${upi.masked}\\s*Expected to arrive\\s*Usually within minutes`,
      ),
    );
    await expect(page.getByRole('main'), 'the full UPI ID is not shown back').not.toContainText(upi.fields.upiId);
    await expect(send.recipient.continueButton()).toBeDisabled();

    await send.recipient.confirmDetails();
    await expect(send.valueOf('Paid out by')).toHaveText('UPI ID in India');
    await expect(send.valueOf('Recipient gets')).toHaveText(
      expectedQuote(money(TO_INDIA.amount, DEFAULT_SEND.currency), TO_INDIA.rail.currency).target.format(),
    );
  });

  test(
    'every form control has an accessible name, the current step is announced, and test fixtures stay out of the customer screens',
    { tag: ['@ui', '@a11y'] },
    async ({ app }) => {
      const { ui, page } = app;
      const send = ui.send;
      const main = page.getByRole('main');
      const controls = main.getByRole('textbox').or(main.getByRole('combobox')).or(main.getByRole('checkbox'));
      const expectEveryControlNamed = async (where: string) => {
        for (const control of await controls.all()) await expect(control, `${where}: every form control needs an accessible name`).toHaveAccessibleName(/\S/);
      };

      await expect(send.progressStep('Amount')).toHaveAttribute('aria-current', 'step');
      await expectEveryControlNamed('amount step');
      await send.amount.continue();
      await expect(send.progressStep('Recipient')).toHaveAttribute('aria-current', 'step');
      await expectEveryControlNamed('recipient step');
      await send.recipient.add(TO_PH_BANK.recipient, PH_BANK);
      await send.recipient.confirmDetails();
      await expect(send.progressStep('Review and pay')).toHaveAttribute('aria-current', 'step');
      await send.card.open();
      await expectEveryControlNamed('review step with the card form open');

      // The verification code and the test card numbers are fixtures: they appear in Developer tools only.
      const fixtures = new RegExp([THREE_DS.code, ...CARDS.map(c => groupCardNumber(c.number).slice(0, 9))].join('|'));
      await expect(main).not.toContainText(fixtures, { useInnerText: true });
      await ui.dev.open('Test data');
      await expect(ui.dev.root.getByText(`Test verification code: ${THREE_DS.code}`)).toBeVisible();
      await expect(ui.dev.testCards()).toHaveCount(CARDS.length);
    },
  );
});
