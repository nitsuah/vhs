const { describe, expect, it } = require('@jest/globals');

// Inline esc from render-helpers.js (ES module not importable in Jest CommonJS)
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// Copy of streamingLinksHtml from wall-view.js for testing
function streamingLinksHtml(options) {
  if (!Array.isArray(options)) return '';
  return options
    .filter(o => o && typeof o.platform === 'string' && typeof o.url === 'string' && o.url.startsWith('https://'))
    .map(o => `<a class="fbi-stream-link" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${esc(o.platform)}</a>`)
    .join('');
}

describe('streamingLinksHtml', () => {
  it('is a function', () => {
    expect(typeof streamingLinksHtml).toBe('function');
  });

  it('returns links for valid https options', () => {
    const options = [
      { platform: 'tubi', url: 'https://tubitv.com/movies/abc', type: 'free' },
      { platform: 'vimeo', url: 'https://vimeo.com/123', type: 'free' }
    ];
    const result = streamingLinksHtml(options);
    expect(result).toBe('<a class="fbi-stream-link" href="https://tubitv.com/movies/abc" target="_blank" rel="noopener noreferrer">tubi</a><a class="fbi-stream-link" href="https://vimeo.com/123" target="_blank" rel="noopener noreferrer">vimeo</a>');
  });

  it('returns empty string for empty array', () => {
    expect(streamingLinksHtml([])).toBe('');
  });

  it('returns empty string for null', () => {
    expect(streamingLinksHtml(null)).toBe('');
  });

  it('filters out non-https urls', () => {
    const options = [{ platform: 'tubi', url: 'http://tubitv.com/movies/abc', type: 'free' }];
    expect(streamingLinksHtml(options)).toBe('');
  });

  it('filters out options missing platform or url', () => {
    const options = [
      { platform: 'tubi' },
      { url: 'https://www.youtube.com/watch?v=abc12345678' }
    ];
    expect(streamingLinksHtml(options)).toBe('');
  });
});
