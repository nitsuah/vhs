// ── RANDOMIZER ────────────────────────────────────────────────────────────────
// Uniform pick over tapes with a non-empty title. rng() is injectable so the
// caller (or a test) controls the choice; excludeId is the previous pick so
// repeat presses never land on the same title.
function pickRandomTape(tapes, opts = {}) {
  const rng = opts.rng || Math.random;
  const eligible = (tapes || []).filter(t =>
    t && typeof t.title === 'string' && t.title.trim() !== '' && t.id !== opts.excludeId);
  if (!eligible.length) return null;
  return eligible[Math.floor(rng() * eligible.length)];
}

module.exports = { pickRandomTape };
