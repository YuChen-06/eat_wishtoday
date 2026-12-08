import { describe, expect, it } from 'vitest';
import type { Offering } from '@eat/contracts';
import { favoriteScope } from './favorite-scope';

const offering = (id: string) => ({ id } as Offering);

describe('favorite decision scope', () => {
  it('keeps only active favorites when enabled', () => {
    const offerings = [offering('favorite'), offering('inactive'), offering('other')];
    expect(favoriteScope(offerings, true, new Set(['favorite', 'inactive']), new Set(['inactive']))).toEqual([offerings[0]]);
  });

  it('leaves the normal decision pool unchanged', () => {
    const offerings = [offering('one'), offering('two')];
    expect(favoriteScope(offerings, false, new Set(), new Set())).toBe(offerings);
  });
});
