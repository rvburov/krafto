import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKraftoServer } from './app.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const host = process.env.KRAFTO_HOST ?? '127.0.0.1';
if (host !== '127.0.0.1' && host !== '::1') {
  throw new Error('KRAFTO_HOST must be the loopback address 127.0.0.1 or ::1');
}

const port = Number(process.env.KRAFTO_PORT ?? 4317);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('KRAFTO_PORT must be a valid TCP port');

const allowedOrigins = (process.env.KRAFTO_ALLOWED_ORIGINS ?? '').split(',')
  .map(value => value.trim()).filter(Boolean).map(value => {
    const origin = new URL(value);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== value) {
      throw new Error('KRAFTO_ALLOWED_ORIGINS needs exact HTTP(S) origins without trailing slashes');
    }
    return value;
  });

const server = await createKraftoServer({
  dataDirectory: resolve(root, process.env.KRAFTO_DATA_DIR ?? '.data/krafto'),
  mobileDirectory: resolve(root, process.env.KRAFTO_MOBILE_DIR ?? 'apps/mobile/dist'),
  allowedOrigins
});
server.listen(port, host);
await once(server, 'listening');
console.log(`Krafto service: http://${host === '::1' ? '[::1]' : host}:${port}/`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close());
}
