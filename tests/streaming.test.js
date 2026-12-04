'use strict';

const { searchStreamingOptions } = require('../src/modules/streaming');

describe('searchStreamingOptions', function() {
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
      { platform: 'tubi', url: 'https://tubi.tv/movies/movie-slug-123', type: 'free' },
    ]);
  });

  it('returns Vimeo result when clip_id found', async function() {
    const html = '"clip_id":123456789';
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

  it('returns [] when no matches found', async function() {
    const html = '<html>no matches here</html>';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => html,
    });
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });

  it('returns [] when first platform fetch rejects', async function() {
    global.fetch = jest.fn().mockRejectedValue(new Error('network error'));
    const result = await searchStreamingOptions('Test Movie');
    expect(result).toEqual([]);
  });
});
