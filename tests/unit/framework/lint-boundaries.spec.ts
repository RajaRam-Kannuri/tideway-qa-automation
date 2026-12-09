import path from 'path';
import { test, expect } from '@playwright/test';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

// The folder rules are enforced, not just documented: each one is proven here with a deliberate violation,
// and the allowed directions are proven with a clean import so a rule that matches everything cannot pass.
const root = path.resolve(__dirname, '..', '..', '..');
const RULES = ['no-restricted-imports', 'no-restricted-syntax', 'no-restricted-properties'];
const lint = async (code: string, file: string) => {
  const eslint = new ESLint({ cwd: root, overrideConfig: [{ files: ['**/violation*.ts'], ...tseslint.configs.disableTypeChecked }] });
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return result.messages.filter(m => RULES.includes(m.ruleId ?? '')).map(m => m.message);
};
const imports = (...specifiers: string[]) => specifiers.map((s, i) => `import * as m${i} from '${s}';\nexport { m${i} };\n`).join('');
const DOWNWARD = expect.stringContaining('dependencies point downward');

test.describe.configure({ timeout: 60_000 });

test('utils is pure TypeScript: it may not import lib, helpers, data or Playwright, by relative path or alias', async () => {
  const code = imports('../lib/settings', '@tideway/helpers/problem', '../data/golden', '@playwright/test');
  expect(await lint(code, 'src/utils/violation.ts')).toEqual([DOWNWARD, DOWNWARD, DOWNWARD, DOWNWARD]);
  expect(await lint(imports('../../lib/http/api-response'), 'src/utils/expected/violation.ts')).toEqual([DOWNWARD]);
  expect(await lint(imports('../money/money', './product'), 'src/utils/constants/violation.ts')).toEqual([]);
});

test('lib may not import helpers, data, pages, components or fixtures', async () => {
  const code = imports('../helpers/problem', '../data/golden', '@tideway/pages/BasePage', '../components/Navigation', '../fixtures');
  expect(await lint(code, 'src/lib/violation.ts')).toEqual([DOWNWARD, DOWNWARD, DOWNWARD, DOWNWARD, DOWNWARD]);
  expect(await lint(imports('../http/call-log', '../../utils/money/money', '@playwright/test'), 'src/lib/reporting/violation.ts')).toEqual([]);
});

test('lib/redaction is self-contained: it imports nothing outside lib/redaction', async () => {
  const message = expect.stringContaining('lib/redaction is generic');
  expect(await lint(imports('../settings', '../../utils/text', './redactor'), 'src/lib/redaction/violation.ts')).toEqual([message, message]);
  expect(await lint(imports('./load-rules'), 'src/lib/redaction/violation.ts')).toEqual([]);
});

test('data may not import helpers, pages or fixtures', async () => {
  expect(await lint(imports('../helpers/problem', '@tideway/pages/AppPage', '../fixtures'), 'src/data/violation.ts')).toEqual([DOWNWARD, DOWNWARD, DOWNWARD]);
  expect(await lint(imports('../lib/factory', '../utils/constants/cards'), 'src/data/violation.ts')).toEqual([]);
});

test('helpers may not import pages, components or fixtures', async () => {
  const code = imports('../../pages/AppPage', '@tideway/components/CardForm', '../../fixtures/api.fixture');
  expect(await lint(code, 'src/helpers/api/violation.ts')).toEqual([DOWNWARD, DOWNWARD, DOWNWARD]);
  expect(await lint(imports('../../lib/http/api-service', '../../data/card.factory', '../../utils/types'), 'src/helpers/api/violation.ts')).toEqual([]);
});

test('components may not import pages, helpers or data; pages may not import helpers or data', async () => {
  expect(await lint(imports('../pages/BasePage', '../helpers/problem', '@tideway/data/golden'), 'src/components/violation.ts')).toEqual([
    DOWNWARD,
    DOWNWARD,
    DOWNWARD,
  ]);
  expect(await lint(imports('../helpers/problem', '../data/golden'), 'src/pages/violation.ts')).toEqual([DOWNWARD, DOWNWARD]);
  expect(await lint(imports('../components/CardForm', './BasePage', '../lib/step', '../utils/text'), 'src/pages/violation.ts')).toEqual([]);
});

test('framework code may not import tests', async () => {
  expect(await lint(imports('../../tests/unit/golden.spec'), 'src/fixtures/violation.ts')).toEqual([expect.stringContaining('must not import tests')]);
});

test('artifact scripts are generic: they may import src/lib/redaction and nothing else from src', async () => {
  const message = expect.stringContaining('may import only src/lib/redaction');
  const code = imports('../../src/lib/settings', '../../src/utils/text', '@tideway/lib/redaction/redactor', '../../src/lib/redaction/redactor.ts', './zip.ts');
  expect(await lint(code, 'scripts/artifacts/violation.ts')).toEqual([message, message, message]);
});

test('tests import only the fixtures and the testkit', async () => {
  const code = imports(
    '@tideway/utils/constants/corridors',
    '../../src/helpers/problem',
    '@tideway/fixtures',
    '@tideway/fixtures/ui.fixture',
    '@tideway/testkit',
  );
  expect(await lint(code, 'tests/api/violation.spec.ts')).toEqual([expect.stringContaining('@tideway/testkit'), expect.stringContaining('@tideway/testkit')]);
});

test('nothing may import product source', async () => {
  const blackBox = expect.stringContaining('Black-box');
  expect(await lint(imports('../../tideway-app/src/engine'), 'src/helpers/violation.ts')).toEqual([blackBox]);
  expect(await lint(imports('../../../tideway-app/src/engine'), 'src/utils/money/violation.ts')).toEqual([blackBox]);
  expect(await lint(imports('../../tideway-app/src/engine'), 'tests/api/violation.spec.ts')).toEqual(expect.arrayContaining([blackBox]));
});

test('tests may not use literal IDs, literal idempotency keys or CSS-id locators', async () => {
  const code = [
    "import { test } from '@tideway/fixtures';",
    "test('x', async ({ page, customer }) => {",
    "  await customer.transfers.getRaw('trf_abc');",
    "  await customer.raw('POST', '/v1/x', {}, { 'idempotency-key': 'fixed' });",
    "  await page.locator('#sAmount').fill('1');",
    '});',
  ].join('\n');
  expect(await lint(code, 'tests/api/violation.spec.ts')).toEqual([
    expect.stringContaining('No literal resource IDs'),
    expect.stringContaining('No literal idempotency keys'),
    expect.stringContaining('No CSS-id locators'),
  ]);
});

test('only the settings module reads process.env', async () => {
  expect(await lint('export const u = process.env.BASE_URL;\n', 'src/helpers/violation.ts')).toEqual([expect.stringContaining('src/lib/settings.ts')]);
  expect(await lint('export const u = process.env.BASE_URL;\n', 'scripts/violation.ts')).toEqual([expect.stringContaining('src/lib/settings.ts')]);
});
