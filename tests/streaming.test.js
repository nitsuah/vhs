'use strict';

const { searchStreamingOptions } = require('../src/modules/streaming');

describe('searchStreamingOptions', function() {
  const originalFetch = global.fetch;

  afterEach(function() {
    global.fetch = originalFetch;
  });

  beforeEach(function() {
    jest.clearAllMocks();
  });

  it('returns [] for empty string', async function() {
    const result = await searchStreamingOptions('');
    expect(result).toEqual([]);
  });

  it('returns [] for whitespace only', async function() {
    const result = await searchStreamingOptions('   ');
    expect(result).toEqual([]);
  });

  it('returns YouTube result when videoRenderer found', async function() {
    const html = '{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', type: 'free' },
    ]);
  });

  it('returns Tubi result when content id found', async function() {
    const html = '"content":{"id":"movie-slug-123"}';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'tubi', url: 'https://tubitv.com/movies/movie-slug-123', type: 'free' },
    ]);
  });

  it('returns Vimeo result when clip_id found', async function() {
    const html = '"clip_id":"123456789"';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'vimeo', url: 'https://vimeo.com/123456789', type: 'free' },
    ]);
  });

  it('returns Dailymotion result when x7k8j90 found', async function() {
    const html = '"x7k8j90"';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'dailymotion', url: 'https://www.dailymotion.com/video/x7k8j90', type: 'free' },
    ]);
  });

  it('returns Dailymotion result when 6-char id found (x9lbjc)', async function() {
    const html = '"x9lbjc"';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'dailymotion', url: 'https://www.dailymotion.com/video/x9lbjc', type: 'free' },
    ]);
  });

  it('returns no dailymotion result when only xsmall (no digit) found', async function() {
    const html = '"xsmall"';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });

  it('returns correct dailymotion result when xsmall then x7k8j90 found', async function() {
    const html = '"xsmall" some other text "x7k8j90"';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'dailymotion', url: 'https://www.dailymotion.com/video/x7k8j90', type: 'free' },
    ]);
  });

  it('returns [] when no matches found', async function() {
    const html = '<html>no matches here</html>';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });

  it('returns [] when all platform fetches reject', async function() {
    global.fetch = jest.fn().mockRejectedValue(new Error('network error'));
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });

  it('returns YouTube result when Tubi rejects and YouTube succeeds', async function() {
    const youtubeHtml = '{"videoRenderer":{"videoId":"dQw4w9WgXcQ"}}';
    const noMatchHtml = '<html>no matches</html>';
    global.fetch = jest.fn((url) => {
      if (url.includes('tubitv.com/search')) {
        return Promise.reject(new Error('network error'));
      }
      if (url.includes('youtube.com/results')) {
        return Promise.resolve({ ok: true, text: async () => youtubeHtml });
      }
      return Promise.resolve({ ok: true, text: async () => noMatchHtml });
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([
      { platform: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', type: 'free' },
    ]);
  });

  it('returns [] when fetch returns HTTP error status', async function() {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => 'Not Found',
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });
});
