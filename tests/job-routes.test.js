'use strict';

jest.mock('../src/modules/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../src/modules/auth', () => ({ ENABLED: true }));

const { pool } = require('../src/modules/db');
const jobs = require('../src/modules/routes/jobs');

function mockResponse() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const user = { sub: 'user-1' };

describe('job handlers', () => {
  beforeEach(() => jest.resetAllMocks());

  async function run(handler, req = {}) {
    const res = mockResponse();
    await handler({ user, params: { id: 'j1' }, ...req }, res);
    return res;
  }

  it('counts jobs and pending reviews of the user', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ status: 'done', c: '4' }] })
      .mockResolvedValueOnce({ rows: [{ c: '2' }] });
    const res = await run(jobs.jobStatusHandler);
    expect(res.json).toHaveBeenCalledWith({ pending: 0, processing: 0, done: 4, failed: 0, review_pending: 2 });
  });

  it('lists in-flight jobs scoped to the user', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 'j1' }] });
    const res = await run(jobs.jobInflightHandler);
    expect(pool.query.mock.calls[0][1]).toEqual(['user-1']);
    expect(res.json).toHaveBeenCalledWith([{ id: 'j1' }]);
  });

  it('reports how many failed jobs were requeued', async () => {
    pool.query.mockResolvedValue({ rowCount: 3 });
    const res = await run(jobs.jobRetryFailedHandler);
    expect(res.json).toHaveBeenCalledWith({ ok: true, requeued: 3 });
  });

  it('answers 404 for a job that cannot be retried', async () => {
    pool.query.mockResolvedValue({ rowCount: 0 });
    const res = await run(jobs.jobRetryHandler);
    expect(pool.query.mock.calls[0][1]).toEqual(['j1', 'user-1']);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'not found or not retryable' });
  });

  it('returns one job or 404', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'j1' }] }).mockResolvedValueOnce({ rows: [] });
    expect((await run(jobs.jobGetHandler)).json).toHaveBeenCalledWith({ id: 'j1' });
    expect((await run(jobs.jobGetHandler)).status).toHaveBeenCalledWith(404);
  });

  it('deletes only a job the user owns', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    expect((await run(jobs.jobDeleteHandler)).json).toHaveBeenCalledWith({ ok: true });
    expect((await run(jobs.jobDeleteHandler)).status).toHaveBeenCalledWith(404);
  });
});
