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

  it('returns link for tubi with m path', () => {
    const options = [{ platform: 'tubi', url: 'https://tubitv.com/m/1', type: 'free' }];
    const result = streamingLinksHtml(options);
    expect(result).toBe('<a class="fbi-stream-link" href="https://tubitv.com/m/1" target="_blank" rel="noopener noreferrer">tubi</a>');
  });

  it('returns empty string for http url', () => {
    const options = [{ platform: 'x', url: 'http://not-https.com', type: 'free' }];
    expect(streamingLinksHtml(options)).toBe('');
  });

  it('escapes script tag in platform string', () => {
    const options = [{ platform: '<script>', url: 'https://a.com', type: 'free' }];
    const result = streamingLinksHtml(options);
    expect(result).toBe('<a class="fbi-stream-link" href="https://a.com" target="_blank" rel="noopener noreferrer">&lt;script&gt;</a>');
  });
});

// Extract streamingGen, streamingLinksHtml, and loadStreamingOptions together from wall-view.js (they share scope)
const loadFnMatch = wallViewSource.match(/const streamingGen = new WeakMap\(\);[\s\S]*?export async function loadStreamingOptions\(title, overlay\) \{[\s\S]*?^\}/m);

const rlnMatch = renderHelpersSource.match(/^export function rateLimitNote\(res\) \{[\s\S]*?^}/m);
expect(rlnMatch).toBeTruthy();
const rlnSource = rlnMatch[0].replace(/^export\s+/, '');

const ltMatch = renderHelpersSource.match(/^const LOOKUP_DISALLOWED = .*;\nexport function lookupTitle\(title\) \{[\s\S]*?^}/m);
expect(ltMatch).toBeTruthy();
const ltSource = ltMatch[0].replace(/^export\s+/m, '');
const lookupTitle = new Function(ltSource + '\nreturn lookupTitle;')();

function buildLoader(fetchMock, documentMock) {
  const source = loadFnMatch[0].replace(/export\s+async\s+function/, 'async function');
  return new Function('fetch', 'document', escSource + '\n' + rlnSource + '\n' + ltSource + '\n' + fnSource + '\n' + source + '\nreturn loadStreamingOptions;')(fetchMock, documentMock);
}

function fakeOverlay() {
  const rows = [];
  return {
    rows,
    querySelector: () => rows[0] || null,
    appendChild: (row) => { row.remove = () => rows.splice(rows.indexOf(row), 1); rows.push(row); }
  };
}

const fakeDocument = { createElement: () => ({}) };
const reply = (url) => ({ ok: true, json: async () => ({ options: [{ platform: 'tubi', url }] }) });

describe('lookupTitle (keeps saved titles searchable)', () => {
  it('turns characters the public routes refuse into spaces', () => {
    expect(lookupTitle('Alien [Director\'s Cut] {1979}')).toBe("Alien Director's Cut 1979");
    expect(lookupTitle('Tron<script>')).toBe('Tron script');
  });
  it('leaves supported titles unchanged and caps the length', () => {
    expect(lookupTitle('Amélie: Le Fabuleux Destin (2001)')).toBe('Amélie: Le Fabuleux Destin (2001)');
    expect(lookupTitle('x'.repeat(250))).toHaveLength(200);
  });
  it('trailer views find #fbi-loading in the overlay, not the iframe wrapper', () => {
    const listViewSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'list-view.js'), 'utf8');
    for (const src of [wallViewSource, listViewSource]) {
      expect(src).toContain("(fbiOverlay || container).querySelector('#fbi-loading')");
    }
  });
  it('is what both trailer views and the streaming loader send', () => {
    expect(wallViewSource.match(/encodeURIComponent\(lookupTitle\(title\)\)/g)).toHaveLength(2);
  });
});

describe('loadStreamingOptions', () => {
  it('shows its own wait message on 429, even when no trailer request explains it', async () => {
    const load = buildLoader(async () => ({ status: 429, ok: false, headers: { get: () => '42' } }), fakeDocument);
    const overlay = fakeOverlay();
    await load('Busy', overlay);
    expect(overlay.rows).toHaveLength(1);
    expect(overlay.rows[0].textContent).toBe('Too many requests, try again in 42s');
  });

  it('clears the wait message on the next load', async () => {
    let call = 0;
    const load = buildLoader(async () => (call++ === 0
      ? { status: 429, ok: false, headers: { get: () => '5' } }
      : reply('https://tubitv.com/m/2')), fakeDocument);
    const overlay = fakeOverlay();
    await load('Busy', overlay);
    await load('Busy', overlay);
    expect(overlay.rows).toHaveLength(1);
    expect(overlay.rows[0].innerHTML).toContain('https://tubitv.com/m/2');
  });

  it('appends a row of links to the container', async () => {
    const load = buildLoader(async () => reply('https://tubitv.com/m/1'), fakeDocument);
    const overlay = fakeOverlay();
    await load('Test', overlay);
    expect(overlay.rows).toHaveLength(1);
    expect(overlay.rows[0].innerHTML).toContain('https://tubitv.com/m/1');
  });

  it('ignores a stale response for the same container', async () => {
    const pending = [];
    const load = buildLoader(() => new Promise((resolve) => pending.push(resolve)), fakeDocument);
    const overlay = fakeOverlay();
    const first = load('Old', overlay);
    const second = load('New', overlay);
    pending[1](reply('https://example.com/new'));
    pending[0](reply('https://example.com/old'));
    await Promise.all([first, second]);
    expect(overlay.rows).toHaveLength(1);
    expect(overlay.rows[0].innerHTML).toContain('https://example.com/new');
  });

  it('keeps requests for different containers independent', async () => {
    const pending = [];
    const load = buildLoader(() => new Promise((resolve) => pending.push(resolve)), fakeDocument);
    const trailer = fakeOverlay();
    const detail = fakeOverlay();
    const first = load('Trailer', trailer);
    const second = load('Detail', detail);
    pending[1](reply('https://example.com/detail'));
    pending[0](reply('https://example.com/trailer'));
    await Promise.all([first, second]);
    expect(trailer.rows).toHaveLength(1);
    expect(trailer.rows[0].innerHTML).toContain('https://example.com/trailer');
    expect(detail.rows).toHaveLength(1);
    expect(detail.rows[0].innerHTML).toContain('https://example.com/detail');
  });

  it('has a container for the detail view in the markup', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    expect(html).toContain('id="detail-streaming-links"');
  });
});

describe('rateLimitNote (429 handling for public routes)', () => {
  const m = renderHelpersSource.match(/^export function rateLimitNote\(res\) \{[\s\S]*?^}/m);
  expect(m).toBeTruthy();
  const rateLimitNote = new Function(m[0].replace(/^export\s+/, '') + '\nreturn rateLimitNote;')();
  const res = (status, retry) => ({ status, headers: { get: () => retry } });

  it('ignores non-429 responses', () => {
    expect(rateLimitNote(res(200))).toBeNull();
    expect(rateLimitNote(res(500))).toBeNull();
  });
  it('uses Retry-After when present', () => {
    expect(rateLimitNote(res(429, '17'))).toBe('Too many requests, try again in 17s');
  });
  it('falls back to a generic message', () => {
    expect(rateLimitNote(res(429, null))).toBe('Too many requests, try again shortly');
  });
  it('is used by both trailer views and the streaming loader', () => {
    expect(wallViewSource).toMatch(/rateLimitNote\(res\)/);
    const list = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'list-view.js'), 'utf8');
    expect(list).toMatch(/rateLimitNote\(res\)/);
  });
});
