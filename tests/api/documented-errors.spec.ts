import { test, expect } from '@tideway/fixtures';
import {
  API_PATHS,
  CARD_FEE_EXAMPLE_BPS,
  DECLINES,
  DEFAULT_RAIL_KEY,
  DEFAULT_SEND,
  DEFECTS,
  ERROR,
  ID_PREFIX,
  JUST_PAST_MS,
  PAYOUT_EVENTS,
  PRICING_POLICY,
  REFERENCE_MAX_LENGTH,
  THREE_DS,
  ensureCard,
  ensureRecipient,
  expectNoFinancialChange,
  knownDefect,
  money,
  prepare,
  problemOf,
  rail,
  snapshot,
  startTransfer,
  uniqueId,
  type ApiResponse,
  type FundingMethod,
  type SendRequest,
  type TidewayApi,
  type TidewayCustomer,
} from '@tideway/testkit';

// Risk: a client app maps the documented error codes to what the customer sees and does next. A documented code that
// is never triggered can silently change or disappear; an undocumented one leaves the client guessing. Every row here
// triggers one documented (operation, status, code) the way a real client would, and proves nothing moved.

/** Codes named in a contract response description: the snake_case words ("quote_expired, insufficient_funds, ..."). */
const codesIn = (description: string): string[] => [...new Set(description.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])].sort();
const documentedDescription = (doc: any, path: string, method: string, status: number): string => doc.paths[path][method].responses[String(status)].description;

/** A funding method no product publishes: test data for "unknown funding method" (contract: TransferInput.fundingMethod enum). */
const UNKNOWN_FUNDING_METHOD = 'CRYPTO';
/** A currency the default (PH) recipient does not receive, from another published rail. */
const OTHER_RAIL_CURRENCY = rail('IN/BANK').currency;

// ---------------------------------------------------------------- POST /v1/transfers 422

interface TransferRefusal {
  code: string;
  why: string;
  /** Builds the send a client would make; may hand back a different customer than the fixture's. */
  arrange: (t: { tideway: TidewayApi; customer: TidewayCustomer }) => Promise<{ c: TidewayCustomer; req: SendRequest }>;
}

const TRANSFER_422: TransferRefusal[] = [
  {
    code: ERROR.quoteExpired,
    why: 'the quote is past its guarantee',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      await customer.sandbox.advanceClock(PRICING_POLICY.quoteTtlMs + JUST_PAST_MS);
      return { c: customer, req: { quote, recipientId: recipient.id } };
    },
  },
  {
    code: ERROR.insufficientFunds,
    why: 'the balance cannot cover the total',
    arrange: async ({ tideway }) => {
      const empty = await tideway.newCustomer({ balances: [] });
      const { quote, recipient } = await prepare(empty);
      return { c: empty, req: { quote, recipientId: recipient.id } };
    },
  },
  {
    code: ERROR.currencyMismatch,
    why: 'the quote is for a currency the recipient does not receive',
    arrange: async ({ customer }) => {
      const recipient = await ensureRecipient(customer, DEFAULT_RAIL_KEY);
      const quote = await customer.quotes.create(money(DEFAULT_SEND.amount, DEFAULT_SEND.currency), OTHER_RAIL_CURRENCY);
      return { c: customer, req: { quote, recipientId: recipient.id } };
    },
  },
  {
    code: ERROR.requoteRequired,
    why: 'the card fee changed after quoting',
    arrange: async ({ customer }) => {
      const { quote, recipient, paymentMethodId } = await prepare(customer, { funding: 'CARD' });
      (await customer.sandbox.settings({ fundingFeeBps: { CARD: CARD_FEE_EXAMPLE_BPS } })).expect(200, 'card fee changes');
      return { c: customer, req: { quote, recipientId: recipient.id, funding: 'CARD', paymentMethodId } };
    },
  },
  {
    code: ERROR.invalidFundingMethod,
    why: 'it pays by card without naming a card',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer, { funding: 'CARD' });
      // fundingMethod is named explicitly: a body with neither fundingMethod nor paymentMethodId is a balance payment.
      const funding: FundingMethod = 'CARD';
      return { c: customer, req: { quote, recipientId: recipient.id, extra: { fundingMethod: funding } } };
    },
  },
  {
    code: ERROR.invalidFundingMethod,
    why: 'it pays from the balance but also names a card',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      const paymentMethodId = await ensureCard(customer, 'approved');
      return { c: customer, req: { quote, recipientId: recipient.id, funding: 'BALANCE', paymentMethodId } };
    },
  },
  {
    code: ERROR.invalidFundingMethod,
    why: 'it names a funding method the product does not offer',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      return { c: customer, req: { quote, recipientId: recipient.id, extra: { fundingMethod: UNKNOWN_FUNDING_METHOD } } };
    },
  },
  {
    code: ERROR.invalidReference,
    why: 'the reference is longer than allowed',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      return { c: customer, req: { quote, recipientId: recipient.id, reference: 'x'.repeat(REFERENCE_MAX_LENGTH + 1) } };
    },
  },
  {
    code: ERROR.unexpectedField,
    why: 'the client tries to set its own fee',
    arrange: async ({ customer }) => {
      const { quote, recipient } = await prepare(customer);
      return { c: customer, req: { quote, recipientId: recipient.id, extra: { fee: '0' } } };
    },
  },
];

