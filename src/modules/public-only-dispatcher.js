// ── CONNECT-TIME ADDRESS CHECK ────────────────────────────────────────────────
// A check made before fetch() can pass while the connection itself gets a
// different DNS answer. This checks the answer the socket actually uses.
'use strict';

const dns = require('dns');
const { Agent } = require('undici');
const { isPrivateAddress } = require('./ip-guard');

function publicOnlyLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, records) => {
    if (err) return callback(err);
    if (!records.length || records.some(r => isPrivateAddress(r.address))) {
      return callback(new Error('address not allowed'));
    }
    if (options.all) return callback(null, records);
    callback(null, records[0].address, records[0].family);
  });
}

const publicOnlyDispatcher = new Agent({ connect: { lookup: publicOnlyLookup } });

module.exports = { publicOnlyLookup, publicOnlyDispatcher };
