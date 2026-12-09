/**
 * Structural lint of an OpenAPI 3.0 document: the keys an Operation Object and a Schema Object may carry.
 * A consumer generating a client from the contract fails on unknown keys, so they are contract defects, not style.
 * Deliberately small: it is not the full OpenAPI meta-schema.
 */
import { isHttpMethod } from './openapi';

const OPERATION_KEYS = new Set([
  'tags',
  'summary',
  'description',
  'externalDocs',
  'operationId',
  'parameters',
  'requestBody',
  'responses',
  'callbacks',
  'deprecated',
  'security',
  'servers',
]);
const PATH_ITEM_KEYS = new Set([
  '$ref',
  'summary',
  'description',
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'servers',
  'parameters',
]);
const SCHEMA_KEYS = new Set([
  'title',
  'multipleOf',
  'maximum',
  'exclusiveMaximum',
  'minimum',
  'exclusiveMinimum',
  'maxLength',
  'minLength',
  'pattern',
  'maxItems',
  'minItems',
  'uniqueItems',
  'maxProperties',
  'minProperties',
  'required',
  'enum',
  'type',
  'allOf',
  'oneOf',
  'anyOf',
  'not',
  'items',
  'properties',
  'additionalProperties',
  'description',
  'format',
  'default',
  'nullable',
  'discriminator',
  'readOnly',
  'writeOnly',
  'xml',
  'externalDocs',
  'example',
  'deprecated',
  '$ref',
]);
const isExtension = (k: string) => k.startsWith('x-');

export interface LintFinding {
  where: string;
  key: string;
}

export function lintOpenApi(doc: any): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const [p, item] of Object.entries<any>(doc.paths ?? {})) {
    for (const [k, op] of Object.entries<any>(item)) {
      if (!PATH_ITEM_KEYS.has(k) && !isExtension(k)) {
        findings.push({ where: `paths.${p}`, key: k });
        continue;
      }
      if (!isHttpMethod(k)) continue;
      for (const opKey of Object.keys(op ?? {}))
        if (!OPERATION_KEYS.has(opKey) && !isExtension(opKey)) findings.push({ where: `${k.toUpperCase()} ${p}`, key: opKey });
      walkSchemas(op, `${k.toUpperCase()} ${p}`, findings);
    }
  }
  for (const [name, schema] of Object.entries<any>(doc.components?.schemas ?? {})) checkSchema(schema, `components.schemas.${name}`, findings);
  return findings;
}

function walkSchemas(node: any, where: string, out: LintFinding[]) {
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries<any>(node)) {
    if (k === 'schema') checkSchema(v, `${where} schema`, out);
    else walkSchemas(v, where, out);
  }
}

function checkSchema(schema: any, where: string, out: LintFinding[]) {
  if (!schema || typeof schema !== 'object') return;
  for (const k of Object.keys(schema)) if (!SCHEMA_KEYS.has(k) && !isExtension(k)) out.push({ where, key: k });
  for (const [name, sub] of Object.entries<any>(schema.properties ?? {})) checkSchema(sub, `${where}.${name}`, out);
  if (schema.items) checkSchema(schema.items, `${where}[]`, out);
  for (const k of ['allOf', 'oneOf', 'anyOf']) for (const s of schema[k] ?? []) checkSchema(s, where, out);
}
