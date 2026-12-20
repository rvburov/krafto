const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { request } = require('playwright-core');
const baseURL = process.env.KRAFTO_WEB_URL;
const origin = new URL(baseURL).origin;
const fixture = '/workspace/.krafto-deployment-check.json';

async function main() {
  const anonymous = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
  for (const endpoint of ['/', '/krafto-gateway/', '/krafto-gateway/api/bootstrap', '/services?EIO=4&transport=polling']) {
    const response = await anonymous.get(endpoint);
    assert.equal(response.status(), 401, `Anonymous access blocked: ${endpoint}`);
  }
  const badPassword = await request.newContext({ baseURL, ignoreHTTPSErrors: true,
    httpCredentials: { username: process.env.KRAFTO_HTTP_USERNAME, password: 'incorrect-test-password', send: 'always' } });
  assert.equal((await badPassword.get('/')).status(), 401);
  await badPassword.dispose();
  await anonymous.dispose();
  const api = await request.newContext({ baseURL, ignoreHTTPSErrors: true,
    httpCredentials: { username: process.env.KRAFTO_HTTP_USERNAME, password: process.env.KRAFTO_HTTP_PASSWORD, send: 'always' } });
  try {
    const bootstrap = await api.get('/krafto-gateway/api/bootstrap');
    assert.equal(bootstrap.status(), 200);
    for (const foreign of ['https://evil.example', 'null', origin.replace('https:', 'http:')]) {
      assert.equal((await api.post('/krafto-gateway/api/chats', {
        headers: { Origin: foreign }, data: { title: 'must not exist', agentId: 'codex', connectionId: 'local' }
      })).status(), 403);
    }
    assert.equal((await api.get('/krafto-gateway/api/bootstrap', {
      headers: { 'Sec-Fetch-Site': 'cross-site' }
    })).status(), 403);
    assert.equal((await api.get('/krafto-gateway/api/bootstrap', {
      headers: { 'Sec-Fetch-Site': 'same-site' }
    })).status(), 403);
    const phase = process.argv[2];
    if (phase === 'before') {
      const title = 'Krafto restart check ' + randomUUID();
      const response = await api.post('/krafto-gateway/api/chats', {
        headers: { Origin: origin }, data: { title, agentId: 'codex', connectionId: 'local' }
      });
      assert.equal(response.status(), 201, 'Same-origin HTTPS write must work through proxy');
      const chat = await response.json();
      const message = 'Сохранение чата после пересоздания контейнера: ' + randomUUID();
      assert.equal((await api.post(`/krafto-gateway/api/chats/${chat.id}/messages`, {
        headers: { Origin: origin }, data: { content: message }
      })).status(), 201);
      await fs.writeFile(fixture, JSON.stringify({ id: chat.id, title, message }));
      console.log('Proxy passed: password protection, rejected foreign origins, HTTPS same-origin chat write. Restart fixture saved.');
    } else if (phase === 'after') {
      const expected = JSON.parse(await fs.readFile(fixture, 'utf8'));
      const chat = await api.get(`/krafto-gateway/api/chats/${expected.id}`);
      assert.equal(chat.status(), 200);
      assert.equal((await chat.json()).title, expected.title);
      const messages = await api.get(`/krafto-gateway/api/chats/${expected.id}/messages`);
      assert.equal(messages.status(), 200);
      assert.deepEqual((await messages.json()).map(m => m.content), [expected.message]);
      assert.equal((await api.delete(`/krafto-gateway/api/chats/${expected.id}`, { headers: { Origin: origin } })).status(), 204);
      await fs.unlink(fixture);
      console.log('Persistence passed: workspace file, chat and message survived container recreation. Test chat removed.');
    } else throw new Error('Expected before or after');
  } finally { await api.dispose(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
