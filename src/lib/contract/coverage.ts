import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import { isHttpMethod, UNDOCUMENTED_PREFIX } from './openapi';

export interface ContractCoverage {
  documented: string[];
  exercised: Record<string, number[]>;
  never: string[];
  undocumented: string[];
  undocumentedStatus: string[];
}

/** Joins the contract with the observation files the validators wrote: what was exercised, what never was, what was served but not documented. */
export function contractCoverage(contractFile: string, observedDir: string): ContractCoverage | undefined {
  if (!fs.existsSync(contractFile) || !fs.existsSync(observedDir)) return undefined;
  const doc = YAML.parse(fs.readFileSync(contractFile, 'utf8'));
  const documented = Object.entries<any>(doc.paths ?? {}).flatMap(([p, item]) =>
    Object.keys(item)
      .filter(isHttpMethod)
      .map(m => `${m.toUpperCase()} ${p}`),
  );
  const seen = new Map<string, Set<number>>();
  const undocumentedStatus = new Set<string>();
  for (const f of fs.readdirSync(observedDir)) {
    for (const line of fs.readFileSync(path.join(observedDir, f), 'utf8').split('\n').filter(Boolean)) {
      const o = JSON.parse(line) as { operation: string; status: number; documented: boolean };
      if (!seen.has(o.operation)) seen.set(o.operation, new Set());
      seen.get(o.operation)!.add(o.status);
      if (!o.documented && !o.operation.startsWith(UNDOCUMENTED_PREFIX)) undocumentedStatus.add(`${o.operation} → ${o.status}`);
    }
  }
  if (!seen.size) return undefined;
  return {
    documented,
    exercised: Object.fromEntries([...seen].map(([k, v]) => [k, [...v].sort((a, b) => a - b)])),
    never: documented.filter(d => !seen.has(d)),
    undocumented: [...seen.keys()].filter(k => k.startsWith(UNDOCUMENTED_PREFIX)).map(k => k.slice(UNDOCUMENTED_PREFIX.length)),
    undocumentedStatus: [...undocumentedStatus],
  };
}
