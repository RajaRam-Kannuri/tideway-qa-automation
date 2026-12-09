import fs from 'fs';
import Ajv, { ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import YAML from 'yaml';
import type { ObservedExchange, ResponseObserver } from '../http/http-session';
import type { CallRecord } from '../http/call-log';
import { isHttpMethod, UNDOCUMENTED_PREFIX } from './openapi';

/**
 * Validates real responses against an OpenAPI 3.0 document.
 *
 * Choice: Ajv 8 + ajv-formats + yaml. Ajv understands OpenAPI 3.0 `nullable`; the path matching here is small enough
 * to read. A full OpenAPI framework would add a router and request coercion that response checking does not need.
 *
 * Policy:
 *   documented operation + documented status with a schema -> the body must match, or a violation is recorded
 *   any 4xx/5xx on a documented operation                   -> the body must match the error schema, if one is named
 *   undocumented operation or status                        -> not a violation; recorded for the coverage report
 */
export interface ContractOptions {
  /** components.schemas entry every error body must match, e.g. "Error". */
  errorSchema?: string;
  /** Statuses any operation may return without listing them (e.g. 400, 401, 404). */
  commonErrors?: number[];
  /** The product's answer for "no such route", so probing unknown paths does not count as an undocumented operation. */
  isUnknownRoute?: (status: number, body: unknown) => boolean;
  /** Append-only JSONL file of every (operation, status) seen, for the coverage report. One file per worker. */
  observedFile?: string;
  /**
   * A path segment that is a resource ID, replaced with "/{id}" when an undocumented call is recorded, so the coverage
   * report groups calls by resource. Global flag. Unset: paths are recorded as they are (without the query).
   */
  idPathPattern?: RegExp;
}

interface Operation {
  method: string;
  template: string;
  regex: RegExp;
  params: number;
  responses: Record<string, any>;
}
export interface CheckResult {
  operation: string | null;
  documentedStatus: boolean;
  violations: string[];
}
export interface Violation {
  call: CallRecord;
  message: string;
}

export class ContractValidator {
  readonly doc: any;
  readonly violations: Violation[] = [];
  private readonly operations: Operation[];
  private readonly ajv: Ajv;
  private readonly compiled = new Map<string, ValidateFunction>();

  constructor(
    yamlText: string,
    private readonly options: ContractOptions = {},
  ) {
    this.doc = YAML.parse(yamlText);
    this.ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(this.ajv);
    this.ajv.addSchema({ $id: 'contract', components: this.doc.components });
    this.operations = Object.entries<any>(this.doc.paths ?? {})
      .flatMap(([template, item]) =>
        Object.entries<any>(item)
          .filter(([m]) => isHttpMethod(m))
          .map(([m, op]) => ({
            method: m.toUpperCase(),
            template,
            params: (template.match(/\{/g) ?? []).length,
            responses: op.responses ?? {},
            regex: new RegExp('^' + template.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{[^}]+\\?\}/g, '[^/]+') + '$'),
          })),
      )
      .sort((a, b) => a.params - b.params); // a literal path wins over a templated one
  }

  static fromFile(file: string, options: ContractOptions = {}): ContractValidator {
    return new ContractValidator(fs.readFileSync(file, 'utf8'), options);
  }

  /** Every documented operation as "METHOD /template". */
  documentedOperations(): string[] {
    return this.operations.map(o => `${o.method} ${o.template}`).sort();
  }

  find(method: string, urlPath: string): Operation | undefined {
    const p = urlPath.split('?')[0];
    return this.operations.find(o => o.method === method && o.regex.test(p));
  }

  check(method: string, urlPath: string, status: number, body: unknown): CheckResult {
    const op = this.find(method, urlPath);
    const operation = op ? `${op.method} ${op.template}` : null;
    const response = op?.responses[String(status)];
    const documentedStatus = !!response || (!!op && (this.options.commonErrors ?? []).includes(status));
    const result: CheckResult = { operation, documentedStatus, violations: [] };
    const unknownRoute = this.options.isUnknownRoute?.(status, body) ?? false;
    if (op || !unknownRoute)
      this.record(operation ?? `${UNDOCUMENTED_PREFIX}${method} ${normalisePath(urlPath, this.options.idPathPattern)}`, status, documentedStatus);
    if (!op) return result;

    const schema = response?.content?.['application/json']?.schema;
    if (schema) result.violations.push(...this.validate(schema, body, `${operation} ${status}`));
    if (status >= 400 && this.options.errorSchema) {
      result.violations.push(...this.validate({ $ref: `#/components/schemas/${this.options.errorSchema}` }, body, `${operation} ${status} error body`));
    }
    return result;
  }

  /** An observer for HttpSession: checks every response, names the operation in the call record, records violations. */
  observer(appliesTo: (path: string) => boolean = () => true): ResponseObserver {
    return ({ call, body }: ObservedExchange) => {
      if (!appliesTo(call.path)) return;
      const r = this.check(call.method, call.path, call.status, body);
      call.operation = r.operation;
      for (const message of r.violations) this.violations.push({ call, message });
    };
  }

  recordViolation(call: CallRecord, message: string): void {
    this.violations.push({ call, message });
  }

  /** For a test that asserts a known contract defect itself: removes only the matching violations, returns how many. */
  waive(match: RegExp): number {
    const before = this.violations.length;
    for (let i = this.violations.length - 1; i >= 0; i--) if (match.test(this.violations[i].message)) this.violations.splice(i, 1);
    return before - this.violations.length;
  }

  private validate(schema: unknown, body: unknown, where: string): string[] {
    const key = JSON.stringify(schema);
    let fn = this.compiled.get(key);
    if (!fn) {
      fn = this.ajv.compile(rebase(schema));
      this.compiled.set(key, fn);
    }
    if (fn(body)) return [];
    return (fn.errors ?? []).map(
      e =>
        `${where}: ${e.instancePath || '(root)'} ${e.message}${e.params && 'additionalProperty' in e.params ? ` "${String((e.params as any).additionalProperty)}"` : ''}`,
    );
  }

  private record(operation: string, status: number, documented: boolean) {
    if (this.options.observedFile) fs.appendFileSync(this.options.observedFile, JSON.stringify({ operation, status, documented }) + '\n');
  }
}

/** Point local "#/components/..." references at the registered contract schema. */
function rebase(schema: any): any {
  if (Array.isArray(schema)) return schema.map(rebase);
  if (schema && typeof schema === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(schema)) out[k] = k === '$ref' && typeof v === 'string' && v.startsWith('#/') ? `contract${v}` : rebase(v);
    return out;
  }
  return schema;
}

/**
 * Drops the query and collapses the segments `idPattern` matches, so reports group calls by resource:
 * with a pattern for "/<prefix>_<id>" segments, /v1/things/thg_12ab?x=1 -> /v1/things/{id}. The ID shape is the
 * product's, so the caller supplies it (a global RegExp); without one only the query is dropped.
 */
export function normalisePath(urlPath: string, idPattern?: RegExp): string {
  const p = urlPath.split('?')[0];
  return idPattern ? p.replace(idPattern, '/{id}') : p;
}
