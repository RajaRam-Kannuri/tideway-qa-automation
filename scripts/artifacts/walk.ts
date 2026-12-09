// Visits every artifact a run produces, including entries inside trace zips and the zip the HTML report embeds.
import fs from 'fs';
import path from 'path';
import { isText, readZip, writeZip, type ZipEntry } from './zip.ts';

const EMBEDDED = /(data:application\/zip;base64,)([A-Za-z0-9+/=]+)/g;

export type Visit = (text: string, where: string) => string | undefined;

/** visit(text, where) returns replacement text, or undefined to leave it. Files are rewritten only when `write` is set. */
export function walkArtifacts(dir: string, visit: Visit, { write }: { write: boolean }): number {
  const files = fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true })
        .map(f => path.join(dir, String(f)))
        .filter(f => fs.statSync(f).isFile())
    : [];
  const zipText = (buf: Buffer, where: string): Buffer | undefined => {
    let changed = false;
    const entries = readZip(buf).map((e: ZipEntry) => {
      if (!isText(e.name, e.data)) return e;
      const out = visit(e.data.toString('utf8'), `${where} › ${e.name}`);
      if (out === undefined) return e;
      changed = true;
      return { ...e, data: Buffer.from(out, 'utf8') };
    });
    return changed ? writeZip(entries) : undefined;
  };
  for (const file of files) {
    const rel = path.relative(dir, file);
    const buf = fs.readFileSync(file);
    if (file.endsWith('.zip')) {
      const out = zipText(buf, rel);
      if (out && write) fs.writeFileSync(file, out);
      continue;
    }
    if (!isText(file, buf)) continue;
    let text = buf.toString('utf8');
    let changed = false;
    text = text.replace(EMBEDDED, (all: string, prefix: string, b64: string) => {
      const out = zipText(Buffer.from(b64, 'base64'), `${rel} (embedded report data)`);
      if (!out) return all;
      changed = true;
      return prefix + out.toString('base64');
    });
    const out = visit(text, rel);
    if (out !== undefined) {
      text = out;
      changed = true;
    }
    if (changed && write) fs.writeFileSync(file, text);
  }
  return files.length;
}
