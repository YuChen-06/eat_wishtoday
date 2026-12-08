import { describe, expect, it } from 'vitest';
import { importableLocalMeals } from './import-selection';
import type { LocalMeal } from './storage';

const manual = (patch: Partial<LocalMeal>): LocalMeal => ({
  id: 'm1', schoolId: 's1', occurredAt: '2026-10-28T00:00:00.000Z', recordedAt: '2026-10-28T00:00:00.000Z',
  provenance: 'anonymous-local', source: 'manual', syncStatus: 'pending',
  snapshot: { schoolId: 's1', offering: null, label: '一餐', price: null, currency: 'CNY' }, ...patch,
});
const accepted = (patch: Partial<LocalMeal>): LocalMeal => ({
  id: 'a1', schoolId: 's1', acceptanceId: 'acc-1', occurredAt: '2026-10-28T00:00:00.000Z', recordedAt: '2026-10-28T00:00:00.000Z',
  provenance: 'anonymous-local',
  snapshot: { id: 'o1', schoolId: 's1', dishId: 'd1', dishName: '面', stallId: 'st1', stallName: '窗口', campusId: 'c1', campusName: '校区', canteenId: 'cn1', canteenName: '食堂', floorId: 'f1', floorLabel: '一层', price: '12.00', currency: 'CNY', availability: 'available' },
  ...patch,
});

describe('local import selection', () => {
  it('imports current-account and guest acceptance records only', () => {
    const selected = importableLocalMeals([
      accepted({ id: 'mine', ownerUserId: 'user-a' }),
      accepted({ id: 'guest' }),
      accepted({ id: 'other', ownerUserId: 'user-b' }),
    ], 'user-a');
    expect(selected.accepted.map(item => item.id)).toEqual(['mine', 'guest']);
  });

  it('imports current-account pending and unowned local manual records, never another account or synced ones', () => {
    const selected = importableLocalMeals([
      manual({ id: 'mine', ownerUserId: 'user-a' }),
      manual({ id: 'guest', syncStatus: 'local' }),
      manual({ id: 'other', ownerUserId: 'user-b' }),
      manual({ id: 'synced', ownerUserId: 'user-a', syncStatus: 'synced' }),
      manual({ id: 'legacy-pending' }),
    ], 'user-a');
    expect(selected.manual.map(item => item.id)).toEqual(['mine', 'guest']);
  });

  it('imports nothing for a guest', () => {
    const selected = importableLocalMeals([accepted({ ownerUserId: 'user-a' }), manual({ ownerUserId: 'user-a' })], null);
    expect(selected).toEqual({ accepted: [], manual: [] });
  });
});
