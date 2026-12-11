'use strict';
// Shared mocks and hooks for the tests/server-*.test.js files. Require this
// before anything under src/ so the mocks are registered first.
const request = require('supertest');

// Must mock pg and http-proxy-middleware before requiring server.js
const mockQuery = jest.fn();
const mockClientQuery = jest.fn();
const mockClient = { query: mockClientQuery, release: jest.fn() };
const mockConnect = jest.fn();
jest.mock('pg', () => ({ Pool: jest.fn(() => ({ query: mockQuery, connect: mockConnect })) }));
jest.mock('http-proxy-middleware', () => ({
  createProxyMiddleware: () => (_req, _res, next) => next(),
}));
// Prevent openssl/fs calls during test load
jest.mock('child_process', () => ({ execSync: jest.fn() }));
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: () => true,
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
  readdirSync: () => [],        // no migrations to run in tests
  readFileSync: () => Buffer.from('test'),
}));

// Keep the real lookup functions as defaults for existing GET tests; proposal
// route tests override these module-level references without live providers.
jest.mock('../../src/modules/omdb', () => {
  const actual = jest.requireActual('../../src/modules/omdb');
  return { ...actual, enhancedLookup: jest.fn(actual.enhancedLookup) };
});
jest.mock('../../src/modules/tmdb', () => {
  const actual = jest.requireActual('../../src/modules/tmdb');
  return { ...actual, tmdbLookup: jest.fn(actual.tmdbLookup) };
});
jest.mock('../../src/modules/ollama', () => {
  const actual = jest.requireActual('../../src/modules/ollama');
  return { ...actual, resolveOllamaUrl: jest.fn(actual.resolveOllamaUrl) };
});

process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
process.env.OMDB_API_KEY = '';
process.env.TMDB_KEY = '';
process.env.FETCH_IMAGE_HOST_ALLOWLIST = 'example.com';
const { app } = require('../../src/server.js');
const { enhancedLookup } = require('../../src/modules/omdb');
const { tmdbLookup } = require('../../src/modules/tmdb');
const { resolveOllamaUrl } = require('../../src/modules/ollama');
const actualEnhancedLookup = jest.requireActual('../../src/modules/omdb').enhancedLookup;
const actualTmdbLookup = jest.requireActual('../../src/modules/tmdb').tmdbLookup;
const actualResolveOllamaUrl = jest.requireActual('../../src/modules/ollama').resolveOllamaUrl;

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

beforeEach(() => {
  mockQuery.mockReset();
  mockClientQuery.mockReset();
  mockConnect.mockReset().mockResolvedValue(mockClient);
  mockClient.release.mockReset();
  enhancedLookup.mockClear();
  tmdbLookup.mockClear();
  resolveOllamaUrl.mockClear();
  enhancedLookup.mockImplementation(actualEnhancedLookup);
  tmdbLookup.mockImplementation(actualTmdbLookup);
  resolveOllamaUrl.mockImplementation(actualResolveOllamaUrl);
});

module.exports = {
  request, app, mockQuery, mockClientQuery, mockClient, mockConnect,
  enhancedLookup, tmdbLookup, resolveOllamaUrl,
};
