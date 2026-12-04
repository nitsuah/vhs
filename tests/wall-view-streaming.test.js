const { describe, expect, it } = require('@jest/globals');
const fs = require('fs');
const path = require('path');

// Load esc and streamingLinksHtml from source files (ES modules, not importable in Jest CommonJS)
const renderHelpersPath = path.join(__dirname, '..', 'public', 'js', 'modules', 'render-helpers.js');
const wallViewPath = path.join(__dirname, '..', 'public', 'js', 'modules', 'wall-view.js');

const renderHelpersSource = fs.readFileSync(renderHelpersPath, 'utf8').replace(/\r\n/g, '\n');
const wallViewSource = fs.readFileSync(wallViewPath, 'utf8').replace(/\r\n/g, '\n');

// Extract esc from render-helpers.js
const escMatch = renderHelpersSource.match(/^export const esc = .*;$/m);
expect(escMatch).toBeTruthy();
const escSource = escMatch[0].replace(/^export\s+/, '');

// Extract streamingLinksHtml from wall-view.js
const fnMatch = wallViewSource.match(/^export function streamingLinksHtml\(options\) \{[\s\S]*?^}/m);
expect(fnMatch).toBeTruthy();
const fnSource = fnMatch[0].replace(/^export\s+/, '');

// Build the function from extracted sources
const streamingLinksHtml = new Function(escSource + '\n' + fnSource + '\nreturn streamingLinksHtml;')();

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

  it('escapes HTML in platform string', () => {
    const options = [{ platform: '<img src=x onerror=alert(1)>', url: 'https://example.com', type: 'free' }];
    const result = streamingLinksHtml(options);
    expect(result).toBe('<a class="fbi-stream-link" href="https://example.com" target="_blank" rel="noopener noreferrer">&lt;img src=x onerror=alert(1)&gt;</a>');
  });
});
