import { ContractValidator, type ContractOptions } from '../lib/contract/validator';
import { SETTINGS } from '../lib/settings';
import { ERROR } from '../utils/constants/errors';
import { API_PREFIX, HEALTH_PATH, ID_PATH_PATTERN } from '../utils/constants/protocol';

/** How Tideway's contract is read: every error body is an Error envelope; 404 "not_found" is its answer for an unknown route. */
export const CONTRACT_OPTIONS: ContractOptions = {
  idPathPattern: ID_PATH_PATTERN,
  errorSchema: 'Error',
  commonErrors: [400, 401, 404, 409, 422],
  isUnknownRoute: (status, body) => status === 404 && (body as { error?: string } | undefined)?.error === ERROR.notFound,
};

/** Tideway promises X-Correlation-ID is echoed on its API. Pages and the contract download break that promise (TW-107, its own test). */
export const ECHOES_CORRELATION_ID = (path: string): boolean => path.startsWith(API_PREFIX) || path === HEALTH_PATH;

export function publishedContract(observedFile?: string): ContractValidator {
  return ContractValidator.fromFile(SETTINGS.contractFile, { ...CONTRACT_OPTIONS, observedFile });
}
