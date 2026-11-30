'use strict';

// Direct unit tests for the background worker (src/modules/worker.js), which
// previously had no dedicated test file (44% line coverage). Each test mocks
// pool.query for the exact sequence of calls processJobs() issues so the
// housekeeping steps (stuck-job reset, failed-job retry reset, permanently
// failed conversion) and the main pending-job pipeline can be exercised in
// isolation from the rest of the server.

const mockQuery = jest.fn();
jest.mock('pg', () => ({ Pool: jest.fn(() => ({ query: mockQuery })) }));

const mockRecognizeTapes = jest.fn();
jest.mock('../src/modules/vision', () => ({
  recognizeTapes: (...args) => mockRecognizeTapes(...args),
}));

const mockEnhancedLookup = jest.fn();
jest.mock('../src/modules/omdb', () => ({
  enhancedLookup: (...args) => mockEnhancedLookup(...args),
  callOmdb: jest.fn(),
}));

const mockLogScanAnalytics = jest.fn();
jest.mock('../src/modules/analytics', () => ({
  logScanAnalytics: (...args) => mockLogScanAnalytics(...args),
}));

process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
const { processJobs, isWorkerBusy } = require('../src/modules/worker');

beforeEach(() => {
  mockQuery.mockReset();
  mockRecognizeTapes.mockReset();
  mockEnhancedLookup.mockReset();
  mockLogScanAnalytics.mockReset().mockResolvedValue(undefined);
});

describe('processJobs housekeeping', () => {
  it('resets stuck/failed jobs then returns when nothing is pending', async () => {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // stuck-job reset
      .mockResolvedValueOnce({ rowCount: 0 }) // failed-job retry reset
      .mockResolvedValueOnce({ rows: [] })    // permanently-failed select
      .mockResolvedValueOnce({ rows: [] });   // next pending select — none
    await processJobs();
    expect(mockQuery).toHaveBeenCalledTimes(4);
    expect(mockQuery.mock.calls[0][0]).toMatch(/status='pending'.*WHERE status='processing'/s);
    expect(mockRecognizeTapes).not.toHaveBeenCalled();
  });

  it('converts permanently-failed jobs into review_items and deletes them', async () => {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ id: 'job_x', thumb: 't', error: 'boom' }] })
      .mockResolvedValueOnce({ rows: [] }) // insert review_items
      .mockResolvedValueOnce({ rows: [] }) // delete upload_jobs
      .mockResolvedValueOnce({ rows: [] }); // next pending select — none
    await processJobs();
    expect(mockQuery).toHaveBeenCalledTimes(6);
    expect(mockQuery.mock.calls[3][0]).toMatch(/INSERT INTO review_items/);
    expect(mockQuery.mock.calls[3][1]).toContain('boom');
    expect(mockQuery.mock.calls[4][0]).toMatch(/DELETE FROM upload_jobs/);
  });

  it('falls back to a default fail_reason when the failed job has no error text', async () => {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ id: 'job_y', thumb: null, error: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await processJobs();
    expect(mockQuery.mock.calls[3][1]).toContain('Analysis failed max retries');
  });
});

