'use strict';

const { ENABLED: AUTH_ENABLED } = require('./auth');

// When sign-in is enabled the scan queue (upload_jobs, review_items, scan_analytics)
// is scoped to the signed-in user. When disabled, nothing is filtered.
function queueOwnerId(req) {
  return AUTH_ENABLED && req.user ? req.user.sub : null;
}
// Returns { sql, params } to append to a WHERE clause; the placeholder is $n.
function ownerFilter(req, n) {
  const owner = queueOwnerId(req);
  return owner ? { sql: ` AND owner_id = $${n}`, params: [owner] } : { sql: '', params: [] };
}

module.exports = { queueOwnerId, ownerFilter };