test.describe('POST /v1/transfers: every documented 422', () => {
  test('the table below triggers exactly the 422 codes the contract documents for sending money', { tag: ['@contract'] }, async ({ contract }) => {
    const documented = codesIn(documentedDescription(contract.doc, API_PATHS.transfers, 'post', 422));
    expect([...new Set(TRANSFER_422.map(r => r.code))].sort(), 'a code was added to or removed from the contract: add or remove its row').toEqual(documented);
  });

  for (const row of TRANSFER_422) {
    test(`a transfer is refused as ${row.code} when ${row.why}, and nothing moves`, { tag: ['@money'] }, async ({ tideway, customer }) => {
      const { c, req } = await row.arrange({ tideway, customer });
      const before = await snapshot(c);
      const r = await c.transfers.sendRaw(req);
      expect([r.status, problemOf(r).error]).toEqual([422, row.code]);
      await expectNoFinancialChange(c, before, `sending when ${row.why}`);
      expect(await c.transfers.list(), 'a refused send creates no transfer').toEqual([]);
    });
  }

  test(
    'TW-130: a transfer whose amount differs from its quote is refused with a documented code',
    { tag: ['@money', '@contract', '@known-defect', DEFECTS.tag('TW-130')] },
    async ({ customer, contract }) => {
      const { quote, recipient } = await prepare(customer);
      const before = await snapshot(customer);
      // A client mistake: it sends the quote's total (amount plus fee) where the send amount belongs.
      const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id, extra: { sourceAmount: quote.sourceDebit } });
      expect(r.status, 'an amount that differs from the quote is refused').toBe(422);
      await expectNoFinancialChange(customer, before, 'sending an amount that differs from the quote');
      expect(await customer.transfers.list()).toEqual([]);
      const documented = codesIn(documentedDescription(contract.doc, API_PATHS.transfers, 'post', 422));
      await knownDefect('TW-130', /not a documented 422 code/, async () => {
        expect(documented, `${problemOf(r).error} is not a documented 422 code for POST ${API_PATHS.transfers}`).toContain(problemOf(r).error);
      });
    },
  );
});

// ---------------------------------------------------------------- 402: the decline codes the contract names

test('the card decline codes the contract documents are exactly the ones the decline tests cover', { tag: ['@contract', '@cards'] }, async ({ contract }) => {
  const documented = codesIn(documentedDescription(contract.doc, API_PATHS.transfers, 'post', 402)).filter(c => c !== ERROR.cardDeclined);
  expect(DECLINES.map(d => d.outcome).sort(), 'tests/api/cards.spec.ts runs one decline test per DECLINES row').toEqual(documented);
});

// ---------------------------------------------------------------- 404: not found, or not yours

interface Owned {
  transferId: string;
  quote: { id: string; sourceAmount: string };
  recipientId: string;
  cardId: string;
}

/** Everything the owner has that another account might reach for: a transfer, an unused quote, a recipient, a card. */
async function ownedBy(c: TidewayCustomer): Promise<Owned> {
  const { transfer, recipient } = await startTransfer(c);
  const quote = await c.quotes.create(money(DEFAULT_SEND.amount, DEFAULT_SEND.currency), recipient.currency);
  const cardId = await ensureCard(c, 'approved');
  return { transferId: transfer.id, quote, recipientId: recipient.id, cardId };
}

/** What the owner can see that a stranger's request must not change. */
async function holdings(c: TidewayCustomer, o: Owned) {
  return {
    quote: (await c.quotes.get(o.quote.id)).status,
    recipients: (await c.recipients.list()).map(r => r.id),
    cards: (await c.cards.list()).map(p => p.id),
  };
}

