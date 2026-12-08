import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createKraftoServer, type ServiceOptions } from '../src/app.js';

const chatInput = { title: 'Первый чат', agentId: 'codex', connectionId: 'local' };

async function start(options: ServiceOptions) {
  const server = await createKraftoServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  return {
    port, base,
    fetch: (path: string, init?: RequestInit) => fetch(base + path, init),
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    })
  };
}

async function fixture(t: TestContext, allowedOrigins?: string[]) {
  const directory = await mkdtemp(join(tmpdir(), 'krafto-service-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options: ServiceOptions = {
    dataDirectory: join(directory, 'state'),
    mobileDirectory: join(directory, 'mobile'),
    allowedOrigins
  };
  return { directory, options };
}

function body(method: string, value: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

async function payload(response: Response, status: number) {
  assert.equal(response.status, status);
  return response.json();
}

function rawGet(port: number, path: string, headers?: Record<string, string>) {
  return new Promise<{status: number; text: string}>((resolve, reject) => {
    const incoming = request({host: '127.0.0.1', port, path, headers}, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({status: response.statusCode ?? 0, text}));
    });
    incoming.on('error', reject);
    incoming.end();
  });
}

test('persists chat, user messages and SSH metadata across restart, then deletes the chat', async t => {
  const { options } = await fixture(t);
  let service = await start(options);
  t.after(() => service.close());
  assert.deepEqual(await payload(await service.fetch('/api/health'), 200), { status: 'ok' });
  const bootstrap = await payload(await service.fetch('/api/bootstrap'), 200);
  assert.equal(bootstrap.agents[0].status, 'unconfigured');
  assert.deepEqual(bootstrap.chats, []);
  assert.deepEqual(bootstrap.capabilities, { chatPersistence: true, agentRuns: false, ssh: false, voice: false });

  const connection = await payload(await service.fetch('/api/connections', body('POST', { name: 'Рабочая машина', host: 'dev.example.test' })), 201);
  assert.equal(connection.status, 'unconfigured');
  const chat = await payload(await service.fetch('/api/chats', body('POST', {...chatInput, connectionId: connection.id})), 201);
  const path = `/api/chats/${chat.id}`;
  const renamed = await payload(await service.fetch(path, body('PATCH', { title: 'Обновлённый чат' })), 200);
  assert.equal(renamed.title, 'Обновлённый чат');
  const text = 'Сохрани строку\nи форматирование.';
  await payload(await service.fetch(path + '/messages', body('POST', { content: text })), 201);
  await service.close();

  service = await start(options);
  const persisted = await payload(await service.fetch('/api/bootstrap'), 200);
  assert.equal(persisted.chats[0].title, 'Обновлённый чат');
  assert.equal(persisted.chats[0].connectionId, connection.id);
  assert.deepEqual(persisted.connections[1], connection);
  const messages = await payload(await service.fetch(path + '/messages'), 200);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  assert.equal(messages[0].content, text);

  assert.equal((await service.fetch(path, {method: 'DELETE'})).status, 204);
  await payload(await service.fetch(path + '/messages'), 404);
  const disk = JSON.parse(await readFile(join(options.dataDirectory, 'state.json'), 'utf8'));
  assert.deepEqual(disk.chats, []);
  assert.deepEqual(disk.messages, []);
});

test('serializes concurrent messages without losing writes', async t => {
  const { options } = await fixture(t);
  const service = await start(options);
  t.after(() => service.close());
  const chat = await payload(await service.fetch('/api/chats', body('POST', chatInput)), 201);
  const path = `/api/chats/${chat.id}/messages`;
  const count = 12;
  await Promise.all(Array.from({length: count}, (_, index) =>
    service.fetch(path, body('POST', {content: `Сообщение ${index}`})).then(response => payload(response, 201))
  ));
  const saved = await payload(await service.fetch(path), 200);
  assert.equal(new Set(saved.map((message: {id: string}) => message.id)).size, count);
  assert.equal(new Set(saved.map((message: {content: string}) => message.content)).size, count);
  const disk = JSON.parse(await readFile(join(options.dataDirectory, 'state.json'), 'utf8'));
  assert.deepEqual(disk.messages, saved);
});

