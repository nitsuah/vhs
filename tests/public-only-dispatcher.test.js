'use strict';

const http = require('http');
const { publicOnlyLookup, publicOnlyDispatcher } = require('../src/modules/public-only-dispatcher');

describe('public-only dispatcher', () => {
  it('stops fetch() from connecting to a name that resolves to a private address', async () => {
    const hit = jest.fn((req, res) => res.end('x'));
    const server = http.createServer(hit);
    await new Promise(r => server.listen(0, r));
    try {
      await expect(fetch(`http://localhost:${server.address().port}/`, { dispatcher: publicOnlyDispatcher }))
        .rejects.toMatchObject({ cause: { message: 'address not allowed' } });
      expect(hit).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it.each([{ all: true }, { all: false }])('answers a public address in the shape asked for (%p)', async options => {
    const answer = await new Promise((resolve, reject) => {
      publicOnlyLookup('93.184.216.34', options, (err, ...rest) => (err ? reject(err) : resolve(rest)));
    });
    expect(answer).toEqual(options.all ? [[{ address: '93.184.216.34', family: 4 }]] : ['93.184.216.34', 4]);
  });
});
