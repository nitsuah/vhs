// ── RANDOMIZER ────────────────────────────────────────────────────────────────
// Uniform pick over tapes with a non-empty title. rng() is injectable so the
// caller (or a test) controls the choice; excludeId identifies the previous pick,
// and every tape with that previous title is excluded to prevent repeat titles.
export function pickRandomTape(tapes, opts = {}) {
  const rng = opts.rng || Math.random;
  const list = Array.isArray(tapes) ? tapes : [];
  const previous = list.find(t => t && t.id === opts.excludeId);
  const previousTitle = typeof previous?.title === 'string' ? previous.title.trim() : null;
  const eligible = list.filter(t =>
    t && typeof t.title === 'string' && t.title.trim() !== ''
    && (previousTitle === null || t.title.trim() !== previousTitle));
  if (!eligible.length) return null;
  return eligible[Math.min(eligible.length - 1, Math.floor(rng() * eligible.length))];
}
