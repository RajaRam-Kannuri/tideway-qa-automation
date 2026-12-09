import { test, expect } from '@tideway/fixtures';
import { AppPage, SETTINGS, STANDALONE_SETTLE_TIMEOUT_MS, expectedDefaultQuote, journey } from '@tideway/testkit';

// The single-file build is handed to us as an artifact (STANDALONE_PAGE). It must work with no server and no network.
// A small smoke only: the money rules are tested in depth through the API; what can break here is packaging and wiring.
// This project exists only when STANDALONE_PAGE is set (playwright.config.ts).

const PAGE = SETTINGS.standalonePage ?? '';
const TO_PH_BANK = journey();
const usd100 = expectedDefaultQuote();

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, r => r.abort()); // proves it works offline: no fonts, CDNs or remote APIs
  await page.goto(PAGE);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});

test(
  'the standalone page loads offline, says the API runs inside the page, and quotes the published price',
  { tag: ['@standalone', '@smoke'] },
  async ({ page }) => {
    const ui = new AppPage(page);
    await ui.send.amount.enter(TO_PH_BANK.amount, TO_PH_BANK.corridor);
    await expect(ui.send.amount.recipientGetsPreview()).toHaveText(usd100.target.format());
    await expect(ui.send.valueOf('Total you pay')).toHaveText(usd100.debit.format());
    await ui.dev.open('Test controls');
    await expect(page.getByText('The simulated API runs inside this page.', { exact: false })).toBeVisible();
  },
);

test('a balance transfer completes inside the page and is delivered', { tag: ['@standalone'] }, async ({ page }) => {
  const ui = new AppPage(page);
  await ui.send.reachReviewAndPay(TO_PH_BANK);
  await ui.send.review.confirm();
  await expect(ui.send.status.headline()).toHaveText('Your transfer is on its way');
  await expect(ui.send.status.headline(), 'the in-page partner answers after its delay').toHaveText('Delivered', { timeout: STANDALONE_SETTLE_TIMEOUT_MS });
});
