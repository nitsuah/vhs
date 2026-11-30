// ── PER-USER DAILY LIMITS ─────────────────────────────────────────────────────
// Counts AI scans and lookups per signed-in user per UTC day. Requests with no
// user (local single-user open mode) are not limited.
'use strict';

const { pool } = require('./db');
const { ENABLED } = require('./auth');
const { USER_DAILY_SCAN_CAP, USER_DAILY_LOOKUP_CAP } = require('./config');

const CAPS = { scan: USER_DAILY_SCAN_CAP, lookup: USER_DAILY_LOOKUP_CAP };

function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function nextUtcMidnight(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

// Atomically takes one unit. `day` is set only when a unit was counted, so it
// can be handed to releaseUserUnit.
async function reserveUserUnit(userId, kind, now = new Date()) {
  if (!userId) return { allowed: true, day: null };
  const day = utcDay(now);
  try {
    const { rows } = await pool.query(
      `INSERT INTO user_daily_usage (day, user_id, kind, used)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT (day, user_id, kind) DO UPDATE
         SET used = user_daily_usage.used + 1
         WHERE user_daily_usage.used < $4
       RETURNING used`,
      [day, userId, kind, CAPS[kind]]
    );
    return rows && rows.length ? { allowed: true, day } : { allowed: false, day: null };
  } catch (err) {
    // Same policy as the shared scan cap: a missing table or counter error
    // must not take the feature down, but it has to be visible.
    console.warn('user quota reserve failed:', err.message);
    return { allowed: true, day: null };
  }
}

async function releaseUserUnit(userId, kind, day) {
  if (!userId || !day) return;
  try {
    await pool.query(
      `UPDATE user_daily_usage SET used = GREATEST(used - 1, 0)
        WHERE day = $1 AND user_id = $2 AND kind = $3`,
      [day, userId, kind]
    );
  } catch (err) {
    console.warn('user quota release failed:', err.message);
  }
}

// For route handlers: counts one lookup, or answers 429 and returns false.
async function takeLookup(req, res) {
  const userId = ENABLED && req.user ? req.user.sub : null;
  // One timestamp for both the counted day and the reset time, so a query that
  // crosses UTC midnight cannot report the reset a day late.
  const now = new Date();
  const { allowed } = await reserveUserUnit(userId, 'lookup', now);
  if (allowed) return true;
  const reset = nextUtcMidnight(now);
  res.set('Retry-After', String(Math.max(1, Math.ceil((reset - Date.now()) / 1000))));
  res.status(429).json({
    error: 'daily_limit',
    message: `Daily limit of ${CAPS.lookup} lookups reached; resets 00:00 UTC`,
    limit: CAPS.lookup,
    resetsAt: reset.toISOString(),
  });
  return false;
}

module.exports = { reserveUserUnit, releaseUserUnit, takeLookup };
