// ── UI MODULE ──────────────────────────────────────────────────────────────
// Entry point: each ui/*.js file wires up its own part of the page when it is
// first imported, so the order of the imports below is the wiring order.

// Shared modules first, so all of them are evaluated before any UI wiring runs.
import './inventory.js';
import './db.js';
import './utils.js';
import './review.js';
import './state.js';
import './camera.js';
import './ai.js';
import './modules/table-ux.js';
import './modules/inventory-state.js';
import './auth.js';

import { setActiveTab, updateTabBadge, openDrawer, closeDrawer } from './ui/nav.js';
import './ui/settings.js';
import './ui/health.js';
import './ui/detail.js';
import './ui/toolbar.js';
import './ui/import.js';
import './ui/export.js';
import './ui/logs.js';
import './ui/eggs.js';
import './ui/collection.js';
import './ui/random.js';

export { setActiveTab, updateTabBadge, openDrawer, closeDrawer };

// Expose for external callers
window.setActiveTab = setActiveTab;
window.updateTabBadge = updateTabBadge;
window.closeDrawer = closeDrawer;
