// AGENTS.md rule 1 (black-box) and rule 5 (secrets): no tool may touch the product's source,
// and nothing may read the local .env into the conversation (it holds the webhook secret).
import { block, readEvent } from './lib.mjs';

// The product's source is recognised by its repository name, wherever it is checked out.
const PRODUCT_SOURCE = [/(^|[\s/'"])tideway-app([\s/'"]|$)/i];
const DOTENV = /(^|[\s/'"=])\.env(?![.\w])/;
const READS_FILE = /\b(cat|less|more|head|tail|grep|rg|sed|awk|bat|strings|xxd|od|base64|source|\.)\s/;

const { tool_name: tool, tool_input: input = {} } = readEvent();
// Only where a tool goes (paths, commands, search roots), not what it writes: a prompt may name the folder to forbid it.
const text = [input.file_path, input.path, input.command, input.notebook_path].filter(Boolean).join('\n');

if (PRODUCT_SOURCE.some(re => re.test(text))) {
  block(
    'Tideway is tested black-box. Never read, search, build or start its source. ' +
      'Use BASE_URL, CONTRACT_URL and the /v1/test-data/* sandbox endpoints only (AGENTS.md rule 1).',
  );
}

const path = String(input.file_path ?? input.path ?? '');
if (['Read', 'Edit', 'Write', 'MultiEdit'].includes(tool) && /(^|\/)\.env$/.test(path)) {
  block('.env holds secrets. Read setting NAMES from .env.example; never open .env (AGENTS.md rule 5).');
}
if (tool === 'Bash' && DOTENV.test(input.command ?? '') && READS_FILE.test(input.command ?? '')) {
  block('.env holds secrets. Take setting names from .env.example; if a value looks wrong, ask the user to check it.');
}
