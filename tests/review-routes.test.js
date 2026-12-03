'use strict';

jest.mock('../src/modules/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../src/modules/activity-log', () => ({ logActivity: jest.fn() }));
jest.mock('../src/modules/auth', () => ({ ENABLED: true }));

const { pool } = require('../src/modules/db');
const { queueOwnerId, ownerFilter } = require('../src/modules/queue-owner');
const { reviewCreateHandler, reviewPendingHandler, reviewDeleteHandler } = require('../src/modules/routes/review');

function mockResponse() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const user = { sub: 'user-1' };

describe('queue owner and review handlers', () => {
  beforeEach(() => jest.clearAllMocks());

  it('scopes to the signed-in user', () => {
    expect(queueOwnerId({ user })).toBe('user-1');
    expect(queueOwnerId({})).toBeNull();
    expect(ownerFilter({ user }, 3)).toEqual({ sql: ' AND owner_id = $3', params: ['user-1'] });
    expect(ownerFilter({}, 3)).toEqual({ sql: '', params: [] });
  });

  it('rejects a review proposal without data', async () => {
    const res = mockResponse();
    await reviewCreateHandler({ body: {}, user }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'data required' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('inserts a proposal owned by the user', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    const res = mockResponse();
    await reviewCreateHandler({ body: { data: { title: 'Heat' } }, user }, res);
    const params = pool.query.mock.calls[0][1];
    expect(params.slice(1, 6)).toEqual([null, '{"title":"Heat"}', null, 'manual', 'pending']);
    expect(params[7]).toBe('user-1');
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ id: params[0] });
  });

  it('lists only the pending items of the user', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 'r1' }] });
    const res = mockResponse();
    await reviewPendingHandler({ user }, res);
    expect(pool.query.mock.calls[0][0]).toContain("status IN ('pending','failed') AND owner_id = $1");
    expect(pool.query.mock.calls[0][1]).toEqual(['user-1']);
    expect(res.json).toHaveBeenCalledWith([{ id: 'r1' }]);
  });

  it('answers 404 when the user owns no such item', async () => {
    pool.query.mockResolvedValue({ rowCount: 0 });
    const res = mockResponse();
    await reviewDeleteHandler({ params: { id: 'r1' }, user }, res);
    expect(pool.query.mock.calls[0][1]).toEqual(['r1', 'user-1']);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'not found' });
  });
});
