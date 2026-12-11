'use strict';
const {
  request, app, mockQuery,
} = require('./helpers/server-harness');

// ── Health / reliability ───────────────────────────────────────────────────────

describe('GET /api/health', () => {
  const origFetch = global.fetch;
  const origOllamaUpstream = process.env.OLLAMA_UPSTREAM;
  const origCfEnv = globalThis.__CF_ENV;
  afterEach(() => {
    global.fetch = origFetch;
    if (origOllamaUpstream === undefined) {
      delete process.env.OLLAMA_UPSTREAM;
    } else {
      process.env.OLLAMA_UPSTREAM = origOllamaUpstream;
    }
    if (origCfEnv === undefined) {
      delete globalThis.__CF_ENV;
    } else {
      globalThis.__CF_ENV = origCfEnv;
    }
  });

  it('returns 200 with db:ok and ollama:ok when both healthy', async () => {
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ models: [{ name: 'llava:7b' }] }),
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.ollama).toBe('ok');
    expect(res.body.ollamaModels).toContain('llava:7b');
  });

  it('returns 503 with db:error when database is down', async () => {
    mockQuery.mockRejectedValue(new Error('connection refused'));
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ models: [] }),
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.db).toBe('error');
  });

  it('returns 200 with ollama:error when Ollama is unreachable', async () => {
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    global.fetch = jest.fn().mockRejectedValue(new Error('fetch failed'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.ollama).toBe('error');
  });

  it('reports ollama:not configured and omits ollamaModels on Cloudflare without OLLAMA_UPSTREAM', async () => {
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    globalThis.__CF_ENV = { AI: {} };
    delete process.env.OLLAMA_UPSTREAM;
    global.fetch = jest.fn();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.ollama).toBe('not configured');
    expect(res.body.ollamaModels).toBeUndefined();
    expect(res.body.vision.ollama).toBe('not configured');
    expect(res.body.vision.ollamaModels).toBeUndefined();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('reports ollama:ok with models when OLLAMA_UPSTREAM is set on Cloudflare', async () => {
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    globalThis.__CF_ENV = { AI: {} };
    process.env.OLLAMA_UPSTREAM = 'http://gpu-box:11434';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ models: [{ name: 'llava:7b' }] }),
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.ollama).toBe('ok');
    expect(res.body.ollamaModels).toContain('llava:7b');
    expect(res.body.vision.ollama).toBe('ok');
    expect(res.body.vision.ollamaModels).toContain('llava:7b');
  });
});

// ── Analytics outcome ─────────────────────────────────────────────────────────

describe('POST /api/analytics/outcome', () => {
  it('returns 400 when job_id or action is missing', async () => {
    const r1 = await request(app).post('/api/analytics/outcome').send({ action: 'accepted' });
    expect(r1.status).toBe(400);

    const r2 = await request(app).post('/api/analytics/outcome').send({ job_id: 'job_1' });
    expect(r2.status).toBe(400);
  });

  it('updates scan_analytics and returns {ok:true}', async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const res = await request(app).post('/api/analytics/outcome').send({
      job_id: 'job_1',
      action: 'accepted',
      final_title: 'Jaws',
      final_year: '1975',
      final_label: 'Universal',
      imdb_id: 'tt0073195',
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('records corrected action when user changed the AI title', async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const res = await request(app).post('/api/analytics/outcome').send({
      job_id: 'job_2',
      action: 'corrected',
      final_title: 'Ghostbusters',
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

// ── Activity log ──────────────────────────────────────────────────────────────

describe('GET /api/logs', () => {
  it('returns the activity log array', async () => {
    const res = await request(app).get('/api/logs');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});
