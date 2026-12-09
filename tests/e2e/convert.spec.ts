import { test, expect } from '@tideway/fixtures/ui.fixture';
import {
  API_PATHS,
  DEFAULT_RAIL_KEY,
  DEFAULT_SEND,
  PAGE_OPENING_BALANCES,
  conversionPostings,
  expectedDefaultQuote,
  expectedQuote,
  isConversionPost,
  isQuotePost,
  money,
  rail,
} from '@tideway/testkit';

// Converting between balances in the browser, while watching the requests the page itself makes: the page must send
// exact minor units, show exactly what the API quoted (which must equal the oracle), never send a conversion twice,
// and recover from a lost answer without converting twice. The page funds its own account (1,000.00 USD,
// 100,000 JPY, ...).

const OPENING = PAGE_OPENING_BALANCES;
/** The default send converted into the default rail's currency: 100.00 USD to PHP. */
const DEFAULT_TARGET = rail(DEFAULT_RAIL_KEY).currency;

const CASES: [from: string, to: string, amount: string][] = [
  ['USD', 'PHP', '100.00'],
  ['USD', 'JPY', '1.00'],
  ['USD', 'JPY', '3.00'],
  ['USD', 'KWD', '100.00'],
  ['JPY', 'USD', '10000'],
  ['EUR', 'USD', '33.33'],
];

