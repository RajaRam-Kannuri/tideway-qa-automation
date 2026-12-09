/** Escapes a string for use inside a RegExp, e.g. to match an amount like "100.50 USD" literally. */
export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits a string into groups of four with single spaces, as people write card numbers and IBANs: "4242 4242 4242 4242". */
export const groupInFours = (s: string): string => s.replace(/(.{4})(?=.)/g, '$1 ');

/** Removes terminal colour codes, so error messages read cleanly in Markdown and match plain-text patterns. */
export const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;]*m/g, '');
