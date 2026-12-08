// Optional private settings file (KEY=value lines), for settings that hPanel's form does not take well (e.g. a
// multi-line key). It must live outside public_html and be readable only by its owner (chmod 600), or it is refused.
// Values already set in the environment win.
import { readFileSync, statSync } from 'node:fs';

export function loadEnvFile(file: string | undefined, log: (o: Record<string, unknown>) => void) {
  if (!file) return;
  let st;
  try { st = statSync(file); } catch { log({ event: 'env_file_missing', file }); return; }
  if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) {
    log({ event: 'env_file_refused', reason: 'other users can read it: run chmod 600 on it', file });
    return;
  }
  const text = readFileSync(file, 'utf8');
  let n = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    v = v.replace(/\\n/g, '\n');
    if (process.env[m[1]] === undefined) { process.env[m[1]] = v; n++; }
  }
  log({ event: 'env_file_loaded', settings: n }); // names and values are never logged
}
