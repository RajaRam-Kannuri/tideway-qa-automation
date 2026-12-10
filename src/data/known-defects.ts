import { defineDefects, type DefectRecord } from '../lib/known-defect';

/** Each defect's evidence is its own section of docs/defects.md, anchored by its lower-case id ("TW-003" -> "#tw-003"). */
function documented<const R extends Record<string, Omit<DefectRecord, 'evidence'>>>(records: R): { [K in keyof R]: R[K] & { evidence: string } } {
  return Object.fromEntries(Object.entries(records).map(([id, d]) => [id, { ...d, evidence: `docs/defects.md#${id.toLowerCase()}` }])) as {
    [K in keyof R]: R[K] & { evidence: string };
  };
}

/**
 * Open Tideway defects found by this suite. Each is reproduced by exactly one assertion, wrapped in
 * DEFECTS.knownDefect(id, symptom, ...), and documented with request/response evidence in docs/defects.md.
 * When one is fixed, its test fails ("no longer reproduces"): confirm, then delete the entry and the wrapper.
 */
export const DEFECTS = defineDefects(
  documented({
    'TW-003': { title: 'A card removed during 3-D Secure is still charged', severity: 'blocker' },
    'TW-004': { title: 'Cash pickup references are predictable', severity: 'blocker' },
    'TW-005': { title: '403 and 404 reveal whether an account exists', severity: 'major' },
    'TW-101': {
      title: 'Payout method toString/constructor/__proto__ returns 500, not a validation error',
      severity: 'major',
    },
    'TW-102': {
      title: 'A BALANCE quote is accepted for a CARD payment when the fees match; the receipt names the wrong method',
      severity: 'major',
    },
    'TW-103': { title: 'Currencies outside the contract Currency enum are published and returned', severity: 'minor' },
    'TW-104': { title: 'The idempotency fingerprint depends on JSON key order', severity: 'major' },
    'TW-105': { title: 'The published OpenAPI document contains keys that are not valid OpenAPI 3.0', severity: 'minor' },
    'TW-106': { title: 'Five served routes are missing from the contract', severity: 'minor' },
    'TW-107': { title: 'X-Correlation-ID is not echoed on GET / or GET /openapi.yaml', severity: 'minor' },
    'TW-110': {
      title: 'A currency sent as a JSON array is quoted; converting that quote books money to a phantom ["PHP"] balance',
      severity: 'blocker',
    },
    'TW-112': { title: 'Failed card saves are never throttled: the API can be used for card testing', severity: 'blocker' },
    'TW-114': {
      title: 'IBAN check digits are not validated: a mistyped IBAN in any SEPA corridor is accepted as a recipient (201)',
      severity: 'major',
    },
    'TW-113': { title: 'HEAD is not answered like GET: HEAD /health is 401 and HEAD /v1/transfers is 404', severity: 'minor' },
    'TW-120': { title: 'A 401 carries no WWW-Authenticate challenge naming the Bearer scheme', severity: 'minor' },
    'TW-130': { title: 'POST /v1/transfers answers 422 amount_mismatch, a code its contract does not document', severity: 'minor' },
    'TW-150': {
      title: 'After a 5xx on Confirm the page retries with a new idempotency key: a payment the server applied is reported as "quote already used"',
      severity: 'blocker',
    },
    'TW-151': {
      title: 'A card saved by an attempt whose answer failed is not offered: the retry says "already saved" and the card stays hidden',
      severity: 'major',
    },
    'TW-152': { title: 'Server errors are shown as "Something went wrong (<raw error code>)."', severity: 'minor' },
    'TW-153': { title: 'An expired session (401) mid-payment is not explained: the page shows a generic error', severity: 'major' },
  }),
);

export const knownDefect = DEFECTS.knownDefect;
