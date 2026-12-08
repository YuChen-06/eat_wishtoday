import { describe, expect, it } from 'vitest';
import type { Offering } from '@eat/contracts';
import type { Preferences } from './storage';
import { addDailyExclusion, clearDailyExclusions, currentExclusions, removeDailyExclusion } from './personal-exclusions';

const timezone = 'Asia/Shanghai';
const beforeMidnight = new Date('2026-10-09T15:59:59Z');
const afterMidnight = new Date('2026-10-09T16:00:00Z');
const preferences: Preferences = { campusId: 'campus-a', exclusionLocalDate: '2026-10-09', excludedDishIds: ['dish-a'], excludedStallIds: ['stall-a'] };
const offering = { schoolId: 'school-a', dishId: 'dish-b', stallId: 'stall-b' } as Offering;

describe('device-local daily exclusions', () => {
  it('expires at school-local midnight without changing campus preference', () => {
    expect(currentExclusions(preferences, timezone, beforeMidnight)).toEqual(preferences);
    expect(currentExclusions(preferences, timezone, afterMidnight)).toEqual({ campusId: 'campus-a', exclusionLocalDate: '2026-10-10', excludedDishIds: [], excludedStallIds: [] });
  });
  it('does not resurrect yesterday when another preference is saved', () => {
    expect(currentExclusions({ ...preferences, campusId: 'campus-b' }, timezone, afterMidnight).excludedDishIds).toEqual([]);
    expect(currentExclusions({ ...preferences, exclusionLocalDate: undefined }, timezone, beforeMidnight).excludedStallIds).toEqual([]);
  });
  it('keeps Dish and Stall independently typed and duplicate-safe', () => {
    const dish = addDailyExclusion(preferences, timezone, 'school-a', offering, 'dish', beforeMidnight);
    expect(addDailyExclusion(dish, timezone, 'school-a', offering, 'dish', beforeMidnight)).toEqual(dish);
    expect(dish.excludedDishIds).toEqual(['dish-a', 'dish-b']);
    expect(dish.excludedStallIds).toEqual(['stall-a']);
    expect(addDailyExclusion(dish, timezone, 'school-a', offering, 'stall', beforeMidnight).excludedStallIds).toEqual(['stall-a', 'stall-b']);
  });
  it('rejects a different-school target', () => {
    expect(() => addDailyExclusion(preferences, timezone, 'school-b', offering, 'dish', beforeMidnight)).toThrow('Offering school mismatch');
  });
  it('adding tomorrow starts a fresh daily set', () => {
    expect(addDailyExclusion(preferences, timezone, 'school-a', offering, 'dish', afterMidnight)).toEqual({ campusId: 'campus-a', exclusionLocalDate: '2026-10-10', excludedDishIds: ['dish-b'], excludedStallIds: [] });
  });
  it('individual undo preserves unrelated exclusions, clear removes both target types', () => {
    expect(removeDailyExclusion(preferences, timezone, 'dish', 'dish-a', beforeMidnight).excludedStallIds).toEqual(['stall-a']);
    expect(removeDailyExclusion(preferences, timezone, 'stall', 'missing', beforeMidnight)).toEqual(preferences);
    expect(clearDailyExclusions(preferences, timezone, beforeMidnight)).toEqual({ ...preferences, excludedDishIds: [], excludedStallIds: [] });
  });
});
