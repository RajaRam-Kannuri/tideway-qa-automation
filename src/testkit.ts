/**
 * The public API of the Tideway layer for tests. Tests import from here (or from the fixtures), never from deep
 * paths, so the framework can be reorganised without touching a test.
 */
export { Money, money } from './utils/money/money';
export { perTestKey, uniqueId } from './lib/ids';
export { planted } from './lib/known-defect';
export { needs } from './helpers/environment/driver';
export { step } from './lib/step';
export { RECORDING_BLUR } from './lib/recording-mask';
export { roundRatio, type Rounding } from './utils/money/rounding';
export { lintOpenApi } from './lib/contract/lint';
export { normalisePath } from './lib/contract/validator';
export { type ApiResponse } from './lib/http/api-response';
/** For matching page text that contains amounts ("100.50 USD") inside a regular expression. */
export { escapeRegExp, groupInFours } from './utils/text';
export { electronicIban, ibanCheckDigits, ibanChecksumValid, withWrongCheckDigits } from './utils/iban';

export type * from './utils/types';
export { problemOf } from './helpers/problem';
export { TransfersService, type SendRequest } from './helpers/api/transfers.service';
export type { TidewayApi, TidewayCustomer, NewCustomer } from './helpers/api/tideway.api';
export type { PayoutPartner, PayoutEventType } from './helpers/api/payout-partner';

export * from './utils/constants/product';
export * from './utils/constants/corridors';
export * from './utils/constants/cards';
export * from './utils/constants/lifecycle';
export * from './utils/constants/errors';
export * from './utils/constants/protocol';
export * from './utils/constants/timing';
export { PRICING_POLICY } from './utils/constants/pricing-policy';
export * from './utils/expected/pricing';
export * from './utils/expected/postings';
export * from './data/worked-examples';
export { GOLDEN, type GoldenCase } from './data/golden';

export { recipients, RecipientFactory, type RecipientRequest } from './data/recipient.factory';
export { cards, CardFactory, CARD_DEFAULTS, type CardRequest } from './data/card.factory';
export * from './data/defaults';

export * from './helpers/send-money.helper';
export * from './helpers/setup.helper';
export * from './helpers/ui-network.helper';
export { FUNDING_STRATEGIES, fundingStrategy, type FundingStrategy } from './helpers/funding';

export * from './helpers/assertions/amount.assertions';
export * from './helpers/assertions/ledger.assertions';

export { DEFECTS, knownDefect } from './data/known-defects';
export { transferEntity } from './helpers/evidence';
export { SETTINGS } from './lib/settings';
export { CONTRACT_OPTIONS, ECHOES_CORRELATION_ID, publishedContract } from './helpers/contract.helper';

// Page objects, for pages not opened through the ui fixture (the standalone single-file build).
export { AppPage } from './pages/AppPage';
export { SendMoneyPage } from './pages/SendMoneyPage';

// Shared helper vocabulary: idempotency keys, environment capabilities, page labels and headlines.
export { IDEMPOTENCY_KEY_PREFIX, idempotencyHeader, newIdempotencyKey } from './helpers/api/idempotency';
export { CAPABILITIES, type Capability } from './helpers/environment/tideway-environment';
export { needsTag } from './helpers/environment/driver';
export { type ProgressStep, type SummaryTerm } from './pages/SendMoneyPage';
export { HEADLINES } from './components/TransferStatus';
export { CARD_FIELDS, SENSITIVE_CARD_FIELDS, type CardField } from './components/CardForm';
