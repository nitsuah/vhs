'use strict';
// Characterization tests for the public/js/ui.js split (Refs #279). The values
// in fixtures/ui-split-expected.json were recorded from the unsplit ui.js.
// Serve public/ on :8082 first (node tests/journeys/serve.js 8082).
// To re-record: RECORD_UI=1 npx playwright test tests_playwright/ui-split-characterization.spec.js --workers=1
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { makeTape, THUMB } = require('./helpers');

const FIXTURE = path.join(__dirname, 'fixtures', 'ui-split-expected.json');
const RECORD = Boolean(process.env.RECORD_UI);
const expected = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) : {};

function check(key, actual) {
  if (RECORD) {
    const all = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) : {};
    all[key] = actual;
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(all, null, 1) + '\n');
    return;
  }
  expect(actual, key).toEqual(expected[key]);
}

const SCANNED = '2026-01-02T03:04:05.000Z';
const tapes = [
  makeTape({ id: 'VHS-0001', title: 'Jaws', status: 'for_sale', condition: 'great', value_low: '5', value_high: '12', tags: ['horror', 'classic'], condition_notes: 'sleeve "worn"', scanned_at: SCANNED }),
  makeTape({ id: 'VHS-0002', title: '=Alien <b>', year: '1979', label: 'Fox, Inc', format: 'Betamax', status: 'for_sale', condition: 'poor', value_high: '30', scanned_at: SCANNED }),
  makeTape({ id: 'VHS-0003', title: 'Tron', year: '', label: '', status: 'in_collection', condition: 'fair', scanned_at: SCANNED }),
];

async function open(page, { health, items = tapes, query = '' } = {}) {
  const writes = [];
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-03-04T05:06:07Z'));
  await page.addInitScript(() => {
    Math.random = () => 0.5;
    // Record every listener registration so load order is pinned.
    window.__listeners = [];
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, ...rest) {
      const target = this || window;
      const who = target === window ? 'window' : target === document ? 'document' : target.id ? `#${target.id}` : null;
      if (who) window.__listeners.push(`${who} ${type}`);
      return add.call(target, type, ...rest);
    };
    window.__written = [];
    window.__alerts = [];
    window.alert = m => window.__alerts.push(m);
    window.open = () => ({ document: { write: h => window.__written.push(h), close() {} } });
  });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(/\/(api|auth)\//, route => {
    const req = route.request();
    const { pathname, search } = new URL(req.url());
    if (req.method() !== 'GET') writes.push({ method: req.method(), path: pathname, body: req.postDataJSON() });
    if (pathname === '/auth/me') return json(route, { enabled: false, user: null });
    if (pathname === '/api/tapes' && req.method() === 'GET') return json(route, items);
    if (pathname === '/api/review/pending' || pathname === '/api/jobs/inflight') return json(route, []);
    if (pathname === '/api/jobs/status') return json(route, { pending: 0, processing: 0, done: 0, failed: 0, review_pending: 0 });
    if (pathname === '/api/health') return json(route, health || { db: 'ok', ollama: 'ok', ollamaModels: ['llava:7b'], ts: '2026-03-04T05:06:07Z' });
    if (pathname === '/api/lookup') return json(route, { year: '1999', label: 'Warner', imdb_id: 'tt0133093' });
    if (pathname === '/api/valuate') return json(route, { low: 4, high: 9, average: 6, sample_size: 3, query: search });
    if (pathname === '/api/logs') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"ts":"2026-03-04T05:06:07Z","level":"warn","msg":"<hello>"}\n\n' });
    return json(route, {}, req.method() === 'POST' ? 201 : 200);
  });
  await page.goto('/' + query);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main [data-id]').first()).toBeAttached();
  return { writes, errors };
}

const click = (page, id) => page.evaluate(i => document.getElementById(i).click(), id);
const text = (page, id) => page.evaluate(i => document.getElementById(i).textContent, id);
const shown = (page, id) => page.evaluate(i => document.getElementById(i).style.display, id);

async function download(page, id) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, id)]);
  return { name: file.suggestedFilename(), content: fs.readFileSync(await file.path(), 'utf8') };
}

