'use strict';

// Mock fetch globally before requiring the handler
const originalFetch = global.fetch;

// Mock the database pool before requiring server.js
jest.mock('../src/modules/db', () => ({
  pool: {
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 })
  }
}));

const { artworkSearchHandler } = require('../src/modules/routes/artwork');

describe('artworkSearchHandler', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const createMockReq = (query = {}) => ({
    query,
    method: 'GET',
    headers: {},
  });

  const createMockRes = () => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    return res;
  };

  it('returns 400 when title is missing', async () => {
    const req = createMockReq({ role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title and role required' });
  });

  it('returns 400 when title exceeds 200 characters', async () => {
    const req = createMockReq({ title: 'a'.repeat(201), role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title and role required' });
  });

  it('returns 400 when role is invalid', async () => {
    const req = createMockReq({ title: 'Test', role: 'invalid' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title and role required' });
  });

  it('returns 502 on non-OK upstream response', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 500 });
    const req = createMockReq({ title: 'Test', role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith({ error: 'artwork search unavailable' });
  });

  it('returns 502 when payload has an error key', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ error: 'upstream error' }),
    });
    const req = createMockReq({ title: 'Test', role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith({ error: 'artwork search unavailable' });
  });

  it('returns 502 on fetch rejection', async () => {
    global.fetch.mockRejectedValue(new Error('network error'));
    const req = createMockReq({ title: 'Test', role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith({ error: 'artwork search unavailable' });
  });

  it('returns normalized artwork items on success', async () => {
    const mockPayload = {
      query: {
        pages: [
          {
            title: 'File:Test.jpg',
            imageinfo: [{
              url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/test.jpg',
              thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/test.jpg/320px-test.jpg',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
              extmetadata: {
                LicenseShortName: { value: 'CC BY 4.0' },
                LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
                Attribution: { value: 'Test Author' },
                Artist: { value: 'Test Artist' },
                ObjectName: { value: 'Test Image' },
              },
            }],
          },
        ],
      },
    };

    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockPayload),
    });

    const req = createMockReq({ title: 'Test', role: 'cover' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      role: 'cover',
      items: [{
        title: 'File:Test.jpg',
        previewUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/test.jpg/320px-test.jpg',
        originalUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/test.jpg',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'Test Author',
      }],
    });
  });

  it('uses correct Wikimedia Commons API URL with VHS User-Agent', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ query: { pages: [] } }),
    });

    const req = createMockReq({ title: 'Matrix', role: 'spine' });
    const res = createMockRes();
    await artworkSearchHandler(req, res);

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('gsrsearch=Matrix'),
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'VHS Shelf Scanner/1.0 (https://github.com/nitsuah/vhs)',
        }),
        signal: expect.any(AbortSignal),
      })
    );
    const calledUrl = global.fetch.mock.calls[0][0];
    expect(calledUrl).toContain('gsrlimit=8');
    expect(calledUrl).toContain('https://commons.wikimedia.org/w/api.php');
  });
});
