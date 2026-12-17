'use strict';

// End-to-end check of the tunnel rate-limit setup: supertest connects from loopback, so
// TRUST_PROXY=loopback stands in for "the request came from the trusted cloudflared peer"
// and TRUST_PROXY=172.31.250.2 for "a direct request from anyone else".
const express = require('express');
const request = require('supertest');
const { applyTrustProxy, createPublicMetaLimiter } = require('../src/modules/routes/public-meta');

function appWith(trustProxy) {
  const app = express();
  applyTrustProxy(app, trustProxy);
  app.get('/meta', createPublicMetaLimiter(2, 'test'), (req, res) => res.json({ ip: req.ip }));
  return app;
}

const hit = (app, xff) => {
  const r = request(app).get('/meta');
  return xff ? r.set('X-Forwarded-For', xff) : r;
};

describe('TRUST_PROXY and per-IP budgets', () => {
  it('gives two clients behind the trusted tunnel their own budgets', async () => {
    const app = appWith('loopback');
    for (let i = 0; i < 2; i++) expect((await hit(app, '203.0.113.10')).status).toBe(200);
    expect((await hit(app, '203.0.113.10')).status).toBe(429);
    const other = await hit(app, '198.51.100.7');
    expect(other.status).toBe(200);
    expect(other.body.ip).toBe('198.51.100.7');
  });

  it('ignores a spoofed X-Forwarded-For on a direct (untrusted) request', async () => {
    const app = appWith('172.31.250.2');
    const first = await hit(app, '203.0.113.10');
    expect(first.status).toBe(200);
    expect(first.body.ip).not.toBe('203.0.113.10');
    expect((await hit(app, '198.51.100.1')).status).toBe(200);
    // Rotating the spoofed header does not buy a fresh budget: same socket, same key.
    expect((await hit(app, '198.51.100.2')).status).toBe(429);
  });

  it('without TRUST_PROXY the forwarded header is ignored', async () => {
    const res = await hit(appWith(undefined), '203.0.113.10');
    expect(res.body.ip).not.toBe('203.0.113.10');
  });

  it('refuses to trust every proxy', () => {
    expect(() => appWith('true')).toThrow(/not true/);
    expect(() => appWith('10.0.0.1, *')).toThrow(/not true/);
  });
});
