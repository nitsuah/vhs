'use strict';

const { describe, expect, it } = require('@jest/globals');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'list-view.js'), 'utf8')
  .replace(/\r\n/g, '\n');
const fnSource = source.match(/^async function searchYoutubeTrailer\(title, container, fbiOverlay\) \{[\s\S]*?^}/m)[0];

function build(loadStreamingOptions) {
  const fetchMock = async () => ({ ok: false });
  const quiet = { error: () => {} };
  return new Function('fetch', 'console', 'lookupTitle', 'rateLimitNote', 'loadStreamingOptions', `${fnSource}\nreturn searchYoutubeTrailer;`)(
    fetchMock, quiet, t => t, () => null, loadStreamingOptions);
}

const element = () => ({ querySelector: () => null });

describe('table view trailer', () => {
  it('imports loadStreamingOptions from wall-view.js', () => {
    expect(source).toMatch(/^import \{[^}]*\bloadStreamingOptions\b[^}]*\} from '\.\/wall-view\.js';$/m);
  });

  it('loads the watch options for the tape into the overlay', async () => {
    const calls = [];
    const overlay = element();
    await build((...args) => calls.push(args))('Tron', element(), overlay);
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('Tron');
    expect(calls[0][1]).toBe(overlay);
  });

  it('does not load them when there is no overlay', async () => {
    const calls = [];
    await build((...args) => calls.push(args))('Tron', element(), null);
    expect(calls).toHaveLength(0);
  });
});