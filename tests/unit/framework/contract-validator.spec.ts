import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';
import { ContractValidator, normalisePath } from '@tideway/lib/contract/validator';
import { contractCoverage } from '@tideway/lib/contract/coverage';
import { lintOpenApi } from '@tideway/lib/contract/lint';

// The contract checker is a test tool, so it is tested: it must accept what a contract allows and reject what it does not.
// A small, product-neutral contract (fixtures/petstore.yaml) keeps these tests independent of any product.
/** How the test product writes resource IDs in paths (pet_12ab): the validator is told, it does not assume. */
const ID_PATTERN = /\/[a-z]+_[A-Za-z0-9_]+/g;
const SPEC = fs.readFileSync(path.join(__dirname, 'fixtures', 'petstore.yaml'), 'utf8');
const pet = { id: 'pet_1', name: 'Rex', price: '1000', tag: null };
const isUnknownRoute = (status: number, body: unknown) =>
  status === 404 && typeof body === 'object' && body !== null && 'error' in body && body.error === 'not_found';
const validator = () => new ContractValidator(SPEC, { errorSchema: 'Error', commonErrors: [400, 404], isUnknownRoute });

test('accepts a response that matches, including OpenAPI 3.0 nullable', () => {
  expect(validator().check('POST', '/v1/pets', 201, pet)).toEqual({ operation: 'POST /v1/pets', documentedStatus: true, violations: [] });
});

test('rejects an extra field (such as a leaked secret), a missing field, a wrong type and a float amount', () => {
  const v = validator();
  expect(v.check('GET', '/v1/pets/pet_1', 200, { ...pet, secret: 'x' }).violations).toEqual([
    'GET /v1/pets/{id} 200: (root) must NOT have additional properties "secret"',
  ]);
  expect(v.check('GET', '/v1/pets/pet_1', 200, { id: 'pet_1', price: '1' }).violations.join()).toContain("must have required property 'name'");
  expect(v.check('GET', '/v1/pets/pet_1', 200, { ...pet, price: 10.5 }).violations.join()).toContain('/price must be string');
});

test('a literal path wins over a templated one', () => {
  expect(validator().check('GET', '/v1/pets/mine', 200, { count: 2 })).toMatchObject({ operation: 'GET /v1/pets/mine', violations: [] });
});

test('error bodies must match the error schema, on documented and common statuses', () => {
  const v = validator();
  expect(v.check('POST', '/v1/pets', 400, { error: 'bad_name' }).violations).toEqual([]);
  expect(v.check('POST', '/v1/pets', 400, { message: 'bad' }).violations.join()).toContain("must have required property 'error'");
  expect(v.check('POST', '/v1/pets', 400, { error: 'x', stack: 'at app.ts:1' }).violations.join()).toContain('additional properties "stack"');
});

test('undocumented operations and statuses are reported to coverage, not failed', () => {
  const dir = test.info().outputPath();
  const contractFile = path.join(dir, 'contract.yaml');
  fs.writeFileSync(contractFile, SPEC);
  fs.mkdirSync(path.join(dir, 'observed'));
  const v = new ContractValidator(SPEC, {
    commonErrors: [400],
    idPathPattern: ID_PATTERN,
    isUnknownRoute,
    observedFile: path.join(dir, 'observed', 'w0.jsonl'),
  });
  expect(v.check('POST', '/v1/pets', 418, { error: 'teapot' })).toMatchObject({ documentedStatus: false, violations: [] });
  expect(v.check('GET', '/v1/secret/abc_123', 200, {})).toMatchObject({ operation: null, violations: [] });
  v.check('GET', '/v1/nowhere', 404, { error: 'not_found' }); // the product's own "no such route" is not an operation
  v.check('POST', '/v1/pets', 201, pet);

  const coverage = contractCoverage(contractFile, path.join(dir, 'observed'))!;
  expect(coverage.never).toEqual(['GET /v1/pets/{id}', 'GET /v1/pets/mine']);
  expect(coverage.undocumented).toEqual(['GET /v1/secret/{id}']);
  expect(coverage.undocumentedStatus).toEqual(['POST /v1/pets → 418']);
});

test('waive removes only the matching violations, for a test that asserts a known contract defect itself', () => {
  const v = validator();
  const call = { seq: 1, correlationId: 'c', method: 'GET', path: '/', status: 200, ms: 1, sentAt: '', operation: null };
  v.recordViolation(call, 'known: header missing');
  v.recordViolation(call, 'new: body wrong');
  expect(v.waive(/^known:/)).toBe(1);
  expect(v.violations.map(x => x.message)).toEqual(['new: body wrong']);
});

test('lint finds keys that are not valid in an OpenAPI 3.0 operation or schema', () => {
  const doc = {
    paths: { '/x': { get: { responses: {}, 'bad-key': 1, 'x-ok': 1 } } },
    components: { schemas: { A: { type: 'object', example: {}, exmple: {} } } },
  };
  expect(lintOpenApi(doc)).toEqual([
    { where: 'GET /x', key: 'bad-key' },
    { where: 'components.schemas.A', key: 'exmple' },
  ]);
});

test('paths are normalised so reports group calls by resource', () => {
  expect(normalisePath('/v1/pets/pet_12ab/toys/toy_9?x=1', ID_PATTERN)).toBe('/v1/pets/{id}/toys/{id}');
});
