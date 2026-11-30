'use strict';
// Per-user daily limits on AI scans and lookups.

const request = require('supertest');
const jwt = require('jsonwebtoken');

const mockQuery = jest.fn();
jest.mock('pg', () => ({ Pool: jest.fn(() => ({ query: mockQuery })) }));
jest.mock('http-proxy-middleware', () => ({ createProxyMiddleware: () => (_q, _s, next) => next() }));

const mockPingOllama = jest.fn();
const mockCallOllamaServer = jest.fn();
jest.mock('../src/modules/ollama', () => ({
  callOllamaServer: (...args) => mockCallOllamaServer(...args),
  pingOllama: (...args) => mockPingOllama(...args),
  resolveOllamaUrl: jest.fn().mockResolvedValue('http://ollama:11434'),
}));

// Configured eBay, so the valuation route reaches the limit check.
const mockValuateTitle = jest.fn();
jest.mock('../src/modules/ebay', () => ({
  isConfigured: () => true,
  valuateTitle: (...args) => mockValuateTitle(...args),
}));

process.env.DATABASE_URL ='postgresql://test:test@localhost/test';
process.env.GOOGLE_CLIENT_ID = 'test-client';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.USER_DAILY_SCAN_CAP = '3';
process.env.USER_DAILY_LOOKUP_CAP = '2';
delete process.env.AUTH_DISABLED;
delete process.env.OLLAMA_UPSTREAM;
delete process.env.VISION_BACKEND;

const { reserveUserUnit, releaseUserUnit, takeLookup } = require('../src/modules/user-quota');
const vision = require('../src/modules/vision');
const { app } = require('../src/server.js');

const realFetch = global.fetch;
const cookie = `vhs_token=${jwt.sign({ sub: 'user-1' }, 'test-jwt-secret')}`;

// Answers the counter queries the way Postgres would: a row while under the
// cap, no row once the cap is reached. `used` is keyed by user and kind.
let used;
let sharedCapReached;
function fakeCounters(sql, params) {
  if (/INSERT INTO user_daily_usage/.test(sql)) {
    const [, userId, kind, cap] = params;
    const key = `${userId}:${kind}`;
    if ((used[key] || 0) >= cap) return Promise.resolve({ rows: [] });
    used[key] = (used[key] || 0) + 1;
    return Promise.resolve({ rows: [{ used: used[key] }] });
  }
  if (/UPDATE user_daily_usage/.test(sql)) {
    const [, userId, kind] = params;
    used[`${userId}:${kind}`] -= 1;
    return Promise.resolve({ rows: [] });
  }
  if (/INSERT INTO vision_daily_usage/.test(sql)) {
    return Promise.resolve({ rows: sharedCapReached ? [] : [{ scans: 1 }] });
  }
  return Promise.resolve({ rows: [] });
}

beforeEach(() => {
  used = {};
  sharedCapReached = false;
  mockQuery.mockReset().mockImplementation(fakeCounters);
  mockPingOllama.mockReset().mockResolvedValue(false);
  mockCallOllamaServer.mockReset();
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
  vision.resetVisionStateForTests();
});

afterAll(() => {
  global.fetch = realFetch;
  delete globalThis.__CF_ENV;
});

