import { HttpSession } from '../../lib/http/http-session';
import { hmacHex, hmacSignature, unixSeconds } from '../../utils/signing';
import { randomUUID } from 'crypto';
import { API_PATHS, HEADERS, ID_PREFIX, JSON_CONTENT_TYPE } from '../../utils/constants/protocol';
import { FAILURE_REASONS, PAYOUT_EVENTS, type FailureReason, type PayoutEvent } from '../../utils/constants/lifecycle';

/** The partner's webhook event types. Kept as an alias of PayoutEvent for existing imports. */
export type PayoutEventType = PayoutEvent;

/**
 * The payout partner, played by the test. A real partner reaches Tideway only through this signed webhook, so this
 * class is the test boundary for the partner integration and could point at a partner sandbox later.
 *
 * Three clocks exist in every transfer test and are never mixed:
 *   account clock  the sandbox's per-account server time (moved by sandbox.advanceClock); stamps the timeline
 *   partner clock  the partner's wall time; signs webhooks; the replay window (WEBHOOK_TOLERANCE_MS) is judged against it
 *   browser clock  the customer's device time; only drives on-screen countdowns
 */
export class PayoutPartner {
  constructor(
    private readonly http: HttpSession,
    private readonly secret: string,
  ) {}

  /** Partner's clock: real time, optionally skewed to model a stale or captured request. */
  partnerNow(skewMs = 0): Date {
    return new Date(Date.now() + skewMs);
  }

  sign(raw: string, timestamp: string, secret = this.secret): string {
    return hmacSignature(secret, timestamp, raw);
  }

  /** Event IDs are de-duplicated across the whole product, so a test never hard-codes one. */
  newEventId(): string {
    return `${ID_PREFIX.testEvent}_${randomUUID()}`;
  }

  /** Delivers one event. eventId defaults to a fresh one; pass the same ID to model a redelivery. */
  deliver(e: {
    payoutId: string;
    type: PayoutEventType;
    reason?: string;
    eventId?: string;
    skewMs?: number;
    secret?: string;
    tamper?: (raw: string) => string;
    omit?: 'signature' | 'timestamp';
    /** Sends this exact signature header instead of a computed one. */
    signature?: string;
    /** Signs with a timestamp at this skew while the header carries `skewMs`: the timestamp was changed after signing. */
    signedSkewMs?: number;
    /** 'body' signs the body alone, without the timestamp (a weaker scheme the product must refuse). */
    signs?: 'timestamp.body' | 'body';
  }) {
    const event = { eventId: e.eventId ?? this.newEventId(), type: e.type, payoutId: e.payoutId, ...(e.reason ? { reason: e.reason } : {}) };
    const raw = JSON.stringify(event);
    const ts = unixSeconds(this.partnerNow(e.skewMs));
    const signedTs = e.signedSkewMs === undefined ? ts : unixSeconds(this.partnerNow(e.signedSkewMs));
    const signature = e.signature ?? (e.signs === 'body' ? hmacHex(e.secret ?? this.secret, raw) : this.sign(raw, signedTs, e.secret));
    const headers: Record<string, string> = { [HEADERS.contentType]: JSON_CONTENT_TYPE };
    if (e.omit !== 'signature') headers[HEADERS.signature] = signature;
    if (e.omit !== 'timestamp') headers[HEADERS.signatureTimestamp] = ts;
    return this.post(e.tamper ? e.tamper(raw) : raw, headers);
  }

  completed(payoutId: string, eventId?: string) {
    return this.deliver({ payoutId, type: PAYOUT_EVENTS.completed, eventId });
  }
  failed(payoutId: string, reason: FailureReason | (string & {}) = FAILURE_REASONS.recipientAccountClosed, eventId?: string) {
    return this.deliver({ payoutId, type: PAYOUT_EVENTS.failed, reason, eventId });
  }

  /** A body exactly as given, correctly signed: for events the partner should never send (bad type, not JSON). */
  deliverRaw(raw: string) {
    const ts = unixSeconds(this.partnerNow());
    return this.post(raw, { [HEADERS.contentType]: JSON_CONTENT_TYPE, [HEADERS.signature]: this.sign(raw, ts), [HEADERS.signatureTimestamp]: ts });
  }

  private post(rawBody: string, headers: Record<string, string>) {
    return this.http.send<any>('POST', API_PATHS.payoutWebhook, { rawBody, headers });
  }
}
