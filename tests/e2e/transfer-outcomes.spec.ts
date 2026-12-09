import { test, expect } from '@tideway/fixtures/ui.fixture';
import {
  ASYNC_SETTLE_TIMEOUT_MS,
  FAILURE_REASONS,
  HOUR,
  PAGE_OPENING_BALANCES,
  escapeRegExp,
  expectedDefaultQuote,
  isTransferPost,
  journey,
  onlyTransfer,
  transferEntity,
} from '@tideway/testkit';

// What the customer sees when a transfer does not simply go through: a failed payout and its refund, a partner that
// stays silent, a bank transfer that has to arrive first, a compliance hold the customer cancels, and the receipt's
// consumer information. The sandbox and the partner are driven through the API; the page must notice on its own.

const TO_PH_BANK = journey();
const usd100 = expectedDefaultQuote();
const OPENING_USD = PAGE_OPENING_BALANCES.USD;
const paid = usd100.debit.format();

const containing = (text: string) => new RegExp(escapeRegExp(text));

test.describe('transfer outcomes in the browser', () => {
  test(
    'a failed payout: the page says so plainly, shows the full refund to the balance, and the balance is restored',
    { tag: ['@ui', '@refund'] },
    async ({ app, partner, evidence }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      const t = await onlyTransfer(customer);

      (await partner.failed(t.payoutId!, FAILURE_REASONS.recipientAccountClosed)).expect(200, 'partner reports the account closed');
      await expect(send.status.headline(), 'the page notices the failure on its own').toHaveText('This transfer could not be delivered', {
        timeout: ASYNC_SETTLE_TIMEOUT_MS,
      });
      await expect(page.getByText(`We've refunded ${paid} to your Tideway balance, because the recipient account is closed.`)).toBeVisible();
      await expect(send.status.timeline().getByRole('listitem')).toHaveText([
        /Payment taken/,
        /Converted/,
        /Sent to our payout partner/,
        /Delivery failed: the recipient account is closed/,
        containing(`Refunded ${paid} to your Tideway balance`),
      ]);
      await expect(send.valueOf('Refunded', send.status.receipt())).toHaveText(`${paid} to your Tideway balance`);
      evidence.track(transferEntity(await customer.transfers.get(t.id)));
      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'refund includes the fee: back to the opening 1,000.00').toHaveText(OPENING_USD.format());
      await ui.open('Activity');
      await expect(ui.activity.entryFor(TO_PH_BANK.recipient)).toContainText('Refunded');
    },
  );

  test(
    'a silent partner: the page keeps saying "on its way", says plainly when it is late, offers one trace, then updates itself on delivery',
    { tag: ['@ui', '@lifecycle'] },
    async ({ app, partner }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.review.confirm();
      await expect(send.status.headline(), 'no false "Delivered" and no false "Failed"').toHaveText('Your transfer is on its way');
      await expect(send.status.currentStep()).toHaveText(/Waiting for delivery confirmation/);
      const t = await onlyTransfer(customer);

      await customer.sandbox.advanceClock(50 * HOUR); // well past the expected arrival
      await expect(send.status.headline(), 'the page notices the delay on its own').toHaveText('This transfer is taking longer than expected', {
        timeout: ASYNC_SETTLE_TIMEOUT_MS,
      });
      await expect(send.status.summary()).toContainText('Your money has not been sent twice, and it has not been refunded');
      await expect(page.getByText(/^Support: \[Support phone number\]/).filter({ visible: true }), 'placeholder, set per jurisdiction').toBeVisible();
      await send.status.traceButton().click();
      await expect(page.getByText(/Case reference case_\w+/)).toBeVisible();
      await expect(send.status.traceButton(), 'one trace per transfer').toHaveCount(0);
      const traced = await customer.transfers.get(t.id);
      expect([traced.status, traced.refundedAmount], 'a trace neither resends nor refunds').toEqual(['SENT_TO_PARTNER', undefined]);

      (await partner.completed(t.payoutId!)).expect(200, 'the partner finally confirms delivery');
      await expect(send.status.headline(), 'the page notices the delivery on its own').toHaveText('Delivered', { timeout: ASYNC_SETTLE_TIMEOUT_MS });
    },
  );

  test(
    'paying by bank transfer: instructions first and nothing taken, then the money arrives and the transfer is delivered',
    { tag: ['@ui', '@lifecycle'] },
    async ({ app, partner }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      (await customer.sandbox.settings({ fundingMode: 'manual' })).expect(200, "setup: the sender's bank sends nothing until the test says so");
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.review.choosePayOption(/^Bank transfer/);
      await expect(send.review.submitButton()).toHaveText('Confirm transfer');
      await expect(send.valueOf('Expected to arrive')).toHaveText('Usually within 1 business day, after we receive your bank transfer');
      const posted = page.waitForRequest(isTransferPost);
      await send.review.submitButton().click();
      expect((await posted).postDataJSON().fundingMethod).toBe('BANK_TRANSFER');

      await expect(send.status.headline()).toHaveText('Waiting for your bank transfer');
      const t = await onlyTransfer(customer);
      await expect(send.valueOf('Amount to send')).toHaveText(paid);
      await expect(send.valueOf('Payment reference')).toHaveText(String(t.nextAction?.reference));
      await expect(send.valueOf('Total to pay', send.status.receipt()), 'not "paid": nothing has been taken').toHaveText(paid);
      expect((await customer.balances.available('USD')).format(), 'nothing is taken from the balance').toBe(OPENING_USD.format());

      (await customer.sandbox.simulate(t.id, 'funds_received')).expect(200, "the sender's bank delivers the money");
      await expect(send.status.headline(), 'the page notices the money arrived').toHaveText('Your transfer is on its way', {
        timeout: ASYNC_SETTLE_TIMEOUT_MS,
      });
      const sent = await customer.transfers.get(t.id);
      (await partner.completed(sent.payoutId!)).expect(200, 'partner confirms delivery');
      await expect(send.status.headline()).toHaveText('Delivered', { timeout: ASYNC_SETTLE_TIMEOUT_MS });
      await expect(send.status.timeline().getByRole('listitem')).toHaveText([
        /Waiting for your bank transfer/,
        /Bank transfer received/,
        /Payment taken from your bank transfer/,
        /Converted to PHP/,
        /Sent to our payout partner/,
        /Delivered to recipient/,
      ]);
      await expect(send.valueOf('Paid with', send.status.receipt())).toHaveText('Bank transfer');
    },
  );

  test(
    'a transfer held for checks explains itself, can be cancelled, and the refund is shown consistently',
    { tag: ['@ui', '@lifecycle', '@refund'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      (await customer.sandbox.settings({ reviewMode: 'always' })).expect(200, 'setup: every transfer is held for review');
      await send.reachReviewAndPay(TO_PH_BANK);
      await send.review.confirm();

      await expect(send.status.headline()).toHaveText("We're carrying out additional checks");
      await expect(send.status.currentStep()).toHaveText(/Checks in progress/);
      await expect(page.getByText(`You will be refunded ${paid} to your Tideway balance.`)).toBeVisible();
      await send.status.cancelButton().click();

      await expect(send.status.headline()).toHaveText('Transfer cancelled and refunded');
      await expect(send.status.timeline().getByRole('listitem')).toHaveText([
        /Payment taken from your Tideway balance/,
        /Converted/,
        /Held for additional checks/,
        /You cancelled this transfer/,
        containing(`Refunded ${paid} to your Tideway balance`),
      ]);
      await expect(send.status.cancelButton(), 'a refunded transfer cannot be cancelled again').toHaveCount(0);
      await ui.open('Balances');
      await expect(ui.balances.balance('USD')).toHaveText(OPENING_USD.format());
    },
  );

  test(
    'the receipt carries availability, fees, cancellation, refund and support information, marked as demo wording',
    { tag: ['@ui', '@receipt'] },
    async ({ app, partner }) => {
      const { ui, page, customer } = app;
      const send = ui.send;
      await expect(ui.notice()).toContainText('not a licensed bank or money transfer service');
      await expect(page.getByText('Demo corridor · test data', { exact: true })).toBeVisible();
      await send.reachReviewAndPay(TO_PH_BANK);
      await expect(page.getByText(/you can cancel free of charge until the transfer is sent to our payout partner/)).toBeVisible();
      await send.review.confirm();
      await expect(send.status.headline()).toHaveText('Your transfer is on its way');
      (await partner.completed((await onlyTransfer(customer)).payoutId!)).expect(200, 'partner confirms delivery');
      await expect(send.status.headline()).toHaveText('Delivered', { timeout: ASYNC_SETTLE_TIMEOUT_MS });

      await expect(send.valueOf('Expected availability', send.status.receipt())).toHaveText('Usually within 1 business day');
      await expect(send.valueOf('Payment method fee', send.status.receipt())).toHaveText(usd100.fundingFee.format());
      const rights = await send.status.openRights();
      for (const text of [
        'Demo policy: if the payout fails',
        '[Placeholder] Your rights if something goes wrong',
        '[Support email address]',
        '[Placeholder] Provider legal name',
        'Text in [brackets] is a placeholder',
      ]) {
        await expect(rights).toContainText(text);
      }
      await expect(page.getByText('Simulated transfer. No money has moved.')).toBeVisible();
    },
  );
});
