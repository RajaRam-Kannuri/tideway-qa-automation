import type { Page } from '@playwright/test';
import { attachMaskedScreenshot } from '../lib/screenshot';
import { test as apiTest, expect } from './api.fixture';
import type { TidewayCustomer } from '../helpers/api/tideway.api';
import { AppPage } from '../pages/AppPage';
import { API_PATHS } from '../utils/constants/protocol';
import { DEFAULT_ACCOUNT_SETTINGS } from '../utils/constants/lifecycle';

/** Third-party hosts the page asks for (web fonts). Blocked so a journey runs the same offline and never waits on the internet. */
const BLOCKED_THIRD_PARTY_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

/**
 * Browser fixtures, layered on the API fixtures so a journey can use the product API and environment controls too.
 *   app.page      the customer page, loaded and ready
 *   app.ui        the page as page objects: app.ui.send, app.ui.balances, app.ui.activity, app.ui.nav
 *   app.customer  the account the PAGE created for itself, attached by reading its token from the network,
 *                 so the test can drive time, rates and the partner for exactly that account
 * Third-party requests (web fonts) are blocked: the journey must not depend on the internet.
 * On failure, a full-page screenshot is attached with card fields and the developer tools masked.
 */
export interface App {
  page: Page;
  ui: AppPage;
  customer: TidewayCustomer;
}

export const test = apiTest.extend<{ app: App }>({
  app: async ({ page, tideway }, use, testInfo) => {
    await page.route(BLOCKED_THIRD_PARTY_HOSTS, r => r.abort());
    const account = page.waitForResponse(r => r.url().endsWith(API_PATHS.sandboxAccounts) && r.request().method() === 'POST');
    const ui = await new AppPage(page).open();
    const { accountId, token } = (await (await account).json()) as { accountId: string; token: string };
    const customer = tideway.attach(accountId, token);
    // The page's own account starts with the product default (the sandbox partner answers after 2.5 s). Journeys play
    // the partner themselves, so switch that off; otherwise the test races the sandbox.
    (await customer.sandbox.settings(DEFAULT_ACCOUNT_SETTINGS)).expect(200, 'setup: the partner answers only when the journey says so');
    await use({ page, ui, customer });
    if (testInfo.status !== testInfo.expectedStatus) await attachMaskedScreenshot(page, testInfo, ui.sensitive());
  },
});

export { expect };
