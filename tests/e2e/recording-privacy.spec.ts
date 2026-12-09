import { test, expect } from '@tideway/fixtures/ui.fixture';
import { RECORDING_BLUR, journey } from '@tideway/testkit';

// Risk: a test video, published with the report, shows a typed card number or a raw API request carrying a token.
// Redaction cannot clean pixels, so the fixtures blur those regions on screen from the first paint; this proves it on
// the real page, for every region the failure screenshots mask too.

test('card fields and the developer tools are blurred on screen, so a test video never shows card data', { tag: ['@ui', '@cards'] }, async ({ app }) => {
  const { ui } = app;
  await ui.send.reachReviewAndPay(journey());
  await ui.send.card.open();
  await ui.dev.open();
  for (const region of ui.sensitive()) await expect(region).toHaveCSS('filter', RECORDING_BLUR);
});
