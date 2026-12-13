'use strict';

jest.mock('../src/modules/db', () => ({ pool: { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) } }));

// GHSA-jj2p-pj69-3x7w: lookups spend server OMDB/TMDB keys and Ollama compute,
// so they need auth plus a tight per-user limit (tighter than the default).
describe('lookup routes: auth and per-user rate limit', () => {
  let server, base, cookieA, cookieB;
  const ENV_KEYS = ['AUTH_DISABLED', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'JWT_SECRET'];
  const savedEnv = {};
  beforeAll(async () => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    jest.resetModules();
    delete process.env.AUTH_DISABLED;
    process.env.GOOGLE_CLIENT_ID = 'id';
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    process.env.JWT_SECRET = 'test-jwt-secret';
    const { mintJWT } = require('../src/modules/auth');
    cookieA = `vhs_token=${mintJWT({ sub: 'user-a', email: 'a@example.test' })}`;
    cookieB = `vhs_token=${mintJWT({ sub: 'user-b', email: 'b@example.test' })}`;
    const { app } = require('../src/server');
    await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    await new Promise(r => server.close(r));
    // Put back what the suite found; delete only what was unset before.
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  // No title: the handler answers 400 locally without any upstream call.
  const lookup = cookie => fetch(base + '/api/lookup', { headers: { cookie } });

  it('rejects anonymous lookups with 401', async () => {
    expect((await fetch(base + '/api/lookup?title=Alien')).status).toBe(401);
    expect((await fetch(base + '/api/lookup/barcode/012345678905')).status).toBe(401);
  });

  it('allows 20 per user per minute, then answers 429 with a JSON body', async () => {
    for (let i = 0; i < 20; i++) expect((await lookup(cookieA)).status).toBe(400);
    const res = await lookup(cookieA);
    expect(res.status).toBe(429);
    expect(res.headers.get('content-type')).toMatch(/json/);
    const body = await res.json();
    expect(body.error).toBe('rate_limited');
    expect(body.retryAfter).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers.get('retry-after'))).toBe(body.retryAfter);
    expect(body.message).toMatch(/try again in \d+s/);
  });

  it('shares the budget with the barcode route for the same user', async () => {
    const res = await fetch(base + '/api/lookup/barcode/012345678905', { headers: { cookie: cookieA } });
    expect(res.status).toBe(429);
  });

  it('does not throttle a second signed-in user on the same IP', async () => {
    expect((await lookup(cookieB)).status).toBe(400);
  });
});
