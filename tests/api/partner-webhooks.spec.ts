import { test, expect } from '@tideway/fixtures';
import {
  DAY,
  ERROR,
  FAILURE_REASONS,
  JUST_PAST_MS,
  MIN,
  PAYOUT_EVENTS,
  WEBHOOK_TOLERANCE_MS,
  expectNoFinancialChange,
  problemOf,
  snapshot,
  startTransfer,
} from '@tideway/testkit';

// Risk: a forged, tampered or replayed partner message moves money. The webhook is the test boundary with the
// payout partner: in a deployed environment the same tests point at the partner's sandbox signing service.

test.describe('only a correctly signed, recent partner event is accepted', () => {
  const SECURITY = ['@webhook', '@security'];
  const REPLAY = ['@webhook', '@security', '@planted:replay'];
  const FORGED: { why: string; opts: Record<string, unknown>; error: string; tags: string[] }[] = [
    { why: 'no signature', opts: { omit: 'signature' }, error: ERROR.invalidSignature, tags: SECURITY },
    { why: 'no timestamp', opts: { omit: 'timestamp' }, error: ERROR.invalidSignature, tags: SECURITY },
    { why: 'signed with another secret', opts: { secret: 'whsec_attacker' }, error: ERROR.invalidSignature, tags: SECURITY },
    {
      why: 'body changed after signing',
      opts: { tamper: (raw: string) => raw.replace(PAYOUT_EVENTS.failed, PAYOUT_EVENTS.completed) },
      error: ERROR.invalidSignature,
      tags: SECURITY,
    },
    {
      why: 'signed 6 minutes ago (captured and replayed)',
      opts: { skewMs: -(WEBHOOK_TOLERANCE_MS + MIN) },
      error: ERROR.timestampOutOfTolerance,
      tags: REPLAY,
    },
    { why: 'dated 6 minutes in the future', opts: { skewMs: WEBHOOK_TOLERANCE_MS + MIN }, error: ERROR.timestampOutOfTolerance, tags: REPLAY },
    // From the original suite: forgeries the cases above do not cover, and the edges of the 5-minute window.
    { why: 'carrying a signature that is not a signature of anything', opts: { signature: 'deadbeef' }, error: ERROR.invalidSignature, tags: SECURITY },
    { why: 'with its timestamp changed after signing', opts: { signedSkewMs: 0, skewMs: 5_000 }, error: ERROR.invalidSignature, tags: SECURITY },
    { why: 'signed over the body alone, without the timestamp', opts: { signs: 'body' }, error: ERROR.invalidSignature, tags: SECURITY },
    {
      why: 'signed 5 minutes and 1 second ago (just outside the window)',
      opts: { skewMs: -(WEBHOOK_TOLERANCE_MS + JUST_PAST_MS) },
      error: ERROR.timestampOutOfTolerance,
      tags: SECURITY,
    },
    {
      why: 'dated 5 minutes and 2 seconds in the future (just outside the window)',
      // Two seconds, not one: the request's own transit time eats into a future skew.
      opts: { skewMs: WEBHOOK_TOLERANCE_MS + 2 * JUST_PAST_MS },
      error: ERROR.timestampOutOfTolerance,
      tags: SECURITY,
    },
  ];
  for (const f of FORGED) {
    test(`refused: ${f.why}`, { tag: f.tags }, async ({ customer, partner }) => {
      const t = (await startTransfer(customer)).transfer;
      const before = await snapshot(customer, [t.id]);
      const r = await partner.deliver({ payoutId: t.payoutId!, type: PAYOUT_EVENTS.failed, reason: FAILURE_REASONS.recipientAccountClosed, ...f.opts });
      expect([r.status, problemOf(r).error], `an event ${f.why} must not be applied`).toEqual([401, f.error]);
      await expectNoFinancialChange(customer, before, `a partner event ${f.why}`, [t.id]);
    });
  }

  test('accepted: signed 4 minutes ago, inside the 5-minute window', { tag: ['@webhook'] }, async ({ customer, partner }) => {
    const t = (await startTransfer(customer)).transfer;
    expect((await partner.deliver({ payoutId: t.payoutId!, type: PAYOUT_EVENTS.completed, skewMs: -(WEBHOOK_TOLERANCE_MS - MIN) })).status).toBe(200);
    expect((await customer.transfers.get(t.id)).status).toBe('DELIVERED');
  });

  test(
    "the replay window is judged on the partner clock, not the account's simulated clock",
    { tag: ['@webhook', '@clocks'] },
    async ({ customer, partner, evidence }) => {
      const t = (await startTransfer(customer)).transfer;
      const accountNow = await customer.sandbox.advanceClock(2 * DAY);
      const partnerNow = partner.partnerNow().toISOString();
      evidence.note(`account clock ${accountNow}; partner clock ${partnerNow}; the two must not be mixed`);
      const accountDated = await partner.deliver({ payoutId: t.payoutId!, type: PAYOUT_EVENTS.completed, skewMs: Date.parse(accountNow) - Date.now() });
      expect(
        [accountDated.status, problemOf(accountDated).error],
        "an event stamped with the account's simulated time is two days in the partner's future",
      ).toEqual([401, ERROR.timestampOutOfTolerance]);
      expect((await partner.completed(t.payoutId!)).status, "an event stamped with the partner's real time is accepted").toBe(200);
      const done = await customer.transfers.get(t.id);
      expect(Date.parse(done.timeline.at(-1)!.at), 'the DELIVERED entry is stamped on the account clock').toBeGreaterThanOrEqual(Date.parse(accountNow));
    },
  );

  test('a well-signed event for an unknown payout, of an unknown type, or not JSON is refused', { tag: ['@webhook'] }, async ({ partner }) => {
    // eslint-disable-next-line no-restricted-syntax -- deliberately a payout that cannot exist
    const unknown = await partner.deliver({ payoutId: 'po_does_not_exist', type: PAYOUT_EVENTS.completed });
    // eslint-disable-next-line no-restricted-syntax -- deliberately a payout that cannot exist
    const badType = await partner.deliverRaw(JSON.stringify({ eventId: partner.newEventId(), type: 'payout.reversed', payoutId: 'po_does_not_exist' }));
    const notJson = await partner.deliverRaw('not json');
    expect([unknown.status, badType.status, problemOf(badType).error, notJson.status, problemOf(notJson).error]).toEqual([
      404,
      422,
      ERROR.invalidEvent,
      400,
      ERROR.invalidJson,
    ]);
  });
});
