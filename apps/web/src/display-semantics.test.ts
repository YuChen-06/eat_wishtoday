import { describe, expect, it } from 'vitest';
import { pendingLocalMeals, visibleLocalMeals } from './display-semantics';
import type { LocalMeal } from './offline/storage';

const meal = (patch: Partial<LocalMeal>): LocalMeal => ({
  id: 'm1', schoolId: 's1', occurredAt: '2026-10-28T00:00:00.000Z', recordedAt: '2026-10-28T00:00:00.000Z',
  provenance: 'anonymous-local', snapshot: { schoolId: 's1', offering: null, label: '一餐', price: null, currency: 'CNY' },
  ...patch,
});

describe('visible local meals', () => {
  it('shows guest records to signed-in and anonymous users', () => {
    expect(visibleLocalMeals([meal({})], 'user-a')).toHaveLength(1);
    expect(visibleLocalMeals([meal({})], null)).toHaveLength(1);
  });

  it('never shows another account local records', () => {
    expect(visibleLocalMeals([meal({ ownerUserId: 'user-a' })], 'user-b')).toEqual([]);
    expect(visibleLocalMeals([meal({ ownerUserId: 'user-a' })], null)).toEqual([]);
    expect(visibleLocalMeals([meal({ ownerUserId: 'user-a' })], 'user-a')).toHaveLength(1);
  });

  it('hides legacy unowned pending manual meals and keeps legacy unowned local meals', () => {
    expect(visibleLocalMeals([meal({ source: 'manual', syncStatus: 'pending' })], 'user-a')).toEqual([]);
    expect(visibleLocalMeals([meal({ source: 'manual', syncStatus: 'local' })], null)).toHaveLength(1);
  });
});

describe('pending local meals', () => {
  it('keeps unsynced records owned by the current account, including acceptance records', () => {
    expect(pendingLocalMeals([
      meal({ id: 'pending-manual', ownerUserId: 'user-a', source: 'manual', syncStatus: 'pending' }),
      meal({ id: 'accepted', ownerUserId: 'user-a' }),
      meal({ id: 'synced', ownerUserId: 'user-a', source: 'manual', syncStatus: 'synced' }),
      meal({ id: 'other', ownerUserId: 'user-b', source: 'manual', syncStatus: 'pending' }),
    ], 'user-a').map(item => item.id)).toEqual(['pending-manual', 'accepted']);
  });

  it('keeps nothing for a guest', () => {
    expect(pendingLocalMeals([meal({ ownerUserId: 'user-a' })], null)).toEqual([]);
  });
});
