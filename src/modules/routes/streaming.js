'use strict';

const { searchStreamingOptions } = require('../streaming');

async function streamingHandler(req, res) {
  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  if (!title) return res.status(400).json({ error: 'title required' });
  try {
    const options = await searchStreamingOptions(title);
    res.json({ options });
  } catch (err) {
    console.error('[streaming] handler error:', err.message);
    res.status(500).json({ error: err.message, options: [] });
  }
}

module.exports = { streamingHandler };
