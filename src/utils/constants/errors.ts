/**
 * The error codes Tideway puts in `{"error": "<code>"}` (contract: components.schemas.Error, pattern ^[a-z0-9_]+$).
 * Values are the exact wire strings. Each line names where the code comes from: a response description in the
 * contract (src/data/openapi.pinned.yaml), or "tests" when only the suite's observed behaviour pins it.
 */
export const ERROR = {
  // ---- access and input (tests: access-and-input.spec.ts, contract x-common-errors 400/401/404)
  unauthorized: 'unauthorized', // tests: 401 without or with a forged token
  notFound: 'not_found', // tests: 404 for an unknown route (contract.helper isUnknownRoute)
  invalidJson: 'invalid_json', // contract: 400 "Body is not JSON"; tests
  payloadTooLarge: 'payload_too_large', // contract: info.description "Request bodies over 1 MB always get 413"; tests (TW-111, fixed)
  unexpectedField: 'unexpected_field', // contract: POST /v1/transfers 422, POST /v1/payment-methods/cards 422
  idempotencyKeyRequired: 'idempotency_key_required', // contract: POST /v1/transfers 400 "Missing Idempotency-Key"; tests
  idempotencyKeyReused: 'idempotency_key_reused', // contract: IdempotencyKey "same key with a different body is 409"; tests

  // ---- quotes (tests: quotes.spec.ts)
  invalidAmount: 'invalid_amount', // tests
  amountTooSmall: 'amount_too_small', // tests
  limitExceeded: 'limit_exceeded', // tests: detail { maxSourceAmount }
  unsupportedPair: 'unsupported_pair', // tests
  sameCurrency: 'same_currency', // tests
  unsupportedCurrency: 'unsupported_currency', // tests (quotes and recipients)

  // ---- recipients (contract: POST /v1/recipients; tests: recipients.spec.ts)
  recipientExists: 'recipient_exists', // contract: 409
  invalidField: 'invalid_field', // tests: 422 with `field`
  invalidMethod: 'invalid_method', // tests
  invalidCountry: 'invalid_country', // tests
  unsupportedCorridor: 'unsupported_corridor', // tests
  recipientNotFound: 'recipient_not_found', // contract: POST /v1/transfers 404 "Quote, recipient or payment method not found"; tests

  // ---- transfers (contract: POST /v1/transfers)
  quoteAlreadyUsed: 'quote_already_used', // contract: 409
  quoteExpired: 'quote_expired', // contract: 422
  insufficientFunds: 'insufficient_funds', // contract: 422 (also a card declineCode)
  currencyMismatch: 'currency_mismatch', // contract: 422
  requoteRequired: 'requote_required', // contract: 422
  invalidFundingMethod: 'invalid_funding_method', // contract: 422
  invalidReference: 'invalid_reference', // contract: 422
  paymentMethodNotFound: 'payment_method_not_found', // contract: 404 "Quote, recipient or payment method not found"; tests
  cardDeclined: 'card_declined', // contract: 402, with declineCode (an IssuerOutcome)

  // ---- 3-D Secure (contract: POST /v1/transfers/{id}/authenticate)
  notAwaitingAuthentication: 'not_awaiting_authentication', // contract: 409
  invalidCode: 'invalid_code', // contract: 422
  authenticationFailed: 'authentication_failed', // contract: 422 with attemptsLeft and status

  // ---- cards (contract: POST /v1/payment-methods/cards)
  cardExists: 'card_exists', // contract: 409
  invalidCardNumber: 'invalid_card_number', // contract: 422
  testCardsOnly: 'test_cards_only', // contract: 422
  invalidExpiry: 'invalid_expiry', // contract: 422
  cardExpired: 'card_expired', // contract: 422
  invalidCvc: 'invalid_cvc', // contract: 422
  invalidName: 'invalid_name', // contract: 422 (also recipients, tests)

  // ---- after sending (contract)
  notCancellable: 'not_cancellable', // contract: POST /v1/transfers/{id}/cancel 409
  notEligible: 'not_eligible', // contract: POST /v1/transfers/{id}/investigation 409
  invalidState: 'invalid_state', // contract: POST /v1/test-data/transfers/{id}/simulate 409

  // ---- conversions (tests: conversions.spec.ts)
  amountMismatch: 'amount_mismatch', // tests: a conversion whose amount differs from its quote
  alreadyReversed: 'already_reversed', // tests: 409 on a second reversal

  // ---- partner webhook (contract: POST /v1/webhooks/payouts)
  invalidSignature: 'invalid_signature', // contract: 401
  timestampOutOfTolerance: 'timestamp_out_of_tolerance', // contract: 401
  invalidEvent: 'invalid_event', // contract: 422 "Unknown event type"; tests
  /** Not an error: the `ignored` value of a 200 reply (contract: "ignored because the transfer is not awaiting a payout result"); tests. */
  transferNotAwaitingPayout: 'transfer_not_awaiting_payout',

  // ---- server
  internalError: 'internal_error', // tests: the body e2e/convert.spec.ts fakes for a 500

  // ---- not found / not yours, and another account (tests: documented-errors.spec.ts; the contract names only the status)
  quoteNotFound: 'quote_not_found', // contract: GET /v1/fx/quotes/{id} 404, POST /v1/transfers 404 "Quote ... not found"; tests
  transferNotFound: 'transfer_not_found', // contract: 404 "Not found or not yours" on /v1/transfers/{id}[/authenticate|/cancel]; tests
  payoutNotFound: 'payout_not_found', // contract: POST /v1/webhooks/payouts 404 "Unknown payout"; tests
  forbidden: 'forbidden', // contract: 403 on /v1/accounts/{id}/balances[/{currency}] and POST /v1/fx/conversions; tests
} as const;
