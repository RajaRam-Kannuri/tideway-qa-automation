import type { ApiResponse } from '../lib/http/api-response';
import type { Problem } from '../utils/types';

/** The error envelope of a Tideway response ({ error, message, field, declineCode, ... }), or an empty one. */
export const problemOf = (res: ApiResponse<unknown>): Partial<Problem> => (res.body && typeof res.body === 'object' ? res.body : {});
