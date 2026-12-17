'use strict';

const { trailerHandler, _clearTrailerCache } = require('../src/modules/routes/trailer');

function mockRequest(query = {}, body = {}, headers = {}) {
  return {
    query: query,
    body: function() { return body; },
    headers: function() { return headers; },
  };
}

function mockResponse() {
  const res = {};
  res.status = jest.fn().mockReturnThis();
  res.json = jest.fn().mockImplementation(() => {});
  res.set = jest.fn().mockReturnThis();
  return res;
}

describe('trailerHandler', function() {
  beforeEach(function() {
    jest.clearAllMocks();
    _clearTrailerCache();
  });

  it('returns 400 when title is missing', async function() {
    const req = mockRequest({ title: '' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title required' });
  });

  it('returns { videoId: null } when upstream fetch fails', async function() {
    const fetchMock = jest.fn().mockRejectedValue(new Error('network error'));
    global.fetch = fetchMock;
    const req = mockRequest({ title: 'Test' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ videoId: null });
  });

  it('returns videoId from videoRenderer in HTML', async function() {
    // The earlier bare id must lose to the one inside videoRenderer.
    const html = '{"videoId":"AAAAAAAAAAA"},{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}';
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async function() { return html; },
    });
    global.fetch = fetchMock;
    const req = mockRequest({ title: 'Test' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ videoId: 'dQw4w9WgXcQ' });
  });

  it('falls back to bare videoId if videoRenderer not found', async function() {
    const html = '{"videoId":"dQw4w9WgXcQ"}';
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async function() { return html; },
    });
    global.fetch = fetchMock;
    const req = mockRequest({ title: 'Test' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ videoId: 'dQw4w9WgXcQ' });
  });

  it('returns { videoId: null } on fetch rejection', async function() {
    const fetchMock = jest.fn().mockRejectedValue(new Error('fetch error'));
    global.fetch = fetchMock;
    const req = mockRequest({ title: 'Test' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ videoId: null });
  });

  it('handles encoded title in query string', async function() {
    const title = 'Star Wars';
    const encoded = encodeURIComponent(title + ' - official trailer');
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async function() { return '<html>dummy</html>'; },
    });
    global.fetch = fetchMock;
    const req = mockRequest({ title: title });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    const callArgs = fetchMock.mock.calls[0];
    expect(callArgs[0]).toEqual(expect.stringContaining(encoded));
    expect(res.json).toHaveBeenCalledWith({ videoId: null });
  });

  it('sets User-Agent header as specified', async function() {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async function() { return '<html>dummy</html>'; },
    });
    global.fetch = fetchMock;
    const req = mockRequest({ title: 'Test' });
    const res = mockResponse();
    await trailerHandler(req, res);
    expect(fetchMock).toHaveBeenCalled();
    const callArgs = fetchMock.mock.calls[0];
    expect(callArgs[1].headers['User-Agent']).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
  });
});
