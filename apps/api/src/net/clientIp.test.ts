import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { clientIpFromHeader, isPrivateAddress } from './clientIp.ts';

describe('isPrivateAddress', () => {
  test('recognises private, loopback and mapped addresses', () => {
    for (const a of ['10.42.1.7', '172.20.0.1', '192.168.1.5', '127.0.0.1', '::1', 'fd00::1', '::ffff:10.0.0.9']) {
      assert.equal(isPrivateAddress(a), true, a);
    }
  });
  test('rejects public addresses and junk', () => {
    for (const a of ['8.8.8.8', '172.32.0.1', '2606:4700::1', '::ffff:1.1.1.1', 'nope', '']) {
      assert.equal(isPrivateAddress(a), false, a);
    }
  });
});

describe('clientIpFromHeader', () => {
  const app = express();
  app.use(clientIpFromHeader('CF-Connecting-IP'));
  app.get('/ip', (req, res) => {
    res.json({ ip: req.ip });
  });
  const server = app.listen(0, '127.0.0.1');
  const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/ip`;
  before(async () => {
    if (!server.listening) await once(server, 'listening');
  });
  after(() => server.close());

  test('uses the header when the peer is private', async () => {
    const res = await fetch(base(), { headers: { 'CF-Connecting-IP': '203.0.113.9' } });
    assert.deepEqual(await res.json(), { ip: '203.0.113.9' });
  });
  test('ignores a header that is not an IP address', async () => {
    const res = await fetch(base(), { headers: { 'CF-Connecting-IP': 'evil, 1.2.3.4' } });
    const { ip } = (await res.json()) as { ip: string };
    assert.match(ip, /127\.0\.0\.1/);
  });
  test('falls back to the socket address without the header', async () => {
    const res = await fetch(base());
    const { ip } = (await res.json()) as { ip: string };
    assert.match(ip, /127\.0\.0\.1/);
  });
});