test('load order, globals, exports and initial state', async ({ page }) => {
  const { errors } = await open(page);
  check('listeners', await page.evaluate(() => window.__listeners));
  check('globals', await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const clean = new Set(Object.getOwnPropertyNames(frame.contentWindow));
    frame.remove();
    return Object.getOwnPropertyNames(window).filter(k => !clean.has(k) && !k.startsWith('__'))
      .map(k => `${k}:${typeof window[k]}`).sort();
  }));
  check('uiExports', await page.evaluate(async () => Object.entries(await import('/js/ui.js')).map(([k, v]) => `${k}:${typeof v}`).sort()));
  check('initial', await page.evaluate(() => ({
    tab: document.body.dataset.tab,
    sound: document.getElementById('btn-sound').textContent,
    wall: [document.getElementById('btn-wall').textContent, document.getElementById('btn-wall').title],
    zoom: document.documentElement.style.getPropertyValue('--inv-zoom'),
    sort: document.getElementById('sort-sel').value,
    accept: document.getElementById('import-input').getAttribute('accept'),
    captureDisabled: document.getElementById('btn-cap').disabled,
  })));
  expect(errors).toEqual([]);
});

test('exports and printouts produce the same documents', async ({ page }) => {
  const { errors } = await open(page);
  check('expJson', await download(page, 'exp-json'));
  check('expCsv', await download(page, 'exp-csv'));
  check('expSell', await download(page, 'exp-sell'));
  for (const id of ['exp-drafts', 'exp-tags', 'exp-print']) {
    if (await page.evaluate(i => Boolean(document.getElementById(i)), id)) await click(page, id);
  }
  check('written', await page.evaluate(() => window.__written));
  await click(page, 'exp-csv-mob');
  expect(errors).toEqual([]);
});

test('export with nothing for sale warns instead', async ({ page }) => {
  await open(page, { items: [tapes[2]] });
  await click(page, 'exp-sell');
  await click(page, 'exp-drafts');
  check('nothingForSale', await page.evaluate(() => ({ alerts: window.__alerts, written: window.__written.length, toasts: document.body.innerText.includes('No tapes marked For Sale') })));
});

test('CSV and JSON import parse the same records', async ({ page }) => {
  const { writes, errors } = await open(page);
  const csv = 'ID,Title,Year,Status,Notes,Est. Low ($)\n"VHS-0100","Heat, the ""cut""",1995,For Sale,ok,3\n"VHS-0001",Duplicate,,,,\n,,,,,';
  await page.setInputFiles('#import-input', { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect.poll(() => writes.length).toBe(1);
  await page.setInputFiles('#import-input', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([{ title: 'Clue', scanned_at: SCANNED }, { id: 'x' }])) });
  await expect.poll(() => writes.length).toBe(2);
  await page.setInputFiles('#import-input', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByText('Import failed: Expected a JSON array')).toBeAttached();
  check('imported', writes.map(w => ({ ...w, body: { ...w.body, scanned_at: typeof w.body.scanned_at } })));
  expect(errors).toEqual([]);
});

test('settings, test lookup and local AI search', async ({ page }) => {
  const { errors } = await open(page);
  await page.route(/(localhost|127\.0\.0\.1):(?!8082)\d+/, route => route.abort());
  await click(page, 'btn-settings');
  expect(await shown(page, 'm-settings')).toBe('flex');
  await click(page, 's-test-lookup');
  const noKey = await text(page, 's-test-result');
  await page.evaluate(() => { document.getElementById('s-omdb-key').value = ' k '; document.getElementById('s-fast-mode').checked = true; });
  await click(page, 's-test-lookup');
  await expect(page.locator('#s-test-result')).toContainText('OK:');
  const ok = await text(page, 's-test-result');
  await click(page, 'btn-find-local-ai');
  await expect(page.locator('#local-ai-results')).toContainText('No local AI responded');
  const localAi = await text(page, 'local-ai-results');
  await click(page, 's-save');
  expect(await shown(page, 'm-settings')).toBe('none');
  check('settings', { noKey, ok, localAi, storage: await page.evaluate(() => Object.entries({ ...localStorage }).filter(([k]) => k.startsWith('vhs-')).sort()) });
  expect(errors).toEqual([]);
});

for (const [name, health] of [
  ['healthOk', { db: 'ok', ollama: 'ok', ollamaModels: ['a', 'b'], vision: { workersAi: 'ok', scansToday: 3, scanCap: 10 } }],
  ['healthBad', { db: 'error', dbError: 'down', ollama: 'error', ollamaError: 'refused' }],
  ['healthCapped', { db: 'ok', ollama: 'error', vision: { workersAi: 'capped', scanCap: 10 } }],
]) {
  test(`system health panel: ${name}`, async ({ page }) => {
    const { errors } = await open(page, { health });
    await click(page, 'btn-health');
    await expect(page.locator('#health-db-msg')).not.toHaveText('Checking…');
    const result = {};
    for (const id of ['health-db-msg', 'health-ollama-msg', 'health-vision-msg', 'health-remediation']) result[id] = await text(page, id);
    check(name, result);
    await click(page, 'health-close');
    expect(await shown(page, 'm-health')).toBe('none');
    expect(errors).toEqual([]);
  });
}

