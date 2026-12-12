'use strict';
const {
  request, app,
} = require('./helpers/server-harness');

// ── Image proxy ───────────────────────────────────────────────────────────────

describe('GET /api/fetch-image', () => {
  const origFetch = global.fetch;
  afterEach(() => { global.fetch = origFetch; });

  it('returns 400 when url param is missing', async () => {
    const res = await request(app).get('/api/fetch-image');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/url required/);
  });

  it('fetches remote image and returns base64 dataUrl', async () => {
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); // minimal JPEG magic bytes
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(fakeJpeg.buffer),
      headers: { get: () => 'image/jpeg' },
    });
    const res = await request(app).get('/api/fetch-image?url=https://example.com/poster.jpg');
    expect(res.status).toBe(200);
    expect(res.body.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('returns 404 when upstream image returns non-ok status', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      arrayBuffer: () => Promise.resolve(Buffer.alloc(0).buffer),
      headers: { get: () => null },
    });
    const res = await request(app).get('/api/fetch-image?url=https://example.com/missing.jpg');
    expect(res.status).toBe(404);
  });

  it('returns 500 when fetch throws', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('timeout'));
    const res = await request(app).get('/api/fetch-image?url=https://example.com/timeout.jpg');
    expect(res.status).toBe(500);
  });
});
