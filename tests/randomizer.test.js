'use strict';

const { pickRandomTape } = require('../public/js/modules/randomizer.js');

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
