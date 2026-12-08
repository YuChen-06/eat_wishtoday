import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availabilityAt, type AvailabilityException, type OfferingSchedule } from '../../decision-engine/src/index.js';

type Row = Record<string, unknown>;
const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/stage03.json', import.meta.url), 'utf8')) as Record<string, Row[]>;
const previewFixture = JSON.parse(readFileSync(new URL('../../../fixtures/preview-catalog.json', import.meta.url), 'utf8')) as Record<string, Row[]>;
const preview = Object.fromEntries([...new Set([...Object.keys(fixture), ...Object.keys(previewFixture)])].map((key) => [key, [...(fixture[key] ?? []), ...(previewFixture[key] ?? [])]])) as Record<string, Row[]>;
const schedules = (offeringId: string): OfferingSchedule[] => fixture.offering_schedules
  .filter((row) => row.offering_id === offeringId)
  .map((row) => ({
    weekday: Number(row.weekday), startMinute: Number(row.start_minute), endMinute: Number(row.end_minute), overnight: Boolean(row.overnight),
    ...(row.effective_from ? { effectiveFrom: String(row.effective_from) } : {}),
    ...(row.effective_until ? { effectiveUntil: String(row.effective_until) } : {}),
  }));
const exceptions = (offeringId: string): AvailabilityException[] => fixture.availability_exceptions
  .filter((row) => row.offering_id === offeringId)
  .map((row) => ({ localDate: String(row.local_date), startMinute: Number(row.start_minute), endMinute: Number(row.end_minute), kind: row.kind as 'open' | 'closed' }));

describe('stage03 development fixture', () => {
  it('drives deterministic breakfast, lunch and weekly boundaries', () => {
    const breakfast = schedules('00000000-0000-4000-8000-000000000502');
    expect(availabilityAt(breakfast, [], 'Asia/Shanghai', '2026-10-10T23:30:00Z')).toBe('available');
    expect(availabilityAt(breakfast, [], 'Asia/Shanghai', '2026-10-11T01:00:00Z')).toBe('unavailable');

    const lunch = schedules('00000000-0000-4000-8000-000000000500');
    expect(availabilityAt(lunch, [], 'Asia/Shanghai', '2026-10-10T04:00:00Z')).toBe('unavailable');
    expect(availabilityAt(lunch, [], 'Asia/Shanghai', '2026-10-11T03:00:00Z')).toBe('available');
    expect(availabilityAt(lunch, [], 'Asia/Shanghai', '2026-10-11T06:00:00Z')).toBe('unavailable');
  });

  it('uses closed and open exceptions after recurring schedules', () => {
    const atMondayLunch = '2026-10-12T04:00:00Z';
    const closedId = '00000000-0000-4000-8000-000000000500';
    const openedId = '00000000-0000-4000-8000-000000000501';
    expect(availabilityAt(schedules(closedId), exceptions(closedId), 'Asia/Shanghai', atMondayLunch)).toBe('unavailable');
    expect(availabilityAt(schedules(openedId), exceptions(openedId), 'Asia/Shanghai', atMondayLunch)).toBe('available');
  });

  it('covers overnight and enabled boundaries with fixture facts', () => {
    const overnight = schedules('00000000-0000-4000-8000-000000000501');
    expect(availabilityAt(overnight, [], 'Asia/Shanghai', '2026-10-09T13:59:00Z')).toBe('unavailable');
    expect(availabilityAt(overnight, [], 'Asia/Shanghai', '2026-10-09T14:00:00Z')).toBe('available');
    expect(availabilityAt(overnight, [], 'Asia/Shanghai', '2026-10-09T17:59:00Z')).toBe('available');
    expect(availabilityAt(overnight, [], 'Asia/Shanghai', '2026-10-09T18:00:00Z')).toBe('unavailable');

    const disabled = fixture.offerings.find((row) => row.enabled === false)!;
    expect(availabilityAt(schedules(String(disabled.id)), exceptions(String(disabled.id)), 'Asia/Shanghai', '2026-10-11T04:00:00Z', false)).toBe('unavailable');
  });

  it('contains multiple locations, shared dishes and distinct current prices', () => {
    expect(new Set(fixture.campuses.map((row) => row.id)).size).toBeGreaterThan(1);
    expect(new Set(fixture.canteens.map((row) => row.id)).size).toBeGreaterThan(1);
    expect(new Set(fixture.floors.map((row) => row.id)).size).toBeGreaterThan(1);
    const shared = fixture.offerings.filter((row) => row.dish_id === '00000000-0000-4000-8000-000000000400');
    expect(new Set(shared.map((row) => row.stall_id)).size).toBe(2);
    expect(new Set(fixture.price_history.filter((row) => !row.valid_until).map((row) => row.amount)).size).toBeGreaterThan(1);
  });
});

