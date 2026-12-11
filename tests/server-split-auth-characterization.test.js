'use strict';
// Characterization tests for the sign-in handlers moved out of src/server.js
// (Refs #279). Recorded from the unsplit server.js, with sign-in enabled.
const request = require('supertest');

const mockQuery = jest.fn();
const mockExchange = jest.fn();
jest.mock('../src/modules/db', () => ({ pool: { query: mockQuery }, runMigrations: jest.fn() }));
jest.mock('../src/modules/auth', () => ({
  ENABLED: true,
  getAuthUrl: state => `https://accounts.test/auth?state=${state}`,
  exchangeCode: mockExchange,
  isValidOAuthState: (a, b) => Boolean(a) && a === b,
  mintJWT: payload => `jwt-${payload.sub}`,
  setAuthCookie: (res, token) => res.cookie('vhs_token', token),
  clearAuthCookie: res => res.clearCookie('vhs_token'),
  optionalAuth: (req, _res, next) => { req.user = { sub: 'u1' }; next(); },
  requireAuth: (_req, _res, next) => next(),
  refuseTunneledOpenMode: (_req, _res, next) => next(),
}));

const { app } = require('../src/server.js');

const sql = () => mockQuery.mock.calls.map(([text, params]) => ({ text: text.replace(/\s+/g, ' ').trim(), params }));
const callback = query => request(app).get('/auth/google/callback').query(query).set('Cookie', 'oauth_state=s1');

beforeEach(() => {
  mockQuery.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
  mockExchange.mockReset().mockResolvedValue({ sub: 'u1', email: 'Owner@Example.com', email_verified: true, name: 'Ann' });
  delete process.env.LEGACY_OWNER_EMAIL;
});

it('starts sign-in with a state cookie', async () => {
  const res = await request(app).get('/auth/google');
  const [, state] = res.headers.location.match(/state=(.+)$/);
  expect(res.status).toBe(302);
  expect(res.headers['set-cookie'][0]).toContain(`oauth_state=${state}; Max-Age=600; Path=/;`);
  expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly; SameSite=Lax$/);
});

it.each([[{ error: 'denied' }], [{}], [{ code: 'c', state: 'wrong' }]])('rejects callback %j', async query => {
  const res = await callback(query);
  expect(res.headers.location).toBe('/?auth=error');
  expect(mockExchange).not.toHaveBeenCalled();
});

it('upserts the user and claims legacy rows for the designated owner', async () => {
  process.env.LEGACY_OWNER_EMAIL = ' owner@example.com ';
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  mockQuery.mockResolvedValue({ rows: [], rowCount: 3 });
  const res = await callback({ code: 'c', state: 's1' });
  expect(res.headers.location).toBe('/?tab=collect');
  expect(sql()).toMatchSnapshot();
  expect(log.mock.calls).toMatchSnapshot();
  log.mockRestore();
});

it('redirects to the error page when the code exchange fails', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockExchange.mockRejectedValue(new Error('bad code'));
  expect((await callback({ code: 'c', state: 's1' })).headers.location).toBe('/?auth=error');
  expect(err.mock.calls).toMatchSnapshot();
  err.mockRestore();
});

it('reports the current user and updates sharing', async () => {
  expect((await request(app).get('/auth/me')).body).toEqual({ enabled: true, user: { sub: 'u1' } });
  mockQuery.mockResolvedValueOnce({ rows: [{ share_slug: 'kept' }] });
  expect((await request(app).put('/api/auth/share').send({ collection_public: true })).body).toMatchSnapshot();
  const first = await request(app).put('/api/auth/share').send({ collection_public: true });
  expect(first.body.share_slug).toMatch(/^[0-9a-f-]{36}$/);
  mockQuery.mockReset().mockResolvedValue({ rows: [] });
  expect((await request(app).get('/api/auth/share')).body).toMatchSnapshot();
  expect(sql()).toMatchSnapshot();
});

it('scopes analytics updates to the signed-in owner', async () => {
  await request(app).post('/api/analytics/outcome').send({ job_id: 'job_1', action: 'accepted' });
  expect(sql()).toMatchSnapshot();
});
