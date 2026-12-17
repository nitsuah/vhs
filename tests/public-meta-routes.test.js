'use strict';

jest.mock('../src/modules/db', () => ({ pool: { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) } }));

// /api/trailer and /api/streaming stay public (read-only and shared views need them).
// They take only a public title, so these tests pin input validation, server-side
// caching, per-IP limits, cache headers and that upstream details never leak.
// Each group gets a fresh app so the per-IP limiter budget is not shared between groups.
let base;
function startApp() {
  const ctx = {};
  beforeAll(async () => {
    jest.resetModules();
    const { app } = require('../src/server');
    await new Promise(r => { ctx.server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${ctx.server.address().port}`;
  });
  afterAll(async () => { await new Promise(r => ctx.server.close(r)); });
  return ctx;
}

describe('public trailer/streaming routes', () => {
  const origFetch = global.fetch;
  const ytHtml = '{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}';

  afterAll(() => { global.fetch = origFetch; });
  beforeEach(() => {
    require('../src/modules/routes/trailer')._clearTrailerCache();
    require('../src/modules/routes/streaming')._clearStreamingCache();
  });

  const realFetch = (...a) => origFetch(...a);
  const mockUpstream = (text = ytHtml) => {
    global.fetch = jest.fn((url, opts) => String(url).startsWith(base)
      ? realFetch(url, opts)
      : Promise.resolve({ ok: true, text: async () => text }));
    return global.fetch;
  };
  const upstreamCalls = f => f.mock.calls.filter(c => !String(c[0]).startsWith(base)).length;
  const get = path => origFetch(base + path);

  describe('input validation', () => {
    startApp();
    const bad = [
      ['missing', ''],
      ['blank', '?title=%20%20'],
      ['array', '?title=a&title=b'],
      ['too long', '?title=' + 'a'.repeat(201)],
      ['control characters', '?title=Alien%00'],
      ['newline', '?title=Alien%0Aevil'],
      ['markup', '?title=%3Cscript%3E'],
      ['braces/backslash', '?title=%7B%22videoId%22%5C'],
    ];
    for (const route of ['trailer', 'streaming']) {
      for (const [name, qs] of bad) {
        it(`${route}: rejects ${name} with 400 and never goes upstream`, async () => {
          const f = mockUpstream();
          const res = await get(`/api/${route}${qs}`);
          expect(res.status).toBe(400);
          expect(typeof (await res.json()).error).toBe('string');
          expect(upstreamCalls(f)).toBe(0);
        });
      }
      it(`${route}: accepts a 200-char title and normal punctuation`, async () => {
        mockUpstream();
        expect((await get(`/api/${route}?title=${encodeURIComponent('a'.repeat(200))}`)).status).toBe(200);
        expect((await get(`/api/${route}?title=${encodeURIComponent("Ocean's Eleven: Part 2 (1960) & Amélie – Ça!")}`)).status).toBe(200);
      });
    }
  });

  describe('server-side cache and cache headers', () => {
    startApp();
    it('trailer: repeated hits (any casing/spacing) scrape upstream once', async () => {
      const f = mockUpstream();
      const a = await get('/api/trailer?title=Blade%20Runner');
      const b = await get('/api/trailer?title=%20blade%20%20RUNNER');
      expect(await a.json()).toEqual({ videoId: 'dQw4w9WgXcQ' });
      expect(await b.json()).toEqual({ videoId: 'dQw4w9WgXcQ' });
      expect(upstreamCalls(f)).toBe(1);
      expect(a.headers.get('cache-control')).toMatch(/^public, max-age=\d+/);
      expect(a.headers.get('vary')).toMatch(/Accept-Encoding/i);
    });

    it('trailer: concurrent identical requests share one upstream fetch', async () => {
      const f = mockUpstream();
      await Promise.all([1, 2, 3, 4].map(() => get('/api/trailer?title=Heat')));
      expect(upstreamCalls(f)).toBe(1);
    });

    it('streaming: repeated hits fan out to the four platforms once', async () => {
      const f = mockUpstream('"clip_id":"123456789"');
      const a = await get('/api/streaming?title=Metropolis');
      await get('/api/streaming?title=metropolis');
      expect(upstreamCalls(f)).toBe(4);
      expect(a.headers.get('cache-control')).toMatch(/^public, max-age=\d+/);
      expect(a.headers.get('vary')).toMatch(/Accept-Encoding/i);
    });

    it('does not mark upstream failures as publicly cacheable', async () => {
      global.fetch = jest.fn((url, opts) => String(url).startsWith(base)
        ? realFetch(url, opts) : Promise.reject(new Error('boom https://internal.example/key=SECRET')));
      const res = await get('/api/trailer?title=Failing');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ videoId: null });
    });
  });

  describe('no upstream details in responses', () => {
    it('streaming: an unexpected failure answers a generic error', async () => {
      jest.resetModules();
      jest.doMock('../src/modules/streaming', () => ({
        searchStreamingOptionsDetailed: jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5 apikey=SECRET')),
      }));
      const { streamingHandler } = require('../src/modules/routes/streaming');
      const res = { headers: {}, set(k, v) { this.headers[k] = v; return this; }, status: jest.fn().mockReturnThis(), json: jest.fn() };
      jest.spyOn(console, 'error').mockImplementation(() => {});
      await streamingHandler({ query: { title: 'X' } }, res);
      const body = JSON.stringify(res.json.mock.calls[0][0]);
      expect(res.status).toHaveBeenCalledWith(502);
      expect(body).not.toMatch(/ECONNREFUSED|SECRET|10\.0\.0\.5/);
      jest.dontMock('../src/modules/streaming');
      console.error.mockRestore();
    });
  });
});

describe('public route rate limits', () => {
  startApp();

  // No title: answered 400 locally, but the limiter still counts the request.
  it('streaming: 10/min per IP, then JSON 429 with Retry-After', async () => {
    for (let i = 0; i < 10; i++) expect((await fetch(base + '/api/streaming')).status).toBe(400);
    const res = await fetch(base + '/api/streaming');
    expect(res.status).toBe(429);
    expect(res.headers.get('content-type')).toMatch(/json/);
    const body = await res.json();
    expect(body.error).toBe('rate_limited');
    expect(body.retryAfter).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers.get('retry-after'))).toBe(body.retryAfter);
    expect(body.message).toMatch(/try again in \d+s/);
  });

  it('trailer: 30/min per IP, independent of the streaming budget', async () => {
    for (let i = 0; i < 30; i++) expect((await fetch(base + '/api/trailer')).status).toBe(400);
    const res = await fetch(base + '/api/trailer');
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('rate_limited');
  });
});
