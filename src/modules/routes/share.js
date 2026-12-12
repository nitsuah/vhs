// ── COLLECTION SHARING ────────────────────────────────────────────────────────
'use strict';

const { randomUUID } = require('crypto');
const { pool } = require('../db');
const { serverError } = require('../http-errors');

// Update sharing settings: toggle collection_public, get/generate share_slug
async function shareUpdateHandler(req, res) {
  const { collection_public } = req.body;
  if (typeof collection_public !== 'boolean') {
    return res.status(400).json({ error: 'collection_public must be a boolean' });
  }
  const sub = req.user.sub;
  try {
    // Generate slug on first share if needed
    const { rows } = await pool.query('SELECT share_slug FROM users WHERE id=$1', [sub]);
    let slug = rows[0]?.share_slug;
    if (!slug && collection_public) {
      slug = randomUUID();
      await pool.query(
        'UPDATE users SET share_slug=$1, collection_public=$2 WHERE id=$3',
        [slug, collection_public, sub]
      );
    } else {
      await pool.query('UPDATE users SET collection_public=$1 WHERE id=$2', [collection_public, sub]);
    }
    res.json({ collection_public, share_slug: slug || null });
  } catch (err) {
    serverError(res, err);
  }
}

// Get current user's share settings
async function shareGetHandler(req, res) {
  try {
    const { rows } = await pool.query(
      'SELECT collection_public, share_slug FROM users WHERE id=$1',
      [req.user.sub]
    );
    const row = rows[0] || { collection_public: false, share_slug: null };
    res.json(row);
  } catch (err) {
    serverError(res, err);
  }
}

// ── Public share endpoint ───────────────────────────────────────────────────────
async function publicShareHandler(req, res) {
  try {
    const { rows: users } = await pool.query(
      'SELECT id, display_name, avatar_url FROM users WHERE share_slug=$1 AND collection_public=true',
      [req.params.slug]
    );
    if (!users.length) return res.status(404).json({ error: 'collection not found or private' });
    const owner = users[0];
    const { rows: tapes } = await pool.query(
      'SELECT data FROM tapes WHERE owner_id=$1 ORDER BY scanned_at DESC',
      [owner.id]
    );
    res.json({ owner, tapes: tapes.map(r => r.data) });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = { shareUpdateHandler, shareGetHandler, publicShareHandler };