describe('processJobs pending-job pipeline', () => {
  function withHousekeeping(pendingRow) {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // stuck reset
      .mockResolvedValueOnce({ rowCount: 0 }) // retry reset
      .mockResolvedValueOnce({ rows: [] })    // permFailed select
      .mockResolvedValueOnce({ rows: pendingRow ? [pendingRow] : [] }); // next pending
  }

  it('runs a job end-to-end: Ollama scan, OMDb enrichment, insert, delete', async () => {
    withHousekeeping({ id: 'job_1', image_data: 'b64data', thumb: 'th1' });
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // mark processing
      .mockResolvedValueOnce({ rows: [] }) // existingItems check — none
      .mockResolvedValueOnce({ rows: [] }) // insert review_items
      .mockResolvedValueOnce({ rows: [] }); // delete upload_jobs

    mockRecognizeTapes.mockResolvedValue({ items: [{ title: 'Jaws', confidence: 'high' }], model: 'llava:7b', backend: 'ollama' });
    mockEnhancedLookup.mockResolvedValue({ title: 'Jaws', year: '1975', imdb_id: 'tt0073195' });

    await processJobs();

    expect(mockRecognizeTapes).toHaveBeenCalledWith('b64data', { backend: undefined, model: undefined, userId: null });
    expect(mockEnhancedLookup).toHaveBeenCalled();
    expect(mockLogScanAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'job_1', omdbVerified: true })
    );
    const insertCall = mockQuery.mock.calls[6];
    expect(insertCall[0]).toMatch(/INSERT INTO review_items/);
    expect(insertCall[1][1]).toBe('job_1');
    const deleteCall = mockQuery.mock.calls[7];
    expect(deleteCall[0]).toMatch(/DELETE FROM upload_jobs/);
  });

  it('keeps the raw title when OMDb has no confident match', async () => {
    withHousekeeping({ id: 'job_2', image_data: 'b64', thumb: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    mockRecognizeTapes.mockResolvedValue({ items: [{ title: 'Unreadable Spine', confidence: 'low' }], model: 'llava:7b', backend: 'ollama' });
    mockEnhancedLookup.mockResolvedValue(null);

    await processJobs();

    expect(mockLogScanAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ omdbVerified: false })
    );
  });

  it('skips a job that already has review_items (duplicate-processing guard)', async () => {
    withHousekeeping({ id: 'job_3', image_data: 'b64', thumb: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // mark processing
      .mockResolvedValueOnce({ rows: [{ id: 'rev_existing' }] }) // existingItems — found
      .mockResolvedValueOnce({ rows: [] }); // delete upload_jobs

    await processJobs();

    expect(mockRecognizeTapes).not.toHaveBeenCalled();
    expect(mockQuery.mock.calls[6][0]).toMatch(/DELETE FROM upload_jobs/);
  });

  it('marks the job failed and bumps retry_count when the Ollama call throws', async () => {
    withHousekeeping({ id: 'job_4', image_data: 'b64', thumb: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // mark processing
      .mockResolvedValueOnce({ rows: [] }) // existingItems — none
      .mockResolvedValueOnce({ rows: [] }); // the failure UPDATE

    mockRecognizeTapes.mockRejectedValue(new Error('ollama down'));

    await processJobs();

    const failCall = mockQuery.mock.calls[6];
    expect(failCall[0]).toMatch(/status='failed'.*retry_count=retry_count\+1/s);
    expect(failCall[1][0]).toBe('ollama down');
  });
});

describe('processJobs resilience', () => {
  it('swallows an outer pool failure and releases the busy guard', async () => {
    mockQuery.mockRejectedValue(new Error('pool unreachable'));
    await expect(processJobs()).resolves.toBeUndefined();
    expect(isWorkerBusy()).toBe(false);
  });

  it('re-entrant call is a no-op while a run is already in flight', async () => {
    let releaseHousekeeping;
    mockQuery.mockImplementationOnce(
      () => new Promise(resolve => { releaseHousekeeping = () => resolve({ rowCount: 0 }); })
    );
    const first = processJobs();
    expect(isWorkerBusy()).toBe(true);

    // A second call while the first is still running must return immediately
    // without touching the mock query queue.
    const callsBeforeSecond = mockQuery.mock.calls.length;
    await processJobs();
    expect(mockQuery.mock.calls.length).toBe(callsBeforeSecond);

    // Unblock the first run so it can finish housekeeping and exit cleanly.
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    releaseHousekeeping();
    await first;
    expect(isWorkerBusy()).toBe(false);
  });
});

describe('processJobs owner propagation', () => {
  it('copies owner_id onto review items created from a permanently failed job', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'J1', thumb: 't', error: 'boom', owner_id: 'u1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await processJobs();
    const insert = mockQuery.mock.calls.find(([sql]) => /INSERT INTO review_items/.test(sql));
    expect(insert[0]).toContain('owner_id');
    expect(insert[1].at(-1)).toBe('u1');
  });

  it('copies owner_id onto review items and analytics for a processed job', async () => {
    mockRecognizeTapes.mockResolvedValue({ items: [{ title: 'Jaws' }], model: 'llava:7b', backend: 'ollama' });
    mockEnhancedLookup.mockResolvedValue(null);
    mockQuery.mockImplementation(async (sql) => {
      if (/SELECT id, image_data/.test(sql)) return { rows: [{ id: 'J1', image_data: 'x', thumb: 't', owner_id: 'u1' }] };
      return { rows: [] };
    });
    await processJobs();
    const insert = mockQuery.mock.calls.find(([sql]) => /INSERT INTO review_items/.test(sql));
    expect(insert[1].at(-1)).toBe('u1');
    expect(mockLogScanAnalytics).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'J1', ownerId: 'u1' }));
    mockQuery.mockReset();
  });
});

