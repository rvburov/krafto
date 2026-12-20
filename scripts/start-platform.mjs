import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { codeOssRuntime } from './code-oss.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
if (existsSync('.env')) process.loadEnvFile('.env');
const target = process.argv[2];
const theia = process.argv[3] === '--theia';
if (!['web', 'electron', 'mobile'].includes(target)) throw new Error('Expected web, electron or mobile.');

const major = Number(process.versions.node.split('.')[0]);
if (major !== 24) throw new Error('Use Node.js 24 LTS.');

const npmCli = process.env.npm_execpath;
const yarnCli = path.join(root, 'node_modules/yarn/bin/yarn.js');
if (!npmCli || (theia && !existsSync(yarnCli))) throw new Error('Run npm ci, then launch with npm run.');

const servicePort = Number(process.env.KRAFTO_PORT ?? '4317');
if (!Number.isInteger(servicePort) || servicePort < 1 || servicePort > 65535) throw new Error('KRAFTO_PORT must be a valid port.');
const serviceHost = process.env.KRAFTO_HOST ?? '127.0.0.1';
if (!['127.0.0.1', '::1'].includes(serviceHost)) throw new Error('KRAFTO_HOST must be 127.0.0.1 or ::1.');
const serviceOrigin = `http://${serviceHost === '::1' ? '[::1]' : serviceHost}:${servicePort}`;
const environment = {
  ...process.env,
  KRAFTO_HOST: serviceHost,
  KRAFTO_SERVICE_URL: process.env.KRAFTO_SERVICE_URL ?? serviceOrigin,
  KRAFTO_MOBILE_DIR: process.env.KRAFTO_MOBILE_DIR ?? path.join(root, 'apps/mobile/dist'),
  THEIA_CONFIG_DIR: process.env.THEIA_CONFIG_DIR ?? path.join(root, '.data/theia', target)
};
if (target === 'mobile') {
  environment.KRAFTO_ALLOWED_ORIGINS = [
    environment.KRAFTO_ALLOWED_ORIGINS,
    'http://127.0.0.1:5174',
    'http://localhost:5174'
  ].filter(Boolean).join(',');
}
const children = new Set();
let stopping = false;

function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid) continue;
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-child.pid, 'SIGTERM');
    } catch {
      // A child may have exited just before cleanup.
    }
  }
  process.exitCode = exitCode;
}

function launchProcess(command, args, supervise = false) {
  const child = spawn(command, args, {
    cwd: root, env: environment, stdio: 'inherit', detached: process.platform !== 'win32'
  });
  children.add(child);
  const result = new Promise((resolve, reject) => {
    child.once('error', error => { children.delete(child); reject(error); if (supervise) stop(1); });
    child.once('exit', (code, signal) => {
      children.delete(child);
      if (!stopping && supervise) stop(code ?? (signal ? 1 : 0));
      if (code === 0 || stopping) resolve();
      else reject(new Error(`A platform process exited with ${signal ?? code}.`));
    });
  });
  if (supervise) result.catch(error => { console.error(error.message); stop(1); });
  return result;
}

function launch(script, args, supervise = false) {
  return launchProcess(process.execPath, [script, ...args], supervise);
}

async function checkPort(port, host) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error(`Port ${port} on ${host} is in use. Stop the existing Krafto service or choose KRAFTO_PORT.`)));
    probe.listen(port, host, () => probe.close(resolve));
  });
}

async function waitForService() {
  const deadline = Date.now() + 15_000;
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch(`${serviceOrigin}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).status === 'ok') return;
    } catch { /* Service is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Krafto service did not become ready.');
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('exit', () => stop(process.exitCode ?? 0));

try {
  await checkPort(servicePort, environment.KRAFTO_HOST);
  await launch(npmCli, ['run', 'build:foundation']);
  if (stopping) process.exit(0);
  const runtime = target !== 'mobile' && !theia ? codeOssRuntime(target) : undefined;
  if (runtime && !existsSync(runtime.command)) throw new Error(`Run npm run build:${target} first.`);
  if (target !== 'mobile' && theia) {
    if (!existsSync('platform/node_modules/@theia/cli')) throw new Error('Run npm run setup:theia first.');
    const entry = target === 'web' ? 'platform/apps/browser/lib/backend/main.js' : 'platform/apps/electron/lib/backend/electron-main.js';
    if (!existsSync(entry)) await launch(yarnCli, ['--cwd', 'platform', target === 'web' ? 'build:web' : 'build:desktop']);
  }
  if (stopping) process.exit(0);
  launch(path.join(root, 'apps/service/dist/main.js'), [], true);
  await waitForService();
  console.log(`Krafto PWA and API: ${serviceOrigin}`);
  if (target === 'mobile') {
    launch(npmCli, ['run', 'dev', '--workspace', '@krafto/mobile', '--', '--host', '127.0.0.1'], true);
  } else if (runtime) {
    const workspace = path.resolve(process.env.KRAFTO_WORKSPACE ?? root);
    const profile = path.join(root, '.data/code-oss', target);
    const args = target === 'web'
      ? ['--host', '127.0.0.1', '--port', '3001', '--default-folder', workspace, '--server-data-dir', profile]
      : ['--user-data-dir', profile, workspace];
    launchProcess(runtime.command, [...runtime.args, ...args], true);
  } else {
    launch(yarnCli, ['--cwd', 'platform', target === 'web' ? 'start:web' : 'start:desktop'], true);
  }
} catch (error) {
  console.error(error.message);
  stop(1);
}
