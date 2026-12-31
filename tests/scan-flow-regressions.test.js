'use strict';
const { itemsFromAiText } = require('../src/modules/json-parser');

describe('itemsFromAiText', () => {
  it('drops entries a model returns without a usable title and stringifies numeric ones', () => {
    const items = itemsFromAiText('[null,"x",{"year":"1984"},{"title":"  "},{"title":1984},{"title":"Labyrinth"}]');
    expect(items.map((i) => i.title)).toEqual(['1984', 'Labyrinth']);
  });

  it('accepts a single object', () => {
    expect(itemsFromAiText('{"title":"Gremlins"}')).toEqual([{ title: 'Gremlins' }]);
  });

  it.each(['[]', 'I cannot read this image.', ''])('returns no items for %p', (text) => {
    expect(itemsFromAiText(text)).toEqual([]);
  });
});

describe('processJobs with nothing recognised', () => {
  afterEach(() => jest.resetModules());

  it('queues a manual review card instead of dropping the job', async () => {
    jest.resetModules();
    const query = jest.fn(async (sql) => {
      if (sql.includes("WHERE status='pending'")) {
        return { rows: [{ id: 'job_1', image_data: 'aGk=', thumb: 't', owner_id: null }] };
      }
      return { rows: [], rowCount: 1 };
    });
    jest.doMock('../src/modules/db', () => ({ pool: { query } }));
    jest.doMock('../src/modules/vision', () => ({
      recognizeTapes: jest.fn(async () => ({ items: [], deferred: null, message: null })),
    }));
    const { processJobs } = require('../src/modules/worker');

    await processJobs();

    const insert = query.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO review_items'));
    expect(insert[1]).toEqual(expect.arrayContaining(['job_1', 't', 'pending']));
    expect(insert[1].join(' ')).toContain('No tapes could be read');
    expect(query.mock.calls.some(([sql]) => sql.startsWith('DELETE FROM upload_jobs'))).toBe(true);
  });
});
