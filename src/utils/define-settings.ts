import { z } from 'zod';

/**
 * Typed, validated settings read from the process environment. The only code in a test project that should read
 * process.env is a call to defineSettings(); everything else asks the frozen object it returns.
 *
 * Blank values count as unset, so a CI variable defined as "" falls back to the default instead of overriding it.
 *
 *   const SETTINGS = defineSettings({ BASE_URL: setting.url('http://127.0.0.1:8080'), CI: setting.flag() });
 */
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const setting = {
  /** An absolute http(s) URL, trailing slash removed. */
  url: (fallback: string) => z.preprocess(blank, z.string().url().default(fallback)).transform(u => u.replace(/\/$/, '')),
  /** An absolute http(s) URL, trailing slash removed, or unset. */
  optionalUrl: () => z.preprocess(blank, z.string().url().optional()).transform(u => u?.replace(/\/$/, '')),
  text: (fallback: string) => z.preprocess(blank, z.string().default(fallback)),
  optional: () => z.preprocess(blank, z.string().optional()),
  /** Set and not "0"/"false" means true. */
  flag: () => z.preprocess(blank, z.string().optional()).transform(v => v !== undefined && v !== '0' && v.toLowerCase() !== 'false'),
  oneOf: <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) => z.preprocess(blank, z.enum(values).default(fallback)),
};

export class SettingsError extends Error {
  override name = 'SettingsError';
}

export function defineSettings<S extends z.ZodRawShape>(
  shape: S,
  source: Record<string, string | undefined> = process.env,
): Readonly<z.output<z.ZodObject<S>>> {
  const parsed = z.object(shape).safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`);
    throw new SettingsError(`Invalid test settings:\n${lines.join('\n')}`);
  }
  return Object.freeze(parsed.data);
}
