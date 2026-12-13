'use strict';

jest.mock('../src/modules/db', () => ({ pool: { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) } }));

// GHSA-jj2p-pj69-3x7w: lookups spend server OMDB/TMDB keys and Ollama compute,
// so they need auth plus a tight per-user limit (tighter than the default).
describe('lookup routes: auth and per-user rate limit', () => {
  let server, base, cookie;
  beforeAll(async () => {
    jest.resetModules();
    delete process.env.AUTH_DISABLED;
    process.env.GOOGLE_CLIENT_ID = 'id';
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    process.env.JWT_SECRET = 'test-jwt-secret';
    const { mintJWT } = require('../src/modules/auth');
    cookie = `vhs_token=${mintJWT({ sub: 'user-a', email: 'a@example.test' })}`;
    const { app } = require('../src/server');
    await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    await new Promise(r => server.close(r));
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.JWT_SECRET;
    process.env.AUTH_DISABLED = '1';
  });

  it('rejects anonymous lookups with 401', async () => {
    expect((await fetch(base + '/api/lookup?title=Alien')).status).toBe(401);
    expect((await fetch(base + '/api/lookup/barcode/012345678905')).status).toBe(401);
  });

  it('rate limits a signed-in user well below the default 100/min', async () => {
    const statuses = [];
    for (let i = 0; i < 40; i++) {
      // No title: handler answers 400 locally without any upstream call.
      statuses.push((await fetch(base + '/api/lookup', { headers: { cookie } })).status);
    }
    expect(statuses).toContain(429);
  });
});