test('rejects invalid bodies, unsupported methods, bad routing, and over-limit JSON', async t => {
  const { options } = await fixture(t);
  const service = await start(options);
  t.after(() => service.close());
  await payload(await service.fetch('/api/chats', body('POST', {...chatInput, agentId: 'missing'})), 400);
  await payload(await service.fetch('/api/chats', body('POST', {...chatInput, ignored: 'x'})), 400);
  await payload(await service.fetch('/api/chats', { method: 'POST', body: '{}' }), 415);
  await payload(await service.fetch('/api/chats', { ...body('POST', {}), body: '{' }), 400);
  await payload(await service.fetch('/api/chats', body('POST', {title: 'x'.repeat(1024 * 1024)})), 413);
  const method = await service.fetch('/api/health', body('POST', {}));
  assert.equal(method.headers.get('allow'), 'GET');
  await payload(method, 405);
  await payload(await service.fetch('/api/connections', body('POST', {name: 'Хост', host: 'user:pass@example.test'})), 400);
  const chat = await payload(await service.fetch('/api/chats', body('POST', chatInput)), 201);
  await payload(await service.fetch(`/api/chats/${chat.id}/messages`, body('POST', { content: '  ' })), 400);
  await payload(await service.fetch(`/api/chats/${chat.id}/messages`, body('POST', { content: 'Пользователь', role: 'assistant' })), 400);
});

test('serves built mobile assets and navigation with filesystem containment', async t => {
  const { directory, options } = await fixture(t);
  const outside = join(directory, 'secret.txt');
  await mkdir(options.mobileDirectory);
  await writeFile(outside, 'never serve this');
  await writeFile(join(options.mobileDirectory, 'index.html'), '<!doctype html><title>Krafto</title>');
  await writeFile(join(options.mobileDirectory, 'manifest.webmanifest'), '{}');
  await symlink(outside, join(options.mobileDirectory, 'escape.txt'));
  const service = await start(options);
  t.after(() => service.close());

  const navigation = await service.fetch('/chats', {headers: {Accept: 'text/html'}});
  assert.equal(navigation.status, 200);
  assert.match(await navigation.text(), /<title>Krafto<\/title>/);
  const manifest = await service.fetch('/manifest.webmanifest', {method: 'HEAD'});
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get('content-type') ?? '', /^application\/manifest\+json/);
  assert.equal(await manifest.text(), '');

  await payload(await service.fetch('/escape.txt'), 404);
  await payload(await service.fetch('/assets/missing.js', {headers: {Accept: 'text/html'}}), 404);
  await payload(await service.fetch('/api/missing', {headers: {Accept: 'text/html'}}), 404);
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets%2fsecret.txt']) {
    const result = await rawGet(service.port, path);
    assert.equal(result.status, 400);
    assert.doesNotMatch(result.text, /never serve this/);
  }
});

test('restricts Host and Origin and allows explicit development preflight', async t => {
  const origin = 'http://localhost:5174';
  const { options } = await fixture(t, [origin]);
  const service = await start(options);
  t.after(() => service.close());

  const denied = await rawGet(service.port, '/api/bootstrap', {Host: '127.attacker.example'});
  assert.equal(denied.status, 403);
  await payload(await service.fetch('/api/bootstrap', {headers: {Origin: 'https://outside.test'}}), 403);
  assert.equal((await service.fetch('/api/bootstrap', {headers: {Origin: service.base}})).status, 200);
  const preflight = await service.fetch('/api/chats', {
    method: 'OPTIONS',
    headers: {Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'Content-Type'}
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /POST/);
});

test('startup preserves an unsupported state file for recovery', async t => {
  const { options } = await fixture(t);
  await mkdir(options.dataDirectory);
  const stateFile = join(options.dataDirectory, 'state.json');
  const prior = '{"version":2,"chats":[]}';
  await writeFile(stateFile, prior);
  await assert.rejects(createKraftoServer(options), /Unsupported Krafto data file format/);
  assert.equal(await readFile(stateFile, 'utf8'), prior);
});
