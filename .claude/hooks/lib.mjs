// Shared by the hooks: read the tool call Claude Code sends on stdin, and block it with a reason.
// Exit code 2 blocks the tool call and shows stderr to Claude, so it can correct course.
import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';

export function projectPath(file, root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()) {
  return relative(root, resolve(root, file)).split(sep).join('/');
}

export function readEvent() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

export function block(reason) {
  process.stderr.write(`Blocked by .claude/hooks: ${reason}\n`);
  process.exit(2);
}

/** The text a Write, Edit or MultiEdit call would put into the file. */
export function newText(input = {}) {
  if (typeof input.content === 'string') return input.content;
  if (typeof input.new_string === 'string') return input.new_string;
  if (Array.isArray(input.edits)) return input.edits.map(e => e.new_string ?? '').join('\n');
  return '';
}
