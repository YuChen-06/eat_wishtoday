import { describe, expect, it } from 'vitest';
import type { Offering } from '@eat/contracts';
import { decisionScopeForRoute, exploreDecisionCandidates, exploreDecisionPath, parseExploreDecisionScope } from './decision-scope';

const campus = '11111111-1111-4111-8111-111111111111';
const canteenA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const canteenB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const offering = (id: string, canteenId: string) => ({ id, canteenId } as Offering);

describe('Explore to Decide scope', () => {
  it('encodes only typed canteen and favorite scope, and rejects search or arbitrary query state', () => {
    const path = exploreDecisionPath({ canteenId: canteenA, favoritesOnly: true });
    expect(parseExploreDecisionScope(path.slice(1))).toEqual({ canteenId: canteenA, favoritesOnly: true });
    expect(parseExploreDecisionScope('?from=explore&q=noodles')).toBeNull();
    const unsupportedCanteen = decisionScopeForRoute('/', `?from=explore&canteenId=${campus}`);
    expect(exploreDecisionCandidates([offering('a', canteenA)], unsupportedCanteen, new Set(), new Set())).toEqual([]);
    expect(parseExploreDecisionScope(`?from=explore&canteenId=${canteenA}&canteenId=${canteenB}`)).toBeNull();
  });

  it('intersects canteen and active favorites while ordinary routes restore default scope', () => {
    const items = [offering('a-favorite', canteenA), offering('a-inactive', canteenA), offering('b-favorite', canteenB)];
    expect(exploreDecisionCandidates(items, { canteenId: canteenA, favoritesOnly: true }, new Set(['a-favorite', 'a-inactive', 'b-favorite']), new Set(['a-inactive']))).toEqual([items[0]]);
    expect(exploreDecisionCandidates(items, decisionScopeForRoute('/', ''), new Set(), new Set())).toEqual(items);
    expect(decisionScopeForRoute('/explore', `?from=explore&canteenId=${canteenA}`)).toEqual({ canteenId: '', favoritesOnly: false });
  });
});
