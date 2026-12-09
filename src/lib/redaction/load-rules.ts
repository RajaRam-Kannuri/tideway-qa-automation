import fs from 'fs';
import { createRedactor, Redactor, RedactionRules } from './redactor';

export function loadRedactor(rulesFile: string): Redactor {
  return createRedactor(JSON.parse(fs.readFileSync(rulesFile, 'utf8')) as RedactionRules);
}
