import { loadRedactor } from '../lib/redaction/load-rules';
import { SETTINGS } from '../lib/settings';

/** Tideway's redaction: the same rules file (src/data/redaction-rules.json) the artifact scripts use after the run. */
export const REDACT = loadRedactor(SETTINGS.redactionRules);
