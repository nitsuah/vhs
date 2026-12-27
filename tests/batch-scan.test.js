const { scanBatch } = require('../src/modules/batch-scan');
const { recognizeTapes } = require('../src/modules/vision');

jest.mock('../src/modules/vision');

describe('scanBatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('runs recognizeTapes per photo and attaches index', async () => {
    const mockResults = [
      { items: [{ title: 'A' }], backend: 'ollama', deferred: null },
      { items: [{ title: 'B' }], backend: 'ollama', deferred: null },
    ];
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[0]));
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[1]));

    const images = ['img1', 'img2'];
    const results = await scanBatch(images, { backend: 'ollama' });

    expect(recognizeTapes).toHaveBeenCalledTimes(2);
    expect(recognizeTapes).toHaveBeenCalledWith('img1', { backend: 'ollama' });
    expect(recognizeTapes).toHaveBeenCalledWith('img2', { backend: 'ollama' });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      index: 0,
      items: [{ title: 'A' }],
      backend: 'ollama',
      deferred: null,
    });
    expect(results[1]).toMatchObject({
      index: 1,
      items: [{ title: 'B' }],
      backend: 'ollama',
      deferred: null,
    });
  });

  test('stops after cap is returned', async () => {
    const mockResults = [
      { items: [{ title: 'A' }], backend: 'workers-ai', deferred: null },
      { items: [], backend: 'workers-ai', deferred: 'cap', message: 'cap reached' },
    ];
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[0]));
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[1]));

    const images = ['img1', 'img2', 'img3'];
    const results = await scanBatch(images, { backend: 'workers-ai' });

    expect(recognizeTapes).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({
      index: 0,
      items: [{ title: 'A' }],
      backend: 'workers-ai',
      deferred: null,
    });
    expect(results[1]).toMatchObject({
      index: 1,
      deferred: 'cap',
    });
    expect(results[2]).toMatchObject({
      index: 2,
      skipped: true,
      deferred: 'stopped',
      items: [],
    });
  });

  test('stops after user cap', async () => {
    const mockResult = {
      items: [],
      backend: 'workers-ai',
      deferred: 'user_cap',
      message: 'user cap reached',
    };
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResult));

    const images = ['img1', 'img2'];
    const results = await scanBatch(images, { userId: 'u1', backend: 'workers-ai' });

    expect(recognizeTapes).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      index: 0,
      deferred: 'user_cap',
    });
    expect(results[1]).toMatchObject({
      index: 1,
      skipped: true,
      deferred: 'stopped',
      items: [],
    });
  });

  test('scanBatch with single image and manual backend', async () => {
    const mockResult = {
      items: [],
      backend: 'manual',
      deferred: 'manual',
    };
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResult));

    const images = ['img1'];
    const results = await scanBatch(images, { userId: 'u1', backend: 'manual' });

    expect(recognizeTapes).toHaveBeenCalledTimes(1);
    expect(recognizeTapes).toHaveBeenCalledWith('img1', { userId: 'u1', backend: 'manual' });

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      index: 0,
      items: [],
      backend: 'manual',
      deferred: 'manual',
    });
  });

  test('scanBatch with empty images', async () => {
    const results = await scanBatch([]);
    expect(results).toHaveLength(0);
    expect(recognizeTapes).not.toHaveBeenCalled();
  });

  test('stops after successful cap fallback', async () => {
    const mockResults = [
      { items: [{ title: 'A' }], backend: 'ollama', deferred: null, fallback: 'cap' },
      { items: [{ title: 'B' }], backend: 'ollama', deferred: null, fallback: 'cap' },
    ];
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[0]));
    recognizeTapes.mockImplementationOnce((img, opts) => Promise.resolve(mockResults[1]));

    const images = ['img1', 'img2'];
    const results = await scanBatch(images, { backend: 'ollama' });

    expect(recognizeTapes).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      index: 0,
      items: [{ title: 'A' }],
      backend: 'ollama',
      deferred: null,
    });
    expect(results[1]).toMatchObject({
      index: 1,
      items: [{ title: 'B' }],
      backend: 'ollama',
      deferred: null,
    });
  });
});