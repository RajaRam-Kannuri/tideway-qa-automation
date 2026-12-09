import { test, expect } from '@playwright/test';
import { defineDefects, planted } from '@tideway/lib/known-defect';

// knownDefect must tell three outcomes apart; test.fail() alone cannot, which is how known-failure lists rot.
const DEFECTS = defineDefects({ 'EX-1': { title: 'Example defect', severity: 'minor', evidence: 'docs/example.md' } });

// EX-1 is an example, not a product defect: drop its annotation so the run summary lists only real defects.
test.afterEach(() => {
  const annotations = test.info().annotations;
  for (let i = annotations.length - 1; i >= 0; i--) if (annotations[i].type === 'known-defect') annotations.splice(i, 1);
});

test('a defect that no longer reproduces fails loudly, asking for promotion to the regular suite', async () => {
  await expect(DEFECTS.knownDefect('EX-1', /off by one/, () => expect(1).toBe(1))).rejects.toThrow(/EX-1 no longer reproduces/);
  expect(test.info().annotations).toContainEqual({ type: 'known-defect', description: 'EX-1 (minor): Example defect. Evidence: docs/example.md' });
});

test('a failure with a different symptom is a real failure, not absorbed', async () => {
  await expect(DEFECTS.knownDefect('EX-1', /off by one/, () => expect('timeout').toBe('ok'))).rejects.toThrow(/not with the documented symptom/);
});

test('the documented symptom marks the test as an expected failure', async () => {
  await DEFECTS.knownDefect('EX-1', /off by one/, () => {
    throw new Error('total is off by one');
  }).catch(() => undefined);
  expect(test.info().expectedStatus).toBe('failed');
  test.info().expectedStatus = 'passed'; // this test itself must pass
});

test('tags name the defect and the planted defects a test must catch', () => {
  expect(DEFECTS.tag('EX-1')).toBe('@known-defect:EX-1');
  expect(planted('refund-no-fee', 'dupe')).toEqual(['@planted:refund-no-fee', '@planted:dupe']);
});