test.describe('converting between balances in the browser', () => {
  for (const [from, to, amount] of CASES) {
    test(
      `${amount} ${from} to ${to}: the page sends minor units, and shows exactly the quote the API returned, which equals the oracle`,
      { tag: ['@ui', '@money'] },
      async ({ app }) => {
        const { ui, page } = app;
        const want = expectedQuote(money(amount, from), to);
        await ui.open('Convert');
        await ui.convert.choose(from, to, amount);
        const answered = page.waitForResponse(r => isQuotePost(r.request()));
        await ui.convert.getQuote();

        const res = await answered;
        expect(res.status()).toBe(201);
        expect(res.request().postDataJSON().sourceAmount, 'integer minor units as a string, never a float').toBe(want.source.toMinorString());
        const body = await res.json();
        expect([body.targetCredit, body.sourceDebit, body.fee.amount], 'the API quote equals the oracle').toEqual(
          [want.target, want.debit, want.totalFee].map(m => m.toMinorString()),
        );
        // The screen shows what the API returned: no client-side re-rounding.
        await expect(ui.convert.quoted('You get')).toHaveText(want.target.format());
        await expect(ui.convert.quoted('You pay')).toHaveText(want.debit.format());
        await expect(ui.convert.quoted('Fee')).toHaveText(want.totalFee.format());
      },
    );
  }

  test(
    'a conversion sends only IDs and the quoted amount, updates the balances, and the page logs every call and five ledger entries',
    { tag: ['@ui', '@money'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const want = expectedDefaultQuote();
      await ui.dev.open('Network'); // the page draws its network log only while Developer tools are open
      await ui.open('Convert');
      await ui.convert.choose(DEFAULT_SEND.currency, DEFAULT_TARGET, DEFAULT_SEND.amount);
      await ui.convert.getQuote();
      await expect(ui.convert.convertButton()).toBeEnabled();
      const posted = page.waitForRequest(isConversionPost);
      await ui.convert.convertButton().click();

      const request = await posted;
      expect(Object.keys(request.postDataJSON()).sort(), 'never a rate, fee or total').toEqual(['accountId', 'quoteId', 'sourceAmount']);
      expect(request.headers()['idempotency-key'], 'every conversion carries an idempotency key').toBeTruthy();
      await expect(ui.convert.status()).toContainText('Converted');
      for (const [method, path] of [
        ['POST', API_PATHS.quotes],
        ['POST', API_PATHS.conversions],
        ['GET', API_PATHS.ledgerEntries],
      ]) {
        await expect(ui.dev.call(method, path), `${method} ${path} is in the network log`).toBeVisible();
      }
      await ui.dev.open('Ledger');
      const postings = conversionPostings({
        accountId: customer.accountId,
        source: want.source.minor,
        fee: want.totalFee.minor,
        debit: want.debit.minor,
        sourceCurrency: want.source.currency,
        target: want.target.minor,
        targetCurrency: want.target.currency,
      });
      await expect(ui.dev.ledgerEntries(), 'five balanced postings').toHaveCount(postings.length);

      await ui.open('Balances');
      await expect(ui.balances.balance('USD')).toHaveText(OPENING.USD.minus(want.debit).format());
      await expect(ui.balances.balance('PHP')).toHaveText(want.target.format());
    },
  );

  test('reversing a conversion restores both balances exactly, once', { tag: ['@ui', '@money'] }, async ({ app }) => {
    const { ui, page } = app;
    const want = expectedQuote(money('3.00', 'USD'), 'JPY'); // 3.00 plus the 0.10 minimum fee, for 452 JPY
    await ui.open('Convert');
    await ui.convert.choose('USD', 'JPY', '3.00');
    await ui.convert.getQuote();
    await ui.convert.convertButton().click();
    await expect(ui.convert.status()).toContainText('Converted');
    await ui.open('Balances');
    await expect(ui.balances.balance('USD')).toHaveText(OPENING.USD.minus(want.debit).format());
    await expect(ui.balances.balance('JPY')).toHaveText(OPENING.JPY.plus(want.target).format());

    await ui.open('Convert');
    const reversed = page.waitForResponse(r => r.url().endsWith('/reversal'));
    await ui.convert.reverseButton().click();
    expect((await reversed).status()).toBe(201);
    await expect(ui.convert.status()).toContainText('Reversed');
    await expect(ui.convert.reverseButton(), 'a conversion is reversed once').toBeDisabled();
    await ui.open('Balances');
    await expect(ui.balances.balance('USD')).toHaveText(OPENING.USD.format());
    await expect(ui.balances.balance('JPY')).toHaveText(OPENING.JPY.format());
  });

  test("every money call carries the account's token", { tag: ['@ui', '@security'] }, async ({ app }) => {
    const { ui, page } = app;
    await ui.open('Convert');
    await ui.convert.choose('USD', 'PHP', '10.00');
    const posted = page.waitForRequest(isQuotePost);
    await ui.convert.getQuote();
    expect((await posted).headers()['authorization']).toMatch(/^Bearer tok_\w+/);
  });

  test('while a conversion is in flight, Convert stays disabled so it cannot be sent twice', { tag: ['@ui', '@money'] }, async ({ app }) => {
    const { ui, page, customer } = app;
    await ui.open('Convert');
    await ui.convert.choose('USD', 'PHP', '25.00');
    await ui.convert.getQuote();
    let sent = 0;
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => (release = resolve));
    await page.route(`**${API_PATHS.conversions}`, async route => {
      sent++;
      await held; // the API is slow: the answer waits until the test has tried to convert again
      await route.continue();
    });

    await ui.convert.convertButton().click();
    await expect(ui.convert.status()).toHaveText('Converting…');
    await expect(ui.convert.convertButton()).toBeDisabled();
    // eslint-disable-next-line playwright/no-force-option -- the point is that a click on the disabled button does nothing
    await ui.convert.convertButton().click({ force: true });
    release();
    await expect(ui.convert.status()).toContainText('Converted');
    expect(sent, 'one conversion request').toBe(1);
    expect((await customer.balances.available('USD')).format()).toBe(OPENING.USD.minus(expectedQuote(money('25.00', 'USD'), 'PHP').debit).format());
  });

  test('a double click on Convert sends one conversion', { tag: ['@ui', '@money'] }, async ({ app }) => {
    const { ui, page } = app;
    await ui.open('Convert');
    await ui.convert.choose('USD', 'PHP', '50.00');
    await ui.convert.getQuote();
    const sent: string[] = [];
    page.on('request', r => {
      if (isConversionPost(r)) sent.push(r.url());
    });

    await ui.convert.convertButton().dblclick();

    await expect(ui.convert.status()).toContainText('Converted');
    expect(sent).toHaveLength(1);
  });

  test('too many decimals are stopped on the page, with no API call', { tag: ['@ui'] }, async ({ app }) => {
    const { ui, page } = app;
    await ui.open('Convert');
    const sent: string[] = [];
    page.on('request', r => {
      if (isQuotePost(r)) sent.push(r.url());
    });

    await ui.convert.choose('USD', 'PHP', '100.005');
    await ui.convert.getQuote();

    await expect(ui.convert.status()).toHaveText('USD allows 2 decimal places');
    expect(sent).toHaveLength(0);
  });

  test('a failing quote API shows an error and keeps Convert disabled', { tag: ['@ui'] }, async ({ app }) => {
    const { ui, page } = app;
    await ui.open('Convert');
    await page.route(`**${API_PATHS.quotes}`, route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal_error"}' }));

    await ui.convert.getQuote();

    await expect(ui.convert.status()).toContainText('Could not get a quote');
    await expect(ui.convert.convertButton()).toBeDisabled();
    await expect(ui.convert.quoted('You get')).toHaveText('–');
  });

  test(
    'a lost answer on Convert does not show success, and the retry converts once under the same idempotency key',
    { tag: ['@ui', '@money'] },
    async ({ app }) => {
      const { ui, page, customer } = app;
      const want = expectedDefaultQuote();
      await ui.open('Convert');
      await ui.convert.choose(DEFAULT_SEND.currency, DEFAULT_TARGET, DEFAULT_SEND.amount);
      await ui.convert.getQuote();
      const keys: string[] = [];
      let dropped = false;
      await page.route(`**${API_PATHS.conversions}`, async route => {
        keys.push(route.request().headers()['idempotency-key']);
        if (dropped) return route.continue();
        dropped = true;
        await route.fetch(); // the server did the work ...
        await route.abort('connectionreset'); // ... but the answer was lost
      });

      await ui.convert.convertButton().click();
      await expect(ui.convert.status()).toContainText('Conversion failed');
      await ui.convert.convertButton().click(); // the customer retries
      await expect(ui.convert.status()).toContainText('Converted');

      expect(keys, 'two attempts').toHaveLength(2);
      expect(keys[1], 'same key, so the server replays instead of converting again').toBe(keys[0]);
      await ui.open('Balances');
      await expect(ui.balances.balance('USD'), 'debited once').toHaveText(OPENING.USD.minus(want.debit).format());
      expect((await customer.balances.available('USD')).format()).toBe(OPENING.USD.minus(want.debit).format());
    },
  );
});
