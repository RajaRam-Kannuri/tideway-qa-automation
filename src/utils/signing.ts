import { createHmac } from 'crypto';

/** HMAC-SHA256 hex signature of `${timestamp}.${body}`: the common webhook signing scheme (Stripe-style). */
export function hmacSignature(secret: string, timestamp: string, rawBody: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

/** HMAC-SHA256 hex of the data alone: for proving a scheme that signs the body without the timestamp is refused. */
export function hmacHex(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('hex');
}

export const unixSeconds = (at: Date = new Date()): string => String(Math.floor(at.getTime() / 1000));
