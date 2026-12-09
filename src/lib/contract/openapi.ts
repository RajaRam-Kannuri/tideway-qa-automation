/** OpenAPI vocabulary shared by the validator, the coverage report and the lint. */

/** The operations this framework validates, covers and lints, as OpenAPI path-item keys (lower case). */
export const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const;
export const isHttpMethod = (key: string): boolean => (HTTP_METHODS as readonly string[]).includes(key);

/** Marks an observed call that matched no documented operation: "UNDOCUMENTED GET /v1/things/{id}". */
export const UNDOCUMENTED_PREFIX = 'UNDOCUMENTED ';
