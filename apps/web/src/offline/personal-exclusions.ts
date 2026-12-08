import type { Offering } from '@eat/contracts';
import { localDateAt } from '@eat/decision-engine';
import type { Preferences } from './storage';

type ExclusionKind = 'dish' | 'stall';

export function currentExclusions(preferences: Preferences, timezone: string, now = new Date()): Preferences {
  const date = localDateAt(timezone, now);
  const active = preferences.exclusionLocalDate === date;
  return { ...preferences, exclusionLocalDate: date,
    excludedDishIds: active ? [...new Set(preferences.excludedDishIds)] : [],
    excludedStallIds: active ? [...new Set(preferences.excludedStallIds)] : [] };
}

export function addDailyExclusion(preferences: Preferences, timezone: string, schoolId: string, offering: Offering, kind: ExclusionKind, now = new Date()): Preferences {
  if (offering.schoolId !== schoolId) throw new Error('Offering school mismatch');
  const next = currentExclusions(preferences, timezone, now);
  const key = kind === 'dish' ? 'excludedDishIds' : 'excludedStallIds';
  return { ...next, [key]: [...new Set([...next[key], kind === 'dish' ? offering.dishId : offering.stallId])] };
}

export function removeDailyExclusion(preferences: Preferences, timezone: string, kind: ExclusionKind, id: string, now = new Date()): Preferences {
  const next = currentExclusions(preferences, timezone, now);
  const key = kind === 'dish' ? 'excludedDishIds' : 'excludedStallIds';
  return { ...next, [key]: next[key].filter(target => target !== id) };
}

export function clearDailyExclusions(preferences: Preferences, timezone: string, now = new Date()): Preferences {
  return { ...currentExclusions(preferences, timezone, now), excludedDishIds: [], excludedStallIds: [] };
}
