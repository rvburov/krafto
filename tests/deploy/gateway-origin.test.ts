import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gatewayOriginAllowed, publicOrigin } from '../../platform/packages/workspace/src/node/gateway-origin.ts';

test('local development keeps strict HTTP same-origin checks', () => {
  assert.equal(publicOrigin(undefined), undefined);
  assert.equal(gatewayOriginAllowed('http://127.0.0.1:3001', '127.0.0.1:3001', 'http'), true);
  assert.equal(gatewayOriginAllowed('https://127.0.0.1:3001', '127.0.0.1:3001', 'http'), false);
});
test('explicit HTTPS origin works behind an HTTP reverse proxy', () => {
  const origin = publicOrigin('https://krafto.duckdns.org');
  assert.equal(gatewayOriginAllowed(origin!, 'krafto.duckdns.org', 'http', origin), true);
});
test('public origin never admits foreign origins or a different Host', () => {
  const origin = 'https://krafto.duckdns.org';
  for (const foreign of ['null', 'http://krafto.duckdns.org', 'https://evil.example', origin + '.evil.example']) {
    assert.equal(gatewayOriginAllowed(foreign, 'krafto.duckdns.org', 'http', origin), false);
  }
  assert.equal(gatewayOriginAllowed(origin, 'evil.example', 'http', origin), false);
});
test('origin configuration rejects paths, credentials and non-HTTP protocols', () => {
  for (const value of ['', 'null', 'file:///tmp', 'https://user:pass@krafto.duckdns.org',
    'https://krafto.duckdns.org/', 'https://krafto.duckdns.org?x=1']) {
    assert.throws(() => publicOrigin(value));
  }
});
