// ── UI: RANDOM TAPE ───────────────────────────────────────────────────────
// Pick a random titled tape from the whole collection and open its detail
// modal. The `r` shortcut calls this; header/drawer buttons are a later slice.
import { getInventory } from '../inventory.js';
import { pickRandomTape } from '../modules/randomizer.js';
import { toast } from '../utils.js';

// Remembered only for this page load (not persisted).
let lastRandomId = null;

export function randomTape() {
  const tapes = getInventory();
  // Avoid repeating the last title; if that leaves nothing (one title only), allow it.
  const tape = pickRandomTape(tapes, { excludeId: lastRandomId }) || pickRandomTape(tapes);
  if (!tape) { toast('No tapes to pick from.'); return null; }
  lastRandomId = tape.id;
  window.openDetail?.(tape.id);
  return tape;
}

document.addEventListener('keydown', e => {
  if (e.key !== 'r' || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (document.body.dataset.tab === 'capture') return;
  // Not while a modal is open: it would replace the tape being edited.
  if ([...document.querySelectorAll('.backdrop')].some(b => b.style.display === 'flex')) return;
  e.preventDefault();
  randomTape();
});
