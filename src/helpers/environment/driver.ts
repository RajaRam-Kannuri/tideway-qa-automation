/**
 * Strategy for the part of a test environment that is NOT the product API: creating test data, moving time,
 * and playing the third parties the product depends on. The product API is the same everywhere; this is not.
 *
 * A driver declares its capabilities. A test that needs one it lacks is excluded by tag (`@needs:clock`), never
 * weakened to fit.
 */
export interface EnvironmentDriver {
  readonly name: string;
  readonly capabilities: ReadonlySet<string>;
}

export function selectDriver<D extends EnvironmentDriver>(name: string, factories: Record<string, () => D>): D {
  const make = factories[name];
  if (!make) throw new Error(`Unknown test environment "${name}". Known: ${Object.keys(factories).join(', ')}`);
  return make();
}

/** The tag that marks a test as relying on one capability: "@needs:clock". */
export const needsTag = (capability: string): string => `@needs:${capability}`;

/** Tags for the capabilities a test relies on, e.g. needs('clock', 'third-parties'). */
export const needs = (...capabilities: string[]): string[] => capabilities.map(needsTag);

/** A capability the current driver does not have: thrown with an explanation instead of a confusing failure. */
export class CapabilityMissing extends Error {
  override name = 'CapabilityMissing';
  constructor(driver: string, capability: string) {
    super(`The "${driver}" environment cannot ${capability}. Exclude tests tagged ${needsTag(capability)} for this environment (--grep-invert).`);
  }
}
