import { randomUUID } from 'crypto';
import { test } from '@playwright/test';

/** A fresh, unique value with a readable prefix: idempotency keys, event IDs, references. */
export const uniqueId = (prefix: string): string => `${prefix}-${randomUUID()}`;

const named = new Map<string, string>();

/** perTestKey's default prefix: the key is an Idempotency-Key (a generic HTTP convention, not any one product's). */
export const IDEMPOTENCY_KEY_PREFIX = 'idem';

/**
 * The value this test calls `label`: identical every time the same test asks for the same label, and different in
 * every other test, repeat (--repeat-each) and retry. Use it when a test must send one key twice. A literal key
 * would collide across parallel workers the moment the product's key scoping regressed.
 */
export function perTestKey(label: string, prefix: string = IDEMPOTENCY_KEY_PREFIX): string {
  const info = test.info();
  const scope = `${info.testId}#${info.repeatEachIndex}#${info.retry}:${label}`;
  if (!named.has(scope)) named.set(scope, `${prefix}-${label}-${randomUUID()}`);
  return named.get(scope)!;
}
