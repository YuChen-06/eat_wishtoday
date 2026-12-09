export type Availability = 'available' | 'unavailable' | 'unknown';
export interface CandidateOffering {
  id: string; dishId: string; stallId: string; campusId: string; canteenId: string;
  schoolId?: string;
  availability: Availability;
  schedules?: readonly OfferingSchedule[]; exceptions?: readonly AvailabilityException[]; enabled?: boolean;
}
export interface CandidateFilters {
  schoolId?: string; campusId?: string; canteenId?: string; stallId?: string;
  excludedDishIds?: readonly string[]; excludedStallIds?: readonly string[];
}
export interface OfferingSchedule {
  weekday: number; startMinute: number; endMinute: number; overnight: boolean;
  effectiveFrom?: string; effectiveUntil?: string;
}
export interface AvailabilityException {
  localDate: string; startMinute: number; endMinute: number; kind: 'open' | 'closed';
}
export function filterCandidates<T extends CandidateOffering>(items: readonly T[], filters: CandidateFilters = {}): T[] {
  const dishes = new Set(filters.excludedDishIds); const stalls = new Set(filters.excludedStallIds);
  return items.filter(item => item.enabled !== false && (item.availability === 'available' || item.availability === 'unknown')
    && (!filters.schoolId || item.schoolId === filters.schoolId)
    && (!filters.campusId || item.campusId === filters.campusId)
    && (!filters.canteenId || item.canteenId === filters.canteenId)
    && (!filters.stallId || item.stallId === filters.stallId)
    && !dishes.has(item.dishId) && !stalls.has(item.stallId));
}
export interface DrawContext {
  filters?: CandidateFilters; rng?: () => number; recentDishIds?: readonly string[]; recentPenalty?: number;
}
export function drawWeightedCandidate<T>(candidates: readonly T[], weights: readonly number[], rng: () => number = Math.random): T | null {
  if (candidates.length === 0) return null;
  if (weights.length !== candidates.length || weights.some(weight => !Number.isFinite(weight) || weight <= 0)) throw new RangeError('weights must be positive finite values matching candidates');
  const random = rng();
  if (!Number.isFinite(random) || random < 0 || random >= 1) throw new RangeError('rng must return >= 0 and < 1');
  let threshold = random * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < candidates.length; i++) {
    threshold -= weights[i]!;
    if (threshold < 0) return candidates[i]!;
  }
  return candidates[candidates.length - 1]!;
}
export function drawCandidate<T extends CandidateOffering>(items: readonly T[], context: DrawContext = {}): T | null {
  const candidates = filterCandidates(items, context.filters);
  if (candidates.length === 0) return null;
  const penalty = context.recentPenalty ?? 0.25;
  if (!Number.isFinite(penalty) || penalty <= 0 || penalty > 1) throw new RangeError('recentPenalty must be > 0 and <= 1');
  const recent = new Set(context.recentDishIds);
  const weights = candidates.map(item => recent.has(item.dishId) ? penalty : 1);
  return drawWeightedCandidate(candidates, weights, context.rng);
}
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state += 0x6d2b79f5; let value = state; value = Math.imul(value ^ value >>> 15, value | 1); value ^= value + Math.imul(value ^ value >>> 7, value | 61); return ((value ^ value >>> 14) >>> 0) / 4294967296; };
}
function wallClock(timezone: string, instant: Date | string) {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid instant');
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(date);
  const part = (type: string) => parts.find(value => value.type === type)!.value;
  const localDate = `${part('year')}-${part('month')}-${part('day')}`;
  const calendar = new Date(`${localDate}T00:00:00Z`);
  return {localDate, weekday: calendar.getUTCDay(), minute: Number(part('hour')) * 60 + Number(part('minute')), calendar};
}
export function localDateAt(timezone: string, instant: Date | string): string { return wallClock(timezone, instant).localDate; }
function effective(schedule: OfferingSchedule, localDate: string) {
  return (!schedule.effectiveFrom || localDate >= schedule.effectiveFrom) && (!schedule.effectiveUntil || localDate < schedule.effectiveUntil);
}
export function availabilityAt(schedules: readonly OfferingSchedule[], exceptions: readonly AvailabilityException[], timezone: string, instant: Date | string, enabled = true): Availability {
  if (!enabled) return 'unavailable';
  const clock = wallClock(timezone, instant);
  const matches = exceptions.filter(exception => exception.localDate === clock.localDate && clock.minute >= exception.startMinute && clock.minute < exception.endMinute);
  if (matches.some(exception => exception.kind === 'closed')) return 'unavailable';
  if (matches.some(exception => exception.kind === 'open')) return 'available';
  if (schedules.length === 0) return 'unknown';
  clock.calendar.setUTCDate(clock.calendar.getUTCDate() - 1);
  const previousDate = clock.calendar.toISOString().slice(0, 10);
  const previousWeekday = clock.calendar.getUTCDay();
  for (const schedule of schedules) {
    if (schedule.overnight) {
      if (schedule.weekday === clock.weekday && effective(schedule, clock.localDate) && clock.minute >= schedule.startMinute) return 'available';
      if (schedule.weekday === previousWeekday && effective(schedule, previousDate) && clock.minute < schedule.endMinute) return 'available';
    } else if (schedule.weekday === clock.weekday && effective(schedule, clock.localDate) && clock.minute >= schedule.startMinute && clock.minute < schedule.endMinute) return 'available';
  }
  return 'unavailable';
}
