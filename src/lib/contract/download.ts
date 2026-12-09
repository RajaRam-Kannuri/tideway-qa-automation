import fs from 'fs';
import path from 'path';

/**
 * Copies the contract of the system under test to `destination`, so every response is checked against what this build
 * claims. `source` is an http(s) URL (the contract the instance publishes) or a file path (a contract the team hands
 * over, for systems that do not serve one). A failure throws; the caller adds what to check (which setting to fix).
 */
export async function downloadContract(source: string, destination: string): Promise<string> {
  let text: string;
  if (/^https?:\/\//.test(source)) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`GET ${source} returned ${res.status}: cannot validate responses without the contract.`);
    text = await res.text();
  } else {
    if (!fs.existsSync(source)) throw new Error(`No contract file at ${source}.`);
    text = fs.readFileSync(source, 'utf8');
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, text);
  return text;
}
