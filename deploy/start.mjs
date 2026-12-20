import { spawn } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = new URL(process.env.KRAFTO_PUBLIC_ORIGIN);
if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== process.env.KRAFTO_PUBLIC_ORIGIN) {
  throw new Error('KRAFTO_PUBLIC_ORIGIN must be an exact HTTP(S) origin.');
}
process.env.THEIA_HOSTS = origin.host;
await mkdir('/workspace', { recursive: true });
await copyFile(path.join(root, 'deploy/WORKSPACE.md'), '/workspace/README.md', 1).catch(error => {
  if (error.code !== 'EEXIST') throw error;
});
const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
  const timer = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 8000);
  timer.unref();
}
function launch(script, args, cwd) {
  const child = spawn(process.execPath, [script, ...args], { cwd, stdio: 'inherit', env: process.env });
  children.add(child);
  child.on('error', error => { console.error(error); stop(1); });
  child.on('exit', () => { children.delete(child); if (!stopping) stop(1); });
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
launch(path.join(root, 'apps/service/dist/main.js'), [], root);
try {
  let ready = false;
  for (let attempt = 0; attempt < 50 && !stopping; attempt++) {
    try {
      const response = await fetch('http://127.0.0.1:4317/api/health', { signal: AbortSignal.timeout(500) });
      ready = response.ok && (await response.json()).status === 'ok';
      if (ready) break;
    } catch { /* Wait for the local service. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!ready || stopping) throw new Error('Krafto service did not become ready.');
  launch(path.join(root, 'platform/apps/browser/lib/backend/main.js'),
    ['/workspace', '--hostname', '0.0.0.0', '--port', '3001'], path.join(root, 'platform/apps/browser'));
} catch (error) {
  console.error(error);
  stop(1);
}
