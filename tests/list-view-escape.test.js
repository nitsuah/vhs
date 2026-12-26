'use strict';

const { describe, expect, it } = require('@jest/globals');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const modulesDir = path.join(__dirname, '..', 'public', 'js', 'modules');

// esc comes from the real render-helpers.js; list-view.js is loaded as-is with
// its ES import lines removed and its imported helpers stubbed in the sandbox.
const escLine = fs.readFileSync(path.join(modulesDir, 'render-helpers.js'), 'utf8')
  .replace(/\r\n/g, '\n')
  .match(/^export const esc = .*;$/m)[0]
  .replace(/^export\s+/, '');
const listViewSource = fs.readFileSync(path.join(modulesDir, 'list-view.js'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, '');

function loadRenderList(items) {
  const tbl = { innerHTML: '', querySelectorAll: () => [] };
  const sandbox = {
    console,
    document: { getElementById: id => (id === 'inv-tbl' ? tbl : null) },
    window: {},
    getFiltered: () => items,
    getSelectedId: () => null,
    getSelectedIds: () => new Set(),
    getInventory: () => items,
    getWallMode: () => 0,
    getIsReadOnly: () => false,
    getColFilters: () => ({}),
    _eggAttrs: () => '',
    statusLabel: s => s,
    attachTitleEggHover: () => {},
  };
  const code = `${escLine}\n${listViewSource}\n;({ renderList });`;
  const { renderList } = vm.runInNewContext(code, sandbox);
  renderList();
  return tbl.innerHTML;
}

describe('list view row template', () => {
  it('escapes record fields in table view rows', () => {
    const html = loadRenderList([{
      id: 'a"b<c>',
      title: 'Plain title',
      condition: 'worn"><b>x</b>',
      tags: [],
    }]);

    expect(html).toContain('data-id="a&quot;b&lt;c&gt;"');
    expect(html).toContain('class="cond-worn&quot;&gt;&lt;b&gt;x&lt;/b&gt;"');
    expect(html).not.toContain('<b>x</b>');
    expect(html).not.toContain('data-id="a"b');
  });

  it('falls back to the good condition class when none is set', () => {
    const html = loadRenderList([{ id: 'plain-id', title: 'Plain title', tags: [] }]);

    expect(html).toContain('data-id="plain-id"');
    expect(html).toContain('class="cond-good"');
  });
});