const NOT_YOURS: [operation: string, code: string, act: (stranger: TidewayCustomer, o: Owned) => Promise<ApiResponse<unknown>>][] = [
  ['GET /v1/transfers/{id}', ERROR.transferNotFound, (s, o) => s.transfers.getRaw(o.transferId)],
  ['POST /v1/transfers/{id}/authenticate', ERROR.transferNotFound, (s, o) => s.transfers.authenticateRaw(o.transferId, THREE_DS.code)],
  ['POST /v1/transfers/{id}/cancel', ERROR.transferNotFound, (s, o) => s.transfers.cancelRaw(o.transferId)],
  ['POST /v1/transfers/{id}/investigation', ERROR.transferNotFound, (s, o) => s.transfers.investigateRaw(o.transferId)],
  ['GET /v1/fx/quotes/{id}', ERROR.quoteNotFound, (s, o) => s.quotes.getRaw(o.quote.id)],
  [
    'POST /v1/transfers',
    ERROR.quoteNotFound,
    async (s, o) => s.transfers.sendRaw({ quote: o.quote, recipientId: (await ensureRecipient(s, DEFAULT_RAIL_KEY)).id }),
  ],
  ['DELETE /v1/recipients/{id}', ERROR.recipientNotFound, (s, o) => s.recipients.deleteRaw(o.recipientId)],
  ['DELETE /v1/payment-methods/{id}', ERROR.paymentMethodNotFound, (s, o) => s.cards.deleteRaw(o.cardId)],
];

test.describe('404: another account cannot reach what is not theirs', () => {
  for (const [operation, code, act] of NOT_YOURS) {
    test(
      `${operation} on another account's resource is 404 ${code}, and nothing of the owner's changes`,
      { tag: ['@security'] },
      async ({ tideway, customer }) => {
        const owned = await ownedBy(customer);
        const stranger = await tideway.newCustomer();
        const before = { money: await snapshot(customer, [owned.transferId]), holdings: await holdings(customer, owned) };
        const r = await act(stranger, owned);
        expect([r.status, problemOf(r).error]).toEqual([404, code]);
        await expectNoFinancialChange(customer, before.money, `${operation} by another account`, [owned.transferId]);
        expect(await holdings(customer, owned), "the owner's quote, recipients and cards are untouched").toEqual(before.holdings);
        expect(await stranger.transfers.list(), 'the stranger gains no transfer').toEqual([]);
      },
    );
  }

  test(
    'a well-signed partner event for a payout that does not exist is 404 payout_not_found, and no transfer moves',
    { tag: ['@webhook'] },
    async ({ customer, partner }) => {
      const { transfer } = await startTransfer(customer);
      const before = await snapshot(customer, [transfer.id]);
      const r = await partner.deliver({ payoutId: uniqueId(ID_PREFIX.payout), type: PAYOUT_EVENTS.completed });
      expect([r.status, problemOf(r).error]).toEqual([404, ERROR.payoutNotFound]);
      await expectNoFinancialChange(customer, before, 'a partner event for an unknown payout', [transfer.id]);
    },
  );
});

// ---------------------------------------------------------------- 403: another account

const OTHER_ACCOUNT: [operation: string, act: (stranger: TidewayCustomer, ownerAccountId: string) => Promise<ApiResponse<unknown>>][] = [
  ['GET /v1/accounts/{id}/balances', (s, id) => s.balances.ofAccountRaw(id)],
  ['GET /v1/accounts/{id}/balances/{currency}', (s, id) => s.balances.ofAccountRaw(id, DEFAULT_SEND.currency)],
  [
    'POST /v1/fx/conversions',
    async (s, id) => {
      const quote = await s.quotes.create(money(DEFAULT_SEND.amount, DEFAULT_SEND.currency), rail(DEFAULT_RAIL_KEY).currency);
      return s.conversions.createRaw({ quoteId: quote.id, sourceAmount: quote.sourceAmount, accountId: id });
    },
  ],
];

test.describe('403: one account acting on another', () => {
  for (const [operation, act] of OTHER_ACCOUNT) {
    test(`${operation} naming another account is 403 forbidden, and neither account's money moves`, { tag: ['@security'] }, async ({ tideway, customer }) => {
      const stranger = await tideway.newCustomer();
      const before = { owner: await snapshot(customer), stranger: await snapshot(stranger) };
      const r = await act(stranger, customer.accountId);
      expect([r.status, problemOf(r).error]).toEqual([403, ERROR.forbidden]);
      await expectNoFinancialChange(customer, before.owner, `${operation} by another account`);
      await expectNoFinancialChange(stranger, before.stranger, `${operation} naming another account`);
    });
  }
});
