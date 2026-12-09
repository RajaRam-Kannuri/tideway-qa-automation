import type { Locator, Page, TestInfo } from '@playwright/test';

/** Attaches a full-page screenshot with sensitive regions blacked out. Use from a fixture's teardown on failure. */
export async function attachMaskedScreenshot(page: Page, testInfo: TestInfo, mask: Locator[], name = 'failure-screenshot.png'): Promise<void> {
  if (page.isClosed()) return;
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true, mask }), contentType: 'image/png' });
}
