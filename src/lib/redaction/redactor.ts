/**
 * Redaction, shared by the framework (in-process, when evidence is recorded) and the artifact scripts in
 * scripts/artifacts/ (after the run, over traces, reports and logs). Self-contained on purpose: no imports, erasable
 * TypeScript only, so scripts/artifacts/ can run it with Node's type stripping and both sides apply literally the same code.
 *
 * Rules come from a JSON file owned by the product layer:
 *   secrets         text patterns removed wherever they appear (bearer tokens, API keys, session tokens)
 *   cardNumbers     a pattern for card-number-shaped digit runs; only Luhn-valid matches are masked (keeps IDs, amounts)
 *   secretKeys      JSON keys whose value is replaced entirely (cvc, authorization, ...)
 *   identifierKeys  JSON keys whose value is reduced to its last four characters (account numbers, IBANs, ...)
 */
export interface RedactionRules {
  secrets: { name: string; pattern: string; replacement: string }[];
  cardNumbers?: string;
  secretKeys: string[];
  identifierKeys: string[];
}

export interface Finding {
  kind: string;
  sample: string;
}

export interface Redactor {
  readonly text: (text: string) => string;
  readonly value: <T>(value: T) => T;
  readonly find: (text: string) => Finding[];
}

export function luhnValid(digits: string): boolean {
  if (digits.length < 12) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function createRedactor(rules: RedactionRules): Redactor {
  const secrets = rules.secrets.map(s => ({ ...s, re: new RegExp(s.pattern, 'g') }));
  const pan = rules.cardNumbers ? new RegExp(rules.cardNumbers, 'g') : undefined;
  const secretKeys = new Set(rules.secretKeys.map(k => k.toLowerCase()));
  const identifierKeys = new Set(rules.identifierKeys.map(k => k.toLowerCase()));

  const text = (input: string): string => {
    let out = input;
    for (const s of secrets) out = out.replace(s.re, s.replacement);
    if (pan) {
      out = out.replace(pan, match => {
        const digits = match.replace(/\D/g, '');
        return luhnValid(digits) ? `‹card …${digits.slice(-4)}›` : match;
      });
    }
    return out;
  };

  const value = <T>(input: T): T => {
    if (typeof input === 'string') return text(input) as T;
    if (Array.isArray(input)) return input.map(v => value(v)) as T;
    if (input && typeof input === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input)) {
        const key = k.toLowerCase();
        if (secretKeys.has(key)) out[k] = '‹redacted›';
        else if (identifierKeys.has(key) && typeof v === 'string') out[k] = `‹…${v.replace(/[\s-]/g, '').slice(-4)}›`;
        else out[k] = value(v);
      }
      return out as T;
    }
    return input;
  };

  const find = (input: string): Finding[] => {
    const found: Finding[] = [];
    for (const s of secrets) for (const m of input.match(s.re) ?? []) found.push({ kind: s.name, sample: m.slice(0, 8) + '…' });
    if (pan) {
      for (const m of input.match(pan) ?? []) {
        const digits = m.replace(/\D/g, '');
        if (luhnValid(digits)) found.push({ kind: 'card number', sample: '…' + digits.slice(-4) });
      }
    }
    return found;
  };

  return { text, value, find };
}
