'use strict';
const {
  request, app,
} = require('./helpers/server-harness');

// ── Barcode lookup ────────────────────────────────────────────────────────────

describe('GET /api/lookup/barcode/:code', () => {
  const origFetch = global.fetch;
  afterEach(() => { global.fetch = origFetch; });

  it('returns 400 for blank code', async () => {
    const res = await request(app).get('/api/lookup/barcode/%20');
    expect(res.status).toBe(400);
  });

  it('returns title from UPCItemDB when found', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ items: [{ title: 'Jurassic Park', brand: 'Universal' }] }),
    });
    const res = await request(app).get('/api/lookup/barcode/0123456789012');
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Jurassic Park');
    expect(res.body.source).toBe('upcitemdb');
  });

  it('returns 404 when neither UPCItemDB nor Open Library finds the code', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ items: [] }),
    });
    const res = await request(app).get('/api/lookup/barcode/0000000000000');
    expect(res.status).toBe(404);
  });

  it('falls back to Open Library for ISBN-13 codes', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ items: [] }) })  // UPCItemDB miss
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ title: 'Some Book', publishers: ['Penguin'], publish_date: '1995' }) }); // Open Library hit
    const res = await request(app).get('/api/lookup/barcode/9780140449136');
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('openlibrary');
    expect(res.body.title).toBe('Some Book');
  });

  it('enriches with OMDb when API key header is provided', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ items: [{ title: 'Alien', brand: 'Fox' }] }) })  // UPCItemDB
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ Response: 'True', Title: 'Alien', Year: '1979', imdbID: 'tt0078748', Production: '', Poster: 'https://example.com/alien.jpg' }) }); // OMDb
    const res = await request(app)
      .get('/api/lookup/barcode/0123456789001')
      .set('x-omdb-key', 'testkey');
    expect(res.status).toBe(200);
    expect(res.body.imdb_id).toBe('tt0078748');
    expect(res.body.year).toBe('1979');
  });
});

// ── Metadata lookup ───────────────────────────────────────────────────────────

describe('GET /api/lookup', () => {
  const origFetch = global.fetch;
  afterEach(() => { global.fetch = origFetch; });

  it('returns 400 when title is missing', async () => {
    const res = await request(app).get('/api/lookup');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/title required/);
  });

  it('returns merged Ollama + OMDb result', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ response: '{"year":"1979","label":"Fox","value_low":"5","value_high":"20"}' }),
      })  // Ollama
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ Response: 'True', Title: 'Alien', Year: '1979', imdbID: 'tt0078748', Production: 'Brandywine', Poster: 'https://example.com/alien.jpg' }),
      }); // OMDb
    const res = await request(app)
      .get('/api/lookup?title=Alien')
      .set('x-omdb-key', 'testkey');
    expect(res.status).toBe(200);
    expect(res.body.imdb_id).toBe('tt0078748');
    expect(res.body.year).toBe('1979');
    expect(res.body.poster).toBe('https://example.com/alien.jpg');
  });

  it('omits poster when OMDb returns N/A', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ response: '{}' }) })  // Ollama
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ Response: 'True', Title: 'Ghost', Year: '1990', imdbID: 'tt0099653', Production: '', Poster: 'N/A' }) }); // OMDb
    const res = await request(app)
      .get('/api/lookup?title=Ghost')
      .set('x-omdb-key', 'testkey');
    expect(res.status).toBe(200);
    expect(res.body.imdb_id).toBe('tt0099653');
    expect(res.body.poster).toBeUndefined();
  });

  it('reports why, instead of an empty object, when both Ollama and OMDb fail', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network error'));
    const res = await request(app).get('/api/lookup?title=Unknown');
    expect(res.status).toBe(200);
    expect(res.body.error).toBe('no_metadata_found');
    expect(res.body.reasons.ollama).toBe('unreachable');
  });
});

// ── Wikimedia Commons artwork search ─────────────────────────────────────────
describe('GET /api/artwork/search', () => {
  const origFetch = global.fetch;
  afterEach(() => { global.fetch = origFetch; });

  const commonsPage = (licenseName = 'CC BY 4.0', licenseUrl = 'https://creativecommons.org/licenses/by/4.0/') => ({
    title: 'File:Example.jpg',
    imageinfo: [{
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
      thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example.jpg/320px-Example.jpg',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
      extmetadata: {
        LicenseShortName: { value: licenseName },
        LicenseUrl: { value: licenseUrl },
        Attribution: { value: 'Example Artist' },
      },
    }],
  });

  it('uses the fixed Commons API and returns only normalized allowed metadata', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ query: { pages: [
        commonsPage(),
        commonsPage('CC BY-NC 4.0', 'https://creativecommons.org/licenses/by-nc/4.0/'),
      ] } }),
    });
    const res = await request(app).get('/api/artwork/search?title=Alien%20VHS&role=cover');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      role: 'cover',
      items: [{
        title: 'File:Example.jpg',
        previewUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example.jpg/320px-Example.jpg',
        originalUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'Example Artist',
      }],
    });
    const [url, options] = global.fetch.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://commons.wikimedia.org');
    expect(parsed.pathname).toBe('/w/api.php');
    expect(parsed.searchParams.get('gsrsearch')).toBe('Alien VHS');
    expect(parsed.searchParams.get('gsrnamespace')).toBe('6');
    expect(parsed.searchParams.get('gsrlimit')).toBe('8');
    expect(parsed.searchParams.get('iiprop')).toBe('url|extmetadata');
    expect(options.signal).toBeDefined();
  });

  it('rejects invalid title or role before any fetch', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    const responses = await Promise.all([
      request(app).get('/api/artwork/search?role=cover'),
      request(app).get('/api/artwork/search?title=%20%20&role=cover'),
      request(app).get('/api/artwork/search?title=Alien&role=poster'),
      request(app).get(`/api/artwork/search?title=${'x'.repeat(201)}&role=cover`),
    ]);
    expect(responses.every((res) => res.status === 400)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns a generic 502 without exposing upstream errors', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('private upstream detail'));
    const res = await request(app).get('/api/artwork/search?title=Alien&role=spine');
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: 'artwork search unavailable' });
    expect(JSON.stringify(res.body)).not.toContain('private upstream detail');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ error: { info: 'private upstream detail' } }),
    });
    const apiError = await request(app).get('/api/artwork/search?title=Alien&role=spine');
    expect(apiError.status).toBe(502);
    expect(apiError.body).toEqual({ error: 'artwork search unavailable' });
    expect(JSON.stringify(apiError.body)).not.toContain('private upstream detail');
  });
});
