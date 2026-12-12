// ── SIGN-IN ROUTES ────────────────────────────────────────────────────────────
'use strict';

const { randomUUID } = require('crypto');
const { APP_BASE_URL } = require('../config');
const {
  ENABLED: AUTH_ENABLED,
  getAuthUrl, exchangeCode, isValidOAuthState, mintJWT,
  setAuthCookie, clearAuthCookie,
} = require('../auth');
const { pool } = require('../db');

function authMeHandler(req, res) {
  res.json({ enabled: AUTH_ENABLED, user: req.user || null });
}

function googleStartHandler(_req, res) {
  if (!AUTH_ENABLED) return res.status(503).json({ error: 'auth not configured' });
  const state = randomUUID();
  const secure = APP_BASE_URL.startsWith('https://');
  res.cookie('oauth_state', state, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 10 * 60 * 1000 });
  res.redirect(getAuthUrl(state));
}

async function googleCallbackHandler(req, res) {
  if (!AUTH_ENABLED) return res.status(503).json({ error: 'auth not configured' });
  const { code, error, state } = req.query;
  const cookieState = req.cookies?.oauth_state;
  // Consume state on every callback, including provider errors and invalid attempts.
  res.clearCookie('oauth_state', { path: '/' });
  if (error || !code) return res.redirect('/?auth=error');
  if (!isValidOAuthState(state, cookieState)) return res.redirect('/?auth=error');
  try {
    const payload = await exchangeCode(String(code));
    // Upsert user into DB
    await pool.query(`
      INSERT INTO users(id, email, display_name, avatar_url)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (id) DO UPDATE
        SET email = EXCLUDED.email,
            display_name = EXCLUDED.display_name,
            avatar_url = EXCLUDED.avatar_url
    `, [payload.sub, payload.email, payload.name || null, payload.picture || null]);

    // Claim any null-owner (pre-auth) tapes for the designated legacy owner.
    // Idempotent: new tapes always get owner_id from the auth layer, so after the
    // first login only 0 rows match and subsequent runs are no-ops. Requires a
    // verified email on the Google token.
    const legacyEmail = (process.env.LEGACY_OWNER_EMAIL || '').trim().toLowerCase();
    if (legacyEmail && payload.email_verified === true && String(payload.email || '').toLowerCase() === legacyEmail) {
      const { rowCount } = await pool.query(
        'UPDATE tapes SET owner_id = $1 WHERE owner_id IS NULL',
        [payload.sub]
      );
      if (rowCount > 0) console.log(`✓ Claimed ${rowCount} legacy tapes for the designated legacy owner`);
      for (const table of ['upload_jobs', 'review_items', 'scan_analytics']) {
        await pool.query(`UPDATE ${table} SET owner_id = $1 WHERE owner_id IS NULL`, [payload.sub]);
      }
    }

    setAuthCookie(res, mintJWT(payload));
    res.redirect('/?tab=collect');
  } catch (err) {
    console.error('OAuth callback error:', err.message);
    res.redirect('/?auth=error');
  }
}

function logoutHandler(req, res) {
  clearAuthCookie(res);
  res.json({ ok: true });
}

module.exports = { authMeHandler, googleStartHandler, googleCallbackHandler, logoutHandler };