describe('reserveUserUnit', () => {
  it('allows up to the cap, then refuses', async () => {
    for (let i = 0; i < 2; i += 1) {
      await expect(reserveUserUnit('user-1', 'lookup')).resolves.toMatchObject({ allowed: true });
    }
    await expect(reserveUserUnit('user-1', 'lookup')).resolves.toEqual({ allowed: false, day: null });
  });

  it('counts each user and kind separately', async () => {
    await reserveUserUnit('user-1', 'lookup');
    await reserveUserUnit('user-1', 'lookup');
    await expect(reserveUserUnit('user-2', 'lookup')).resolves.toMatchObject({ allowed: true });
    await expect(reserveUserUnit('user-1', 'scan')).resolves.toMatchObject({ allowed: true });
  });

  it('does not limit or query when there is no signed-in user', async () => {
    await expect(reserveUserUnit(null, 'scan')).resolves.toEqual({ allowed: true, day: null });
    await releaseUserUnit(null, 'scan', null);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('allows the request and warns when the counter query fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockQuery.mockRejectedValue(new Error('relation does not exist'));
    await expect(reserveUserUnit('user-1', 'scan')).resolves.toEqual({ allowed: true, day: null });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('takeLookup across UTC midnight', () => {
  afterEach(() => jest.useRealTimers());

  it('reports the reset that follows the day it counted against', async () => {
    jest.useFakeTimers({ now: new Date('2026-03-01T23:59:59.900Z') });
    mockQuery.mockImplementation(async () => {
      jest.setSystemTime(new Date('2026-03-02T00:00:00.100Z'));
      return { rows: [] };
    });
    const res = { set: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
    await expect(takeLookup({ user: { sub: 'user-1' } }, res)).resolves.toBe(false);
    expect(mockQuery.mock.calls[0][1][0]).toBe('2026-03-01');
    expect(res.json.mock.calls[0][0].resetsAt).toBe('2026-03-02T00:00:00.000Z');
    // That reset has already passed, so the client may retry almost at once.
    expect(res.set).toHaveBeenCalledWith('Retry-After', '1');
  });
});

describe('lookup routes', () => {
  const lookups = [
    ['title lookup', () => request(app).get('/api/lookup?title=Alien&noai=1')],
    ['barcode lookup', () => request(app).get('/api/lookup/barcode/012345678905')],
    ['fill proposals', () => request(app).post('/api/fill/proposals').send({ tape: { label: 'Alien' }, noai: true })],
    ['valuation preview', () => request(app).get('/api/valuate?title=Alien')],
  ];

  it.each(lookups)('answers 429 with the reset time on %s once the user is over the limit', async (_name, send) => {
    used['user-1:lookup'] = 2;
    const res = await send().set('Cookie', cookie);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ error: 'daily_limit', limit: 2 });
    expect(res.body.message).toBe('Daily limit of 2 lookups reached; resets 00:00 UTC');
    expect(res.body.resetsAt).toMatch(/T00:00:00\.000Z$/);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockValuateTitle).not.toHaveBeenCalled();
  });

  it('shares one lookup allowance across routes', async () => {
    await request(app).get('/api/lookup?title=Alien&noai=1').set('Cookie', cookie);
    await request(app).get('/api/lookup/barcode/012345678905').set('Cookie', cookie);
    const res = await request(app).get('/api/lookup?title=Alien&noai=1').set('Cookie', cookie);
    expect(res.status).toBe(429);
  });

  it('does not count a request that fails validation', async () => {
    const res = await request(app).get('/api/lookup').set('Cookie', cookie);
    expect(res.status).toBe(400);
    expect(used['user-1:lookup']).toBeUndefined();
  });

  it('does not count a signed-out request', async () => {
    const res = await request(app).get('/api/lookup?title=Alien');
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('AI scans', () => {
  const run = jest.fn();
  beforeEach(() => {
    run.mockReset().mockResolvedValue({ response: '[{"title":"Akira"}]' });
    globalThis.__CF_ENV = { AI: { run } };
    process.env.VISION_BACKEND = 'workers-ai';
  });

  it('counts a successful Workers AI scan', async () => {
    const result = await vision.recognizeTapes('b64', { userId: 'user-1' });
    expect(result.deferred).toBeNull();
    expect(used['user-1:scan']).toBe(1);
  });

  it('defers to manual review over the limit without using AI, Ollama or a shared scan', async () => {
    used['user-1:scan'] = 3;
    mockPingOllama.mockResolvedValue(true);
    const result = await vision.recognizeTapes('b64', { userId: 'user-1' });
    expect(result).toMatchObject({ deferred: 'user_cap', items: [], message: vision.USER_CAP_MESSAGE });
    expect(run).not.toHaveBeenCalled();
    expect(mockCallOllamaServer).not.toHaveBeenCalled();
    expect(mockQuery.mock.calls.some(([sql]) => /vision_daily_usage/.test(sql))).toBe(false);
  });

  it('refunds the user when the shared cap is reached', async () => {
    sharedCapReached = true;
    const result = await vision.recognizeTapes('b64', { userId: 'user-1' });
    expect(result.deferred).toBe('cap');
    expect(used['user-1:scan']).toBe(0);
  });

  it('refunds the user when Workers AI fails', async () => {
    run.mockRejectedValue(new Error('model unavailable'));
    const result = await vision.recognizeTapes('b64', { userId: 'user-1' });
    expect(result.deferred).toBe('error');
    expect(used['user-1:scan']).toBe(0);
  });

  it('does not count a manual-review selection', async () => {
    await vision.recognizeTapes('b64', { userId: 'user-1', backend: 'manual' });
    expect(used['user-1:scan']).toBeUndefined();
  });
});
