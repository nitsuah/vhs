const { recognizeTapes } = require('./vision');

const STOPPED_MESSAGE = 'Batch scan stopped: a daily or user cap was reached for an earlier photo.';

async function scanBatch(images, opts = {}) {
  const results = [];
  let stopped = false;

  for (let i = 0; i < images.length; i++) {
    if (stopped) {
      results.push({
        index: i,
        items: [],
        backend: null,
        model: null,
        deferred: 'stopped',
        message: STOPPED_MESSAGE,
        fallback: null,
        skipped: true,
      });
      continue;
    }

    const result = await recognizeTapes(images[i], opts);
    const entry = { ...result, index: i };

    if ((entry.deferred === 'cap' || entry.deferred === 'user_cap') || entry.fallback === 'cap') {
      stopped = true;
    }

    results.push(entry);
  }

  return results;
}

module.exports = { scanBatch, STOPPED_MESSAGE };
