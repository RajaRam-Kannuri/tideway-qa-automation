import { uniqueId } from '../../lib/ids';
import { HEADERS } from '../../utils/constants/protocol';

/** Prefix of the Idempotency-Key values this suite generates. */
export const IDEMPOTENCY_KEY_PREFIX = 'idem';

/** A fresh Idempotency-Key: unique per call, so no two requests collide across workers or repeats. */
export const newIdempotencyKey = (): string => uniqueId(IDEMPOTENCY_KEY_PREFIX);

/** The Idempotency-Key header for `key`, or no header at all when there is no key (for the tests that one is required). */
export const idempotencyHeader = (key: string | null | undefined): Record<string, string> =>
  key === null || key === undefined ? {} : { [HEADERS.idempotencyKey]: key };
