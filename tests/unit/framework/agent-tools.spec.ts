import { spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import YAML from 'yaml';

const agentDir = path.resolve(__dirname, '../../../.claude');

test('agent, command and skill descriptions have valid YAML frontmatter', () => {
  for (const name of globSync(['agents/*.md', 'commands/*.md', 'skills/*/SKILL.md'], { cwd: agentDir })) {
    const content = readFileSync(path.join(agentDir, name), 'utf8');
    const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(content);
    expect(YAML.parse(header?.[1] ?? ''), name).toMatchObject({ description: expect.any(String) });
  }
});

test('the edit guard enforces test rules in a renamed checkout', () => {
  const root = test.info().outputPath('renamed-checkout');
  const guard = (file: string, content: string) =>
    spawnSync(process.execPath, [path.join(agentDir, 'hooks/guard-test-rules.mjs')], {
      env: { CLAUDE_PROJECT_DIR: root },
      input: JSON.stringify({ tool_input: { file_path: path.join(root, file), content } }),
    }).status;
  expect(guard('tests/api/example.spec.ts', 'test.skip(')).toBe(2);
  expect(guard('tests/api/example.spec.ts', 'test(')).toBe(0);
  expect(guard('../another-checkout/tests/api/example.spec.ts', 'test.skip(')).toBe(0);
});
