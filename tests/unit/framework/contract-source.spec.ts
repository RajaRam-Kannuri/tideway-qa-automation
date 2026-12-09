import fs from 'fs';
import os from 'os';
import path from 'path';
import { test, expect } from '@playwright/test';
import { downloadContract } from '@tideway/lib/contract/download';

// CONTRACT_URL may be a URL or a file, so a system that does not publish its contract can still be tested.
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'contract-'));

test('a contract given as a file path is copied to where the validator reads it', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'api.yaml'), 'openapi: 3.0.3\n');
  const out = path.join(dir, 'out', 'published.yaml');
  await downloadContract(path.join(dir, 'api.yaml'), out);
  expect(fs.readFileSync(out, 'utf8')).toBe('openapi: 3.0.3\n');
});

test('a missing contract file stops the run and names the missing file', async () => {
  const dir = tmp();
  await expect(downloadContract(path.join(dir, 'nope.yaml'), path.join(dir, 'out.yaml'))).rejects.toThrow(/No contract file /);
});