test('add, price, save, add photo and delete a tape', async ({ page }) => {
  const { writes, errors } = await open(page);
  await page.keyboard.press('n');
  await expect(page.locator('#m-detail')).toBeVisible();
  const newId = await page.locator('#d-id').inputValue();
  await click(page, 'd-ebay');
  await expect(page.getByText('Enter a title first')).toBeAttached();
  await page.locator('#d-title').fill('Dune');
  await click(page, 'd-ebay');
  await expect(page.locator('#d-value-high')).toHaveValue('9');
  await click(page, 'd-save');
  await expect(page.locator('#m-detail')).toBeHidden();
  await page.evaluate(id => window.openDetail(id), newId);
  await page.setInputFiles('#d-photo-input', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(THUMB.split(',')[1], 'base64') });
  await expect.poll(() => writes.filter(w => w.method === 'PUT').length).toBe(1);
  await click(page, 'd-delete');
  const confirm = await text(page, 'del-text');
  await click(page, 'del-ok');
  await expect(page.locator('#m-detail')).toBeHidden();
  check('tapeLifecycle', {
    newId, confirm,
    writes: writes.map(w => `${w.method} ${w.path}`),
    saved: { ...writes[0].body, scanned_at: typeof writes[0].body.scanned_at },
  });
  expect(errors).toEqual([]);
});

test('metadata lookup from the detail modal adds a review card', async ({ page }) => {
  const { errors } = await open(page);
  await page.keyboard.press('n');
  await page.locator('#d-title').fill('The Matrix');
  await click(page, 'd-lookup');
  await expect(page.getByText('Metadata found — added to review queue')).toBeAttached();
  expect(errors).toEqual([]);
});

test('tabs, drawer, keyboard, toggles, wall mode, zoom, sort and logs', async ({ page }) => {
  const { errors } = await open(page);
  const seen = [];
  const snap = async label => seen.push([label, await page.evaluate(() => ({
    tab: document.body.dataset.tab,
    body: [...document.body.classList].sort().join(' '),
    drawer: document.getElementById('hbr-drawer').className,
    help: document.getElementById('m-help').style.display,
    eggs: document.getElementById('m-eggs').style.display,
    wall: document.getElementById('btn-wall').textContent,
    sound: document.getElementById('btn-sound').textContent,
    detail: [...document.querySelectorAll('#m-detail .modal-tab.active')].map(b => b.dataset.tab),
    zoom: document.documentElement.style.getPropertyValue('--tbl-zoom'),
    storage: Object.entries({ ...localStorage }).filter(([k]) => /vhs-(crt|collection-zoom|sort|sound|wall)/.test(k)).sort(),
  }))]);
  await click(page, 'tab-capture'); await snap('capture tab');
  await click(page, 'tab-collect'); await snap('collect tab');
  await click(page, 'btn-menu'); await snap('drawer open');
  await page.keyboard.press('Escape'); await snap('escape');
  await page.keyboard.press('?'); await snap('help');
  await click(page, 'help-close');
  await click(page, 'btn-eggs'); await snap('eggs');
  await click(page, 'eggs-close');
  await click(page, 'btn-sound'); await snap('sound off');
  await click(page, 'btn-crt'); await snap('crt');
  for (let i = 0; i < 4; i++) { await click(page, 'btn-wall'); await snap(`wall ${i}`); }
  await page.evaluate(() => {
    const z = document.getElementById('zoom-slider'); z.value = z.max; z.dispatchEvent(new Event('input'));
    const s = document.getElementById('sort-sel'); s.value = s.options[1].value; s.dispatchEvent(new Event('change'));
  });
  await snap('zoom and sort');
  await page.evaluate(() => document.querySelectorAll('#m-detail .modal-tab')[1].click());
  await snap('detail tab');
  await click(page, 'btn-logs');
  await expect(page.locator('#log-output')).toContainText('<hello>');
  check('logRow', await page.evaluate(() => document.querySelector('#log-output div').innerHTML));
  await click(page, 'log-close');
  check('interactions', seen);
  expect(errors).toEqual([]);
});
