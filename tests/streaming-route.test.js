'use strict';

const { streamingHandler, _clearStreamingCache } = require('../src/modules/routes/streaming');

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

describe('streamingHandler', function() {
  beforeEach(function() {
    jest.clearAllMocks();
    _clearStreamingCache();
  });

  it('returns 400 when title is missing', async function() {
    const req = mockRequest({ title: '' });
    const res = mockResponse();
    await streamingHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title required' });
  });

  it('returns options from all platforms when all return valid HTML', async function() {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: true, text: async () => '"content":{"id":"movie-slug-123"}' }) // tubi
      .mockResolvedValueOnce({ ok: true, text: async () => '{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}' }) // youtube
      .mockResolvedValueOnce({ ok: true, text: async () => '"clip_id":"123456789"' }) // vimeo
      .mockResolvedValueOnce({ ok: true, text: async () => '"x7k8j90"' }); // dailymotion
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Test Movie' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(res.json).toHaveBeenCalledWith({
      options: [
        { platform: 'tubi', url: 'https://tubitv.com/movies/movie-slug-123', type: 'free' },
        { platform: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', type: 'free' },
        { platform: 'vimeo', url: 'https://vimeo.com/123456789', type: 'free' },
        { platform: 'dailymotion', url: 'https://www.dailymotion.com/video/x7k8j90', type: 'free' }
      ]
    });
  });

  it('returns empty options when no matches found', async function() {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, text: async () => '<html>no results</html>' });
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Nonexistent Movie' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(res.json).toHaveBeenCalledWith({ options: [] });
  });

  it('returns empty options when all fetches reject', async function() {
    const fetchMock = jest.fn().mockRejectedValue(new Error('network error'));
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Test Movie' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(res.json).toHaveBeenCalledWith({ options: [] });
  });

  it('returns partial results when some platforms succeed and others fail', async function() {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('tubi failed')) // tubi first
      .mockResolvedValueOnce({ ok: true, text: async () => '{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}' }) // youtube success
      .mockRejectedValueOnce(new Error('vimeo failed'))
      .mockRejectedValueOnce(new Error('dailymotion failed'));
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Test Movie' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(res.json).toHaveBeenCalledWith({
      options: [
        { platform: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', type: 'free' }
      ]
    });
  });

  it('calls fetch with encoded title', async function() {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, text: async () => '<html>no results</html>' });
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Star Wars' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 4; i++) {
      expect(fetchMock.mock.calls[i][0]).toEqual(expect.stringContaining('Star%20Wars'));
    }
    expect(res.json).toHaveBeenCalledWith({ options: [] });
  });

  it('returns 200 with empty options when all fetches fail (errors caught internally)', async function() {
    const fetchMock = jest.fn().mockRejectedValue(new Error('network error'));
    global.fetch = fetchMock;

    const req = mockRequest({ title: 'Test Movie' });
    const res = mockResponse();
    await streamingHandler(req, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ options: [] });
  });

  it('returns 400 when title is only whitespace', async function() {
    const req = mockRequest({ title: '   ' });
    const res = mockResponse();
    await streamingHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title required' });
  });

  it('returns 400 when title is repeated (array) instead of a string', async function() {
    const req = mockRequest({ title: ['a', 'b'] });
    const res = mockResponse();
    await streamingHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'title required' });
  });
});