describe('processJobs deferred vision results', () => {
  function withPending(pendingRow) {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: pendingRow ? [pendingRow] : [] });
  }

  it('queues a pending manual-review item when the daily cap is hit, without retrying', async () => {
    withPending({ id: 'job_cap', image_data: 'b64', thumb: 'th', owner_id: 'u1' });
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // mark processing
      .mockResolvedValueOnce({ rows: [] }) // existingItems — none
      .mockResolvedValueOnce({ rows: [] }) // insert review_items
      .mockResolvedValueOnce({ rows: [] }); // delete upload_jobs

    mockRecognizeTapes.mockResolvedValue({
      items: [],
      model: '@cf/meta/llama-3.2-11b-vision-instruct',
      backend: 'workers-ai',
      deferred: 'cap',
      message: 'Daily free Workers AI scan cap reached. This photo was saved for manual review — add the title from the picture.',
    });

    await processJobs();

    expect(mockRecognizeTapes).toHaveBeenCalledWith('b64', expect.objectContaining({ userId: 'u1' }));
    const insert = mockQuery.mock.calls.find(([sql]) => /INSERT INTO review_items/.test(sql));
    expect(insert).toBeTruthy();
    expect(insert[0]).toMatch(/fail_reason/);
    expect(insert[1].join(' ')).toContain('Daily free Workers AI scan cap reached');
    expect(insert[1]).toContain('pending');
    expect(insert[1].at(-1)).toBe('u1');
    const failUpdate = mockQuery.mock.calls.find(([sql]) => /status='failed'.*retry_count=retry_count\+1/.test(sql));
    expect(failUpdate).toBeUndefined();
  });

  it('queues a pending manual-review item when Workers AI errors and Ollama is unavailable', async () => {
    withPending({ id: 'job_err', image_data: 'b64', thumb: null, owner_id: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    mockRecognizeTapes.mockResolvedValue({
      items: [],
      model: '@cf/meta/llama-3.2-11b-vision-instruct',
      backend: 'workers-ai',
      deferred: 'error',
      message: 'Workers AI could not read this photo (boom). Saved for manual review.',
    });

    await processJobs();

    const insert = mockQuery.mock.calls.find(([sql]) => /INSERT INTO review_items/.test(sql));
    expect(insert[1].join(' ')).toMatch(/manual review/);
  });
});

describe('processJobs backend selection', () => {
  function withPendingRow(row) {
    mockQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row] });
  }

  it('passes the backend and model chosen in the UI through to recognizeTapes', async () => {
    withPendingRow({ id: 'job_b', image_data: 'b64', thumb: null, vision_backend: 'ollama', vision_model: 'moondream' });
    mockQuery
      .mockResolvedValueOnce({ rowCount: 1 }) // claim
      .mockResolvedValueOnce({ rows: [] })    // existing review_items
      .mockResolvedValueOnce({ rows: [] })    // insert
      .mockResolvedValueOnce({ rows: [] });   // delete
    mockRecognizeTapes.mockResolvedValue({ items: [{ title: 'Alien' }], model: 'moondream', backend: 'ollama' });
    mockEnhancedLookup.mockResolvedValue(null);

    await processJobs();

    expect(mockRecognizeTapes).toHaveBeenCalledWith('b64', { backend: 'ollama', model: 'moondream', userId: null });
    expect(mockQuery.mock.calls[3][0]).toMatch(/vision_backend, vision_model/);
  });

  it('claims the job atomically and skips it when another isolate already did', async () => {
    withPendingRow({ id: 'job_c', image_data: 'b64', thumb: null });
    mockQuery.mockResolvedValueOnce({ rowCount: 0 }); // claim lost

    await processJobs();

    expect(mockQuery.mock.calls[4][0]).toMatch(/WHERE id=\$2 AND status='pending'/);
    expect(mockRecognizeTapes).not.toHaveBeenCalled();
  });

  it('turns a manual-review job into a pending review item without calling AI', async () => {
    withPendingRow({ id: 'job_m', image_data: 'b64', thumb: 't', vision_backend: 'manual' });
    mockQuery
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    mockRecognizeTapes.mockResolvedValue({ items: [], model: null, backend: 'manual', deferred: 'manual', message: 'Manual review selected — add the title from the picture.' });

    await processJobs();

    const insert = mockQuery.mock.calls.find(([sql]) => /INSERT INTO review_items/.test(sql));
    expect(insert[1].join(' ')).toMatch(/Manual review selected/);
  });
});

describe('processJobs busy guard', () => {
  it('ignores a busy flag left behind by an abandoned pass', async () => {
    const realNow = Date.now;
    let release;
    mockQuery.mockImplementationOnce(() => new Promise(r => { release = r; })); // first pass hangs
    const first = processJobs();
    expect(isWorkerBusy()).toBe(true);
    // A concurrent pass is skipped while the first one is fresh.
    await processJobs();
    expect(mockQuery).toHaveBeenCalledTimes(1);
    // Two minutes later the flag is treated as stale and a new pass runs.
    Date.now = () => realNow() + 3 * 60 * 1000;
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    await processJobs();
    expect(mockQuery.mock.calls.length).toBeGreaterThan(1);
    Date.now = realNow;
    release({ rowCount: 0 });
    await first;
  });
});