describe('synthetic preview catalog', () => {
  it('has useful scale without changing the small integration fixture', () => {
    expect(fixture.offerings).toHaveLength(13);
    expect(preview.campuses.filter((row) => row.school_id === '00000000-0000-4000-8000-000000000001' && row.enabled !== false && !row.archived_at)).toHaveLength(3);
    expect(preview.canteens).toHaveLength(9);
    expect(preview.stalls).toHaveLength(41);
    expect(preview.dishes).toHaveLength(105);
    expect(preview.offerings).toHaveLength(149);
    const eveningIds = new Set(preview.offering_schedules.filter((row) => row.start_minute === 1020 && row.end_minute === 1380).map((row) => row.offering_id));
    expect(eveningIds.size).toBe(18);
    expect(previewFixture.ratings).toHaveLength(2);
    expect(previewFixture.meal_logs).toHaveLength(2);
    expect(previewFixture.meal_logs.some((row) => row.revision === 2 && (row.snapshot as Row).price === null)).toBe(true);
  });

  it('keeps catalog references school-bound and favorite references valid', () => {
    const schools = new Set(preview.schools.map((row) => row.id));
    const campuses = new Map(preview.campuses.map((row) => [row.id, row]));
    const canteens = new Map(preview.canteens.map((row) => [row.id, row]));
    const floors = new Map(preview.floors.map((row) => [row.id, row]));
    const stalls = new Map(preview.stalls.map((row) => [row.id, row]));
    const dishes = new Map(preview.dishes.map((row) => [row.id, row]));
    const offerings = new Map(preview.offerings.map((row) => [row.id, row]));
    for (const row of preview.campuses) expect(schools.has(row.school_id)).toBe(true);
    for (const row of preview.canteens) {
      expect(campuses.get(row.campus_id)?.school_id).toBe(row.school_id);
    }
    for (const row of preview.floors) expect(canteens.get(row.canteen_id)?.school_id).toBe(row.school_id);
    for (const row of preview.stalls) expect(floors.get(row.floor_id)?.school_id).toBe(row.school_id);
    for (const row of preview.offerings) {
      expect(dishes.get(row.dish_id)?.school_id).toBe(row.school_id);
      expect(stalls.get(row.stall_id)?.school_id).toBe(row.school_id);
    }
    for (const table of ['offering_schedules', 'availability_exceptions', 'price_history'] as const) {
      for (const row of preview[table]) expect(offerings.has(row.offering_id)).toBe(true);
    }
    const users = new Map(preview.users.map((row) => [row.id, row]));
    for (const favorite of preview.favorites) {
      expect(users.get(favorite.user_id)?.school_id).toBe(favorite.school_id);
      expect(offerings.get(favorite.offering_id)?.school_id).toBe(favorite.school_id);
    }
    for (const table of ['ratings', 'meal_logs'] as const) {
      for (const row of preview[table]) {
        expect(users.get(row.user_id)?.school_id).toBe(row.school_id);
        if (row.offering_id) expect(offerings.get(row.offering_id)?.school_id).toBe(row.school_id);
      }
    }
  });

  it('uses valid price intervals and covers schedule and dated override cases', () => {
    const prices = new Map<string, Row[]>();
    for (const row of preview.price_history) prices.set(String(row.offering_id), [...(prices.get(String(row.offering_id)) ?? []), row]);
    for (const entries of prices.values()) {
      const intervals = entries.sort((a, b) => Date.parse(String(a.valid_from)) - Date.parse(String(b.valid_from)));
      for (let index = 0; index < intervals.length; index++) {
        const current = intervals[index];
        const end = current.valid_until ? Date.parse(String(current.valid_until)) : Number.POSITIVE_INFINITY;
        expect(Date.parse(String(current.valid_from))).toBeLessThan(end);
        if (index > 0) expect(Date.parse(String(intervals[index - 1].valid_until))).toBeLessThanOrEqual(Date.parse(String(current.valid_from)));
      }
    }
    for (const row of preview.offering_schedules) {
      expect(Number(row.weekday)).toBeGreaterThanOrEqual(0);
      expect(Number(row.weekday)).toBeLessThanOrEqual(6);
      expect(Number(row.start_minute)).toBeGreaterThanOrEqual(0);
      expect(Number(row.end_minute)).toBeLessThanOrEqual(1440);
      if (row.overnight) expect(Number(row.end_minute)).toBeLessThanOrEqual(Number(row.start_minute));
      else expect(Number(row.start_minute)).toBeLessThan(Number(row.end_minute));
    }
    const schedulePeriods = new Set(preview.offering_schedules.map((row) => `${row.start_minute}-${row.end_minute}`));
    for (const period of ['390-570', '630-840', '990-1230', '450-1260']) expect(schedulePeriods.has(period)).toBe(true);
    expect(preview.availability_exceptions.map((row) => row.kind)).toEqual(expect.arrayContaining(['open', 'closed']));

    const breakfastId = '00000000-0000-4000-8000-000000000560';
    const lunchId = '00000000-0000-4000-8000-000000000561';
    expect(availabilityAt(schedulesFrom(preview, breakfastId), [], 'Asia/Shanghai', '2026-10-09T22:45:00Z')).toBe('unavailable');
    expect(availabilityAt(schedulesFrom(preview, breakfastId), exceptionsFrom(preview, breakfastId), 'Asia/Shanghai', '2026-10-09T22:45:00Z')).toBe('available');
    expect(availabilityAt(schedulesFrom(preview, lunchId), exceptionsFrom(preview, lunchId), 'Asia/Shanghai', '2026-10-12T04:00:00Z')).toBe('unavailable');
    expect(preview.offerings.some((row) => row.enabled === false)).toBe(true);
    expect(preview.offerings.some((row) => Boolean(row.archived_at))).toBe(true);
  });
});

function schedulesFrom(source: Record<string, Row[]>, offeringId: string): OfferingSchedule[] {
  return source.offering_schedules.filter((row) => row.offering_id === offeringId).map((row) => ({
    weekday: Number(row.weekday), startMinute: Number(row.start_minute), endMinute: Number(row.end_minute), overnight: Boolean(row.overnight),
  }));
}

function exceptionsFrom(source: Record<string, Row[]>, offeringId: string): AvailabilityException[] {
  return source.availability_exceptions.filter((row) => row.offering_id === offeringId).map((row) => ({
    localDate: String(row.local_date), startMinute: Number(row.start_minute), endMinute: Number(row.end_minute), kind: row.kind as 'open' | 'closed',
  }));
}
