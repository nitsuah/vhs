'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let pickRandomTape;
beforeAll(() => {
  const source = fs.readFileSync(path.join(__dirname, '../public/js/modules/randomizer.js'), 'utf8');
  expect(source).toMatch(/^export function pickRandomTape/m);
  const executable = source.replace(/^export function pickRandomTape/m, 'function pickRandomTape');
  const sandbox = { module: { exports: {} }, Math };
  vm.runInNewContext(`${executable}\nmodule.exports = { pickRandomTape };`, sandbox);
  ({ pickRandomTape } = sandbox.module.exports);
});

describe('pickRandomTape', () => {
  it('returns the only eligible tape when rng returns 0', () => {
    const result = pickRandomTape([{ id: 'a', title: 'Alien' }], { rng: () => 0 });
    expect(result).toEqual({ id: 'a', title: 'Alien' });
  });

  it('excludes the given excludeId and picks the next', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: 'Alien' }, { id: 'b', title: 'Jaws' }],
      { rng: () => 0, excludeId: 'a' }
    );
    expect(result).toEqual({ id: 'b', title: 'Jaws' });
  });

  it('excludes all tapes sharing the previous title, not only the previous id', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: 'Alien' }, { id: 'b', title: 'Alien' }, { id: 'c', title: 'Jaws' }],
      { rng: () => 0, excludeId: 'a' }
    );
    expect(result).toEqual({ id: 'c', title: 'Jaws' });
  });

  it('does not exclude titles when excludeId is not found', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: 'Alien' }, { id: 'b', title: 'Jaws' }],
      { rng: () => 0, excludeId: 'missing' }
    );
    expect(result).toEqual({ id: 'a', title: 'Alien' });
  });

  it('filters out tapes with whitespace-only titles', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: '   ' }, { id: 'b', title: 'Jaws' }],
      { rng: () => 0 }
    );
    expect(result).toEqual({ id: 'b', title: 'Jaws' });
  });

  it('returns null for empty array', () => {
    const result = pickRandomTape([], { rng: () => 0 });
    expect(result).toBeNull();
  });

  it('returns null when only tape is excluded', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: 'Alien' }],
      { rng: () => 0, excludeId: 'a' }
    );
    expect(result).toBeNull();
  });

  it('picks the last element when rng returns near 1', () => {
    const result = pickRandomTape(
      [{ id: 'a', title: 'Alien' }, { id: 'b', title: 'Jaws' }],
      { rng: () => 0.99 }
    );
    expect(result).toEqual({ id: 'b', title: 'Jaws' });
  });
});
