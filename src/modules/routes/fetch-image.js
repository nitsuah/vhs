// ── SSRF-GUARDED REMOTE IMAGE FETCH ───────────────────────────────────────────
'use strict';

const { isPrivateAddress } = require('../ip-guard');
const { serverError } = require('../http-errors');

async function fetchImageHandler(req, res) {
  const rawUrl = req.query.url;
  if (!rawUrl) return res.status(400).json({ error: 'url required' });
  // Coerce to string to prevent type confusion
  const raw = String(rawUrl);

  // ── SSRF protection
  // Parse once, then check and fetch that same parsed URL. Picking the host out
  // of the raw string disagrees with fetch() on input containing \, ? or #.
  const refuse = () => res.status(403).json({ error: 'url not allowed' });
  // 1. Protocol
  if (!/^https?:\/\//i.test(raw)) return refuse();
  // 2. Parse
  let target;
  try { target = new URL(raw); } catch { return refuse(); }
  // 3. Reject credentials (user@host)
  if (target.username || target.password) return refuse();
  // 4. Reject IPv6 literals — all IPv6 addresses are private or non-public
  const host = target.hostname;
  if (host.startsWith('[')) return refuse();
  // 5. Validate hostname (URL has already normalised numeric IPv4 forms)
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return refuse();
  if (/^[0-9.]+$/.test(host) && isPrivateAddress(host)) return refuse();
  // 5b. Explicit IPv6 private/reserved addresses (URL.hostname returns unbracketed form)
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc00:') || host.startsWith('fd00:')) return refuse();
  // 6. Validate port ('' is the scheme default)
  if (target.port && target.port !== '80' && target.port !== '443') return refuse();
  // 7. Host allowlist
  const allowlist = (process.env.FETCH_IMAGE_HOST_ALLOWLIST || '')
    .split(',')
    .map(h => h.trim().toLowerCase())
    .filter(Boolean);
  if (!allowlist.length) return res.status(403).json({ error: 'url not allowed' });
  const isAllowedHost = allowlist.some(h => host === h || host.endsWith(`.${h}`));
  if (!isAllowedHost) return res.status(403).json({ error: 'url not allowed' });
  // 8. DNS resolution check (catches allowlisted names aliased to private IPs)
  const dns = require('dns').promises;
  let resolved;
  try { resolved = await dns.lookup(host, { all: true }); } catch { return refuse(); }
  if (resolved.some(rec => isPrivateAddress(rec.address))) return refuse();
  // 9. All checks passed
  // redirect:'error' is required: without it a redirect to a private IP bypasses all checks above
  try {
    const r = await fetch(target.href, { signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!r.ok) return res.status(404).json({ error: 'image not found' });
    const buf = await r.arrayBuffer();
    const b64 = Buffer.from(buf).toString('base64');
    const ct = r.headers.get('content-type') || 'image/jpeg';
    res.json({ dataUrl: `data:${ct};base64,${b64}` });
  } catch (e) {
    serverError(res, e);
  }
}

module.exports = { fetchImageHandler };
