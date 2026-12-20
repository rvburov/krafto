import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:fs';
import { copyFile, rm } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';

const publicOrigin = process.env.KRAFTO_PUBLIC_ORIGIN;
const origin = new URL(publicOrigin);
if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== publicOrigin) {
  throw new Error('KRAFTO_PUBLIC_ORIGIN must be an exact HTTP(S) origin.');
}

await copyFile(new URL('./CODE-OSS-WORKSPACE.md', import.meta.url), '/workspace/README.md', constants.COPYFILE_EXCL)
  .catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });

const children = new Set();
const serviceHost = '127.0.0.1';
const servicePort = 4317;
const socketPath = '/run/krafto/service.sock';
const peers = new Set();
const gateway = createServer(client => {
  const service = createConnection({ host: serviceHost, port: servicePort });
  peers.add(client);
  const close = () => {
    peers.delete(client);
    client.destroy();
    service.destroy();
  };
  client.once('error', close);
  client.once('close', close);
  service.once('error', close);
  service.once('close', close);
  client.pipe(service).pipe(client);
});
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  gateway.close();
  for (const peer of peers) peer.destroy();
  for (const child of children) child.kill('SIGTERM');
  const timer = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 8000);
  timer.unref();
}

function launch(command, args, env = process.env) {
  const child = spawn(command, args, { stdio: 'inherit', env });
  children.add(child);
  child.once('error', error => { console.error(error); stop(1); });
  child.once('exit', () => { children.delete(child); stop(1); });
}

process.once('SIGTERM', () => stop(0));
process.once('SIGINT', () => stop(0));

try {
  launch(process.execPath, ['apps/service/dist/main.js'], {
    ...process.env, KRAFTO_ALLOWED_ORIGINS: origin.origin
  });
  await rm(socketPath, { force: true });
  if (!stopping) {
    gateway.listen(socketPath);
    await once(gateway, 'listening');
  }
  if (!stopping) {
    launch('/opt/code-oss/node', ['/opt/code-oss/out/server-main.js',
      '--host', '0.0.0.0', '--port', '3001', '--default-folder', '/workspace',
      '--server-data-dir', '/data/code-oss', '--without-connection-token'
    ]);
  }
} catch (error) {
  console.error(error);
  stop(1);
}
