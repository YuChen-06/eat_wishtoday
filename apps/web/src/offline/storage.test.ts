import { describe, expect, it, vi } from 'vitest';
import {
  ACCEPTANCE_RETENTION_MS,
  StorageUnavailableError,
  isPrunableAcceptance,
  isQuotaExceededError,
  pruneAcceptanceRows,
  requestPersistentStorage,
  storageFailureMessage,
  upgradeStorage,
  type LocalAcceptance,
} from './storage';

const now = Date.parse('2026-10-12T04:00:00.000Z');
const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
const acceptance = (id: string, status: LocalAcceptance['status'], acceptedAt: string): LocalAcceptance => ({
  id, schoolId: 'school-a', sessionId: 'session-a', status, acceptedAt,
  offering: { id: `offering-${id}`, schoolId: 'school-a', dishName: '米饭' } as LocalAcceptance['offering'],
});

type Cursor = { value: LocalAcceptance; delete(): Promise<void>; continue(): Promise<Cursor | null> };
function cursorStore(rows: Map<string, LocalAcceptance>) {
  const entries = [...rows.entries()];
  let index = 0;
  const store: { openCursor(): Promise<Cursor | null> } = {
    async openCursor(): Promise<Cursor | null> {
      if (index >= entries.length) return null;
      const [key, value] = entries[index]!;
      return {
        value,
        async delete() { rows.delete(key); },
        async continue() { index += 1; return store.openCursor(); },
      };
    },
  };
  return store;
}

function fakeDatabase(rows: Map<string, LocalAcceptance>) {
  const stores = new Map<string, Map<string, unknown>>([
    ['meals', new Map([['meal-1', { id: 'meal-1' }]])],
    ['preferences', new Map([['anonymous:school-a', { campusId: 'campus-a' }]])],
    ['acceptances', rows as Map<string, unknown>],
  ]);
  return {
    stores,
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore(name: string) { stores.set(name, new Map()); return {}; },
    deleteObjectStore(name: string) { stores.delete(name); },
    objectStore(name: string) { return cursorStore(stores.get(name) as Map<string, LocalAcceptance>); },
  };
}

describe('acceptance retention', () => {
  it('prunes only superseded or cancelled rows older than the retention window', () => {
    expect(isPrunableAcceptance(acceptance('old-superseded', 'superseded', daysAgo(31)), now)).toBe(true);
    expect(isPrunableAcceptance(acceptance('old-cancelled', 'cancelled', daysAgo(31)), now)).toBe(true);
    expect(isPrunableAcceptance(acceptance('recent-superseded', 'superseded', daysAgo(29)), now)).toBe(false);
    expect(isPrunableAcceptance(acceptance('old-active', 'active', daysAgo(90)), now)).toBe(false);
    expect(isPrunableAcceptance(acceptance('old-fulfilled', 'fulfilled', daysAgo(90)), now)).toBe(false);
    expect(isPrunableAcceptance(acceptance('unparsable', 'superseded', 'not-a-date'), now)).toBe(false);
    expect(isPrunableAcceptance(acceptance('edge', 'superseded', new Date(now - ACCEPTANCE_RETENTION_MS).toISOString()), now)).toBe(false);
  });

  it('deletes only prunable rows while keeping meals and preferences', async () => {
    const rows = new Map<string, LocalAcceptance>([
      ['old-superseded', acceptance('old-superseded', 'superseded', daysAgo(31))],
      ['old-cancelled', acceptance('old-cancelled', 'cancelled', daysAgo(31))],
      ['recent-superseded', acceptance('recent-superseded', 'superseded', daysAgo(10))],
      ['old-active', acceptance('old-active', 'active', daysAgo(90))],
      ['old-fulfilled', acceptance('old-fulfilled', 'fulfilled', daysAgo(90))],
    ]);
    const db = fakeDatabase(rows);
    const mealsBefore = new Map(db.stores.get('meals'));
    const preferencesBefore = new Map(db.stores.get('preferences'));

    await upgradeStorage(db, 3, () => pruneAcceptanceRows(db.objectStore('acceptances'), now));

    expect(db.objectStoreNames.contains('favorites')).toBe(false);
    expect([...rows.keys()].sort()).toEqual(['old-active', 'old-fulfilled', 'recent-superseded']);
    expect(db.stores.get('meals')).toEqual(mealsBefore);
    expect(db.stores.get('preferences')).toEqual(preferencesBefore);
  });

  it('creates the v4 stores without favorites on a fresh database', async () => {
    const db = fakeDatabase(new Map());
    await upgradeStorage(db, 0, async () => {});
    expect([...db.stores.keys()].sort()).toEqual(['acceptances', 'bootstrap', 'catalog', 'meals', 'preferences']);
  });
});

describe('storage failure messages', () => {
  it('recognizes quota errors so callers can offer a cleanup action', () => {
    expect(isQuotaExceededError(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError(new Error('nope'))).toBe(false);
    expect(storageFailureMessage(new DOMException('full', 'QuotaExceededError'), 'fallback')).toContain('存储空间不足');
    expect(storageFailureMessage(new StorageUnavailableError(), 'fallback')).toContain('关闭其他页面');
    expect(storageFailureMessage(new Error('nope'), 'fallback')).toBe('fallback');
  });
});

describe('persistence requests', () => {
  it('shares one in-flight request and never blocks the write', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { persist } } });
    try {
      const first = requestPersistentStorage();
      const second = requestPersistentStorage();
      expect(second).toBe(first);
      await expect(first).resolves.toBe(true);
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('reports unsupported storage without throwing', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    try {
      await expect(requestPersistentStorage()).resolves.toBeNull();
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });
});
