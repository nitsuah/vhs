'use strict';

// The address that is checked must be the address that is fetched.
process.env.FETCH_IMAGE_HOST_ALLOWLIST = 'example.com';

const dns = require('dns').promises;
const { fetchImageHandler } = require('../src/modules/routes/fetch-image');

function run(url) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  return fetchImageHandler({ query: { url } }, res).then(() => res);
}

describe('fetch-image URL parsing', () => {
  const realFetch = global.fetch;
  let lookup;
  beforeEach(() => {
    lookup = jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
  });
  afterEach(() => { lookup.mockRestore(); global.fetch = realFetch; });

  it.each([
    'http://127.0.0.1\\.example.com/a.jpg',
    'http://127.0.0.1#.example.com',
    'http://169.254.169.254?.example.com',
    'http://2130706433\\@.example.com/a.jpg',
  ])('refuses %s without fetching', async (url) => {
    const res = await run(url);
    expect(res.code).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('answers 403 when the host does not resolve', async () => {
    lookup.mockRejectedValue(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }));
    expect((await run('https://missing.example.com/a.jpg')).code).toBe(403);
  });

  it('looks up and fetches the same host', async () => {
    await run('https://IMG.example.com/a.jpg?x=1');
    expect(lookup).toHaveBeenCalledWith('img.example.com', { all: true });
    expect(global.fetch.mock.calls[0][0]).toBe('https://img.example.com/a.jpg?x=1');
  });
});
