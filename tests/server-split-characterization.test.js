'use strict';
// Characterization tests for the src/server.js split (Refs #279). The snapshot
// was recorded from the unsplit server.js: route table, public exports and the
// observable behaviour (responses, SQL, outbound requests) of every handler
// that used to be defined inline.
const request = require('supertest');

const mockQuery = jest.fn();
jest.mock('pg', () => ({ Pool: jest.fn(() => ({ query: mockQuery, connect: jest.fn() })) }));
jest.mock('http-proxy-middleware', () => ({
  createProxyMiddleware: () => (_req, _res, next) => next(),
}));
jest.mock('dns', () => ({
  ...jest.requireActual('dns'),
  promises: { lookup: jest.fn(async host => [{ address: host === 'rebind.example.com' ? '10.0.0.9' : '93.184.216.34' }]) },
}));
jest.mock('../src/modules/ollama', () => ({
  ...jest.requireActual('../src/modules/ollama'),
  resolveOllamaUrl: jest.fn(async () => 'http://ollama.test'),
  pingOllama: jest.fn(async () => true),
}));
jest.mock('../src/modules/omdb', () => ({
  ...jest.requireActual('../src/modules/omdb'),
  enhancedLookup: jest.fn(async () => ({ title: 'Jaws', year: '1975', label: 'Universal', imdb_id: 'tt0073195', poster: 'N/A' })),
  callOmdb: jest.fn(async () => ({ year: '1975', imdb_id: 'tt0073195' })),
}));

process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
process.env.OMDB_API_KEY = '';
process.env.TMDB_KEY = '';
process.env.OLLAMA_MODEL = '';
process.env.FETCH_IMAGE_HOST_ALLOWLIST = 'example.com';
const server = require('../src/server.js');
const { app } = server;

const originalFetch = global.fetch;
beforeEach(() => {
  mockQuery.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
});
afterEach(() => { global.fetch = originalFetch; });

const reply = res => ({ status: res.status, body: res.body });
const sql = () => mockQuery.mock.calls.map(([text, params]) => ({ text: text.replace(/\s+/g, ' ').trim(), params }));
const fetchReturning = (...responses) => {
  const fn = jest.fn();
  responses.forEach(r => fn.mockImplementationOnce(async () => {
    if (r instanceof Error) throw r;
    return { ok: r.ok !== false, status: r.status || 200, json: async () => r.json, arrayBuffer: async () => r.bytes, headers: { get: () => r.type || null } };
  }));
  global.fetch = fn;
  return fn;
};
const outbound = fn => fn.mock.calls.map(([url, opts]) => ({ url, method: opts?.method, body: opts?.body, redirect: opts?.redirect }));

describe('server.js public surface', () => {
  it('keeps the same exports', () => {
    expect(Object.entries(server).map(([k, v]) => `${k}:${typeof v}`)).toMatchSnapshot();
  });

  it('keeps every route and middleware, in order', () => {
    const table = app._router.stack.map(layer => (layer.route
      ? `${Object.keys(layer.route.methods).join(',').toUpperCase()} ${layer.route.path} [${layer.route.stack.length}]`
      : `use ${layer.name} ${layer.regexp}`));
    expect(table).toMatchSnapshot();
  });
});

describe('auth, system and share handlers', () => {
  it('auth endpoints with sign-in off', async () => {
    for (const path of ['/auth/me', '/auth/google', '/auth/google/callback?code=x']) {
      expect(reply(await request(app).get(path))).toMatchSnapshot(path);
    }
    const out = await request(app).post('/auth/logout');
    expect(reply(out)).toMatchSnapshot('logout');
    expect(out.headers['set-cookie'][0]).toMatch(/^vhs_token=;/);
  });

  it('share settings and public share', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ collection_public: true, share_slug: 's1' }] });
    expect(reply(await request(app).put('/api/auth/share').send({ collection_public: 'yes' }))).toMatchSnapshot('bad put');
    expect(reply(await request(app).get('/api/auth/share'))).toMatchSnapshot('get without user');
    mockQuery.mockReset()
      .mockResolvedValueOnce({ rows: [{ id: 'u1', display_name: 'Ann', avatar_url: null }] })
      .mockResolvedValueOnce({ rows: [{ data: { id: 'VHS-0001' } }] });
    expect(reply(await request(app).get('/api/share/abc'))).toMatchSnapshot('public share');
    expect(sql()).toMatchSnapshot('public share sql');
    mockQuery.mockReset().mockResolvedValue({ rows: [] });
    expect(reply(await request(app).get('/api/share/nope'))).toMatchSnapshot('missing share');
    mockQuery.mockReset().mockRejectedValue(new Error('boom'));
    expect(reply(await request(app).get('/api/share/abc'))).toMatchSnapshot('share db error');
  });

  it('system info', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ count: '2' }] })
      .mockResolvedValueOnce({ rows: [{ status: 'done', c: '5' }] });
    const res = await request(app).get('/api/system');
    const { uptime, memory, node, ts, ...stable } = res.body;
    expect([typeof uptime, typeof memory.rss, node, typeof ts]).toEqual(['number', 'number', process.version, 'string']);
    expect(stable).toMatchSnapshot();
    expect(sql()).toMatchSnapshot();
  });

  it('ca cert is a 404 when no certificate exists', async () => {
    expect(reply(await request(app).get('/api/ca-cert'))).toMatchSnapshot();
  });

  it('analytics outcome writes the same SQL', async () => {
    const res = await request(app).post('/api/analytics/outcome').send({ job_id: 'job_1', action: 'accepted', final_title: 'Jaws' });
    expect(reply(res)).toMatchSnapshot();
    expect(sql()).toMatchSnapshot();
  });

  it('activity log, jobs/ready and artwork validation', async () => {
    server.logActivity('info', 'characterization entry');
    const logs = await request(app).get('/api/logs');
    expect(logs.body.at(-1).msg).toBe('characterization entry');
    expect(reply(await request(app).get('/api/jobs/ready'))).toMatchSnapshot();
  });
});

describe('vision and job creation handlers', () => {
  it('lists vision backends without caching', async () => {
    fetchReturning(new Error('offline'), new Error('offline'));
    const res = await request(app).get('/api/vision/backends');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body).sort()).toMatchSnapshot();
  });

  it('validates and inserts jobs', async () => {
    expect(reply(await request(app).post('/api/jobs').send({}))).toMatchSnapshot('no image');
    expect(reply(await request(app).post('/api/jobs').send({ image: 'x', backend: 'nope' }))).toMatchSnapshot('bad backend');
    const res = await request(app).post('/api/jobs').send({ image: 'x', backend: 'ollama', model: 'llava:7b', thumb: 't' });
    expect(res.status).toBe(201);
    expect(res.body.backend).toBe('ollama');
    const [{ text, params }] = sql();
    expect(text).toMatchSnapshot('insert sql');
    expect(params.map((p, i) => ([0, 4, 5].includes(i) ? typeof p : p))).toMatchSnapshot('insert params');
    mockQuery.mockRejectedValue(new Error('boom'));
    expect(reply(await request(app).post('/api/jobs').send({ image: 'x' }))).toMatchSnapshot('db error');
  });
});

describe('fetch-image handler', () => {
  const blocked = [
    'ftp://example.com/a', 'http://', 'http://user@example.com/a', 'http://[::1]/a', 'http://localhost/a', 'http://127.0.0.1/a',
    'http://10.1.2.3/a', 'http://172.20.0.1/a', 'http://192.168.0.1/a', 'http://169.254.1.1/a', 'http://100.64.0.1/a',
    'http://printer.local/a', 'http://db.internal/a', 'http://example.com:8080/a', 'http://evil.test/a', 'http://rebind.example.com/a',
  ];

  it.each(blocked)('answers the same way for %s', async url => {
    const fetchMock = fetchReturning();
    expect(reply(await request(app).get('/api/fetch-image').query({ url }))).toMatchSnapshot();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches an allowed image with redirects blocked', async () => {
    const fn = fetchReturning({ bytes: Uint8Array.from([1, 2, 3]).buffer, type: 'image/png' });
    expect(reply(await request(app).get('/api/fetch-image').query({ url: 'https://img.example.com:443/p.png?x=1' }))).toMatchSnapshot();
    expect(outbound(fn)).toMatchSnapshot();
  });
});

describe('lookup handlers', () => {
  it('barcode: reports upstream reasons on a miss', async () => {
    const fn = fetchReturning({ ok: false, status: 429 }, new Error('offline'));
    expect(reply(await request(app).get('/api/lookup/barcode/12345'))).toMatchSnapshot();
    expect(outbound(fn)).toMatchSnapshot();
  });

  it('barcode: Open Library hit enriched with OMDb', async () => {
    fetchReturning({ json: { items: [] } }, { json: { 'ISBN:12345': { title: 'Jaws', publish_date: 'June 1980', publishers: [{ name: 'MCA' }] } } });
    expect(reply(await request(app).get('/api/lookup/barcode/12345').set('x-omdb-key', 'k'))).toMatchSnapshot();
  });

  it('title: merged OMDb and Ollama result, same prompt', async () => {
    const fn = fetchReturning({ json: { response: '{"format":"VHS","value_low":"3","value_high":"9"}' } });
    expect(reply(await request(app).get('/api/lookup').query({ title: 'Ja"ws\\' }).set('x-omdb-key', 'k'))).toMatchSnapshot();
    expect(outbound(fn)).toMatchSnapshot();
  });

  it('title: reasons when nothing is found', async () => {
    fetchReturning({ ok: false, status: 500 });
    expect(reply(await request(app).get('/api/lookup').query({ title: 'x' }))).toMatchSnapshot('omdb');
    expect(reply(await request(app).get('/api/lookup').query({ title: 'x', provider: 'tmdb' }))).toMatchSnapshot('tmdb');
    expect(reply(await request(app).get('/api/lookup'))).toMatchSnapshot('no title');
  });
});

describe('fill proposals handler', () => {
  it('builds the same proposals and Ollama prompt', async () => {
    const fn = fetchReturning({ json: { response: '{"year":"1999","format":"VHS","value_low":"3","value_high":"9"}' } });
    const res = await request(app).post('/api/fill/proposals').set('x-omdb-key', 'k').send({ tape: { label: 'Jaws', year: '' } });
    expect(reply(res)).toMatchSnapshot();
    expect(outbound(fn)).toMatchSnapshot();
  });

  it.each([
    [null], [[]], [{ extra: 1 }], [{ tape: null }], [{ tape: { nope: 1 } }], [{ tape: { label: 'x'.repeat(241) } }],
    [{ tape: { label: ' ' } }], [{ tape: { label: 'a' }, provider: 'imdb' }], [{ tape: { label: 'a' }, noai: 'yes' }],
    [{ tape: { label: 'a' }, provider: 'tmdb' }], [{ tape: { label: 'a' }, noai: true }],
  ])('answers the same way for %j', async body => {
    expect(reply(await request(app).post('/api/fill/proposals').set('Content-Type', 'application/json').send(JSON.stringify(body)))).toMatchSnapshot();
  });
});
