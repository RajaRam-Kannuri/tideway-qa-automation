// Lint exists to catch the mistakes that make a test suite lie or rot, not to police style (Prettier does that):
//   - architecture: each src/ folder may import only what is below it (see AGENTS.md and the README's Design section)
//   - a missing await lets a test finish before its assertion runs
//   - an assertion inside an if can silently never run
//   - a hard-coded event ID or idempotency key collides across parallel workers and --repeat-each runs
//   - a CSS-id locator or a sleep in a test hides an accessibility defect or a timing assumption
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';

const PRODUCT_SOURCE = { group: ['**/tideway-app', '**/tideway-app/**', 'tideway-app', 'tideway-app/**'], message: 'Black-box: never import product source.' };
const TESTS = { group: ['**/tests', '**/tests/**'], message: 'Framework code must not import tests.' };
const restrictImports = (...patterns) => ['error', { patterns: [PRODUCT_SOURCE, ...patterns] }];

// Matches an import of a src/ folder (or src/testkit) written as a relative path at any depth or as an @tideway alias.
// No subfolder anywhere in src/ shares a name with a top-level folder, so '**/<folder>' cannot match by accident.
const folders = (...names) => names.flatMap(f => [`**/${f}`, `**/${f}/**`, `@tideway/${f}`, `@tideway/${f}/**`]);
const mayNotImport = (who, forbidden, extra = []) => ({
  group: [...folders(...forbidden), ...extra],
  message: `${who} may not import ${forbidden.join(', ')}${extra.length ? ' or Playwright' : ''}: dependencies point downward (see AGENTS.md).`,
});

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'test-results/**', 'reports/**', 'scripts/**/*.mjs', 'eslint.config.mjs', 'tests/unit/framework/fixtures/**'],
  },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'off', // bodies of deliberately malformed requests are untyped by nature
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/require-await': 'off',
      'no-empty-pattern': 'off', // Playwright fixtures take ({}, use)
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-restricted-imports': restrictImports(),
      'no-restricted-properties': ['error', { object: 'process', property: 'env', message: 'Read settings in src/lib/settings.ts only.' }],
    },
  },
  // ------------------------------------------------------------------ folder rules
  // utils ← lib ← data ← helpers;  utils, lib ← components ← pages;  everything ← fixtures, testkit ← tests
  {
    files: ['src/utils/**/*.ts'],
    rules: {
      'no-restricted-imports': restrictImports(
        mayNotImport(
          'utils is pure TypeScript and',
          ['lib', 'data', 'helpers', 'components', 'pages', 'fixtures', 'testkit'],
          ['@playwright/test', '@playwright/test/**'],
        ),
        TESTS,
      ),
    },
  },
  {
    files: ['src/lib/**/*.ts'],
    rules: { 'no-restricted-imports': restrictImports(mayNotImport('lib', ['data', 'helpers', 'components', 'pages', 'fixtures', 'testkit']), TESTS) },
  },
  {
    files: ['src/lib/redaction/**/*.ts'],
    rules: {
      'no-restricted-imports': restrictImports({
        group: ['../*', '../**', '@tideway/*', '@tideway/**'],
        message: 'lib/redaction is generic and self-contained: it imports only within lib/redaction.',
      }),
    },
  },
  {
    files: ['src/data/**/*.ts'],
    rules: { 'no-restricted-imports': restrictImports(mayNotImport('data', ['helpers', 'components', 'pages', 'fixtures', 'testkit']), TESTS) },
  },
  {
    files: ['src/helpers/**/*.ts'],
    rules: { 'no-restricted-imports': restrictImports(mayNotImport('helpers', ['components', 'pages', 'fixtures', 'testkit']), TESTS) },
  },
  {
    files: ['src/components/**/*.ts'],
    rules: { 'no-restricted-imports': restrictImports(mayNotImport('components', ['pages', 'data', 'helpers', 'fixtures', 'testkit']), TESTS) },
  },
  {
    files: ['src/pages/**/*.ts'],
    rules: { 'no-restricted-imports': restrictImports(mayNotImport('pages', ['data', 'helpers', 'fixtures', 'testkit']), TESTS) },
  },
  {
    files: ['src/fixtures/**/*.ts', 'src/testkit.ts'],
    rules: { 'no-restricted-imports': restrictImports(TESTS) },
  },
  {
    files: ['src/lib/settings.ts', 'src/utils/define-settings.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  // ------------------------------------------------------------------ scripts
  {
    files: ['scripts/artifacts/**/*.ts'],
    rules: {
      'no-restricted-imports': restrictImports({
        group: ['**/src/*', '!**/src/lib', '**/src/lib/*', '!**/src/lib/redaction', '@tideway/*', '@tideway/**', '**/tests', '**/tests/**'],
        message: 'Artifact scripts are generic: they may import only src/lib/redaction.',
      }),
    },
  },
  {
    files: ['scripts/global-setup.ts'],
    extends: [playwright.configs['flat/recommended']],
    rules: {
      'no-restricted-imports': restrictImports(mayNotImport('Global setup', ['components', 'pages', 'fixtures', 'testkit']), TESTS),
      'playwright/expect-expect': 'off', // setup asserts by throwing with an explanation
    },
  },
  // ------------------------------------------------------------------ tests
  {
    files: ['tests/**/*.ts'],
    ignores: ['tests/unit/framework/**'],
    extends: [playwright.configs['flat/recommended']],
    rules: {
      'no-restricted-imports': restrictImports({
        group: ['@tideway/*', '!@tideway/fixtures', '!@tideway/fixtures/ui.fixture', '!@tideway/testkit', '**/src/**'],
        message: 'Tests import only @tideway/fixtures, @tideway/fixtures/ui.fixture and @tideway/testkit.',
      }),
      'playwright/missing-playwright-await': 'error',
      'playwright/no-conditional-expect': 'error',
      'playwright/no-conditional-in-test': 'off', // table rows legitimately differ in a setup step; assertions may not
      'playwright/valid-test-tags': 'off', // tags are built from table rows; the rule only accepts literals
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-skipped-test': 'error',
      'playwright/no-focused-test': 'error',
      'playwright/no-raw-locators': 'off',
      'playwright/expect-expect': [
        'error',
        {
          assertFunctionNames: [
            'expectAmounts',
            'expectPostings',
            'expectQuoteMatches',
            'expectNoFinancialChange',
            'expectBalancedPerCurrency',
            'knownDefect',
            'waitForStatus',
            'expectWorkedExample',
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^(evt|trf|po|pm|rcp|acc)_[a-z]/]',
          message: 'No literal resource IDs: they collide across workers and repeats. Use partner.newEventId() or uniqueId().',
        },
        { selector: "Property[key.name='key'] > Literal.value", message: 'No literal idempotency keys: use perTestKey(label).' },
        { selector: "Property[key.value='idempotency-key'] > Literal.value", message: 'No literal idempotency keys: use perTestKey(label).' },
        {
          selector: 'CallExpression[callee.property.name=/^(locator|fill|click|check|selectOption|waitForSelector)$/] > Literal[value=/^#/]',
          message: 'No CSS-id locators in tests: use a page object with role/label locators.',
        },
      ],
    },
  },
  {
    files: ['tests/unit/framework/**/*.ts'],
    extends: [playwright.configs['flat/recommended']],
    rules: { 'playwright/no-conditional-expect': 'error', 'playwright/no-skipped-test': 'error', 'playwright/no-focused-test': 'error' },
  },
);
