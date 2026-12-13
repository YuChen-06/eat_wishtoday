import {describe, expect, it} from 'vitest';
import {availabilityAt, drawCandidate, drawWeightedCandidate, filterCandidates, seededRandom, type CandidateOffering} from './index.js';
const candidate: CandidateOffering = {id:'1',dishId:'dish',stallId:'stall',campusId:'campus',canteenId:'canteen',availability:'available'};
describe('decision engine', () => {
 it('applies hard exclusions and location independently', () => {
  const unknown={...candidate,schoolId:'school',availability:'unknown' as const};
  expect(filterCandidates([unknown],{schoolId:'elsewhere'})).toEqual([]);
  expect(filterCandidates([unknown],{campusId:'elsewhere'})).toEqual([]);
  expect(filterCandidates([unknown],{canteenId:'elsewhere'})).toEqual([]);
  expect(filterCandidates([unknown],{stallId:'elsewhere'})).toEqual([]);
  expect(filterCandidates([unknown],{excludedDishIds:['dish']})).toEqual([]);
  expect(filterCandidates([unknown],{excludedStallIds:['stall']})).toEqual([]);
  expect(filterCandidates([{...unknown,enabled:false}])).toEqual([]);
 });
 it('keeps available and unknown offerings in the choice pool',()=>{
  const second={...candidate,id:'2',canteenId:'canteen-two'};
  const otherCampus={...candidate,id:'3',campusId:'other-campus'};
  expect(filterCandidates([candidate,second,otherCampus],{campusId:'campus'})).toEqual([candidate,second]);
  const outsideHours={...candidate,availability:'unavailable' as const};
  const unknownHours={...candidate,availability:'unknown' as const};
  expect(filterCandidates([outsideHours,unknownHours])).toEqual([unknownHours]);
  const variable={...candidate,pricingMode:'variable' as const,price:null};expect(filterCandidates([variable])).toEqual([variable]);
 });
 it('treats the reviewed unknown-hour catalogue as eligible', () => {
  const items = Array.from({length: 169}, (_, index) => ({
    ...candidate,
    id: `offering-${index}`,
    dishId: `dish-${index}`,
    stallId: `stall-${index % 16}`,
    availability: 'unknown' as const,
    ...(index === 168 ? {enabled: false} : {}),
  }));
  expect(filterCandidates(items, {campusId: 'campus'})).toHaveLength(168);
  expect(drawCandidate(items, {filters: {campusId: 'campus'}, rng: seededRandom(20261213)})).not.toBeNull();
  expect(filterCandidates(items, {campusId: 'campus', excludedStallIds: ['stall-0']}).every(item => item.stallId !== 'stall-0')).toBe(true);
 });
 it('never empties an all-recent eligible pool', () => {  expect(drawCandidate([candidate],{recentDishIds:['dish'],rng:()=>0})).toEqual(candidate);
  expect(drawCandidate([],{})).toBeNull();
 });
 it('shares the weighted selector with non-catalog candidates', () => {
  expect(drawWeightedCandidate(['official','custom'],[1,1],()=>0.75)).toBe('custom');
  expect(drawWeightedCandidate([],[],()=>0)).toBeNull();
  expect(()=>drawWeightedCandidate(['a'],[],()=>0)).toThrow(RangeError);
 });
 it('penalizes recent meals but keeps them possible', () => {
  const unknown = {...candidate,availability:'unknown' as const};
  const other = {...candidate,id:'2',dishId:'other'};
  expect(drawCandidate([unknown,other],{recentDishIds:['dish'],rng:()=>0})).toEqual(unknown);
  expect(drawCandidate([unknown,other],{recentDishIds:['dish'],rng:()=>0.3})).toEqual(other);
 });
 it('is deterministic with seeded input', () => {
  const first=seededRandom(42),second=seededRandom(42);
  expect(Array.from({length:10},()=>first())).toEqual(Array.from({length:10},()=>second()));
 });
 it('handles overnight local weekdays and date exceptions', () => {
  const schedule=[{weekday:3,startMinute:1380,endMinute:120,overnight:true}];
  expect(availabilityAt(schedule,[],'Asia/Shanghai','2026-10-07T17:00:00Z')).toBe('available');
  expect(availabilityAt(schedule,[{localDate:'2026-10-08',startMinute:0,endMinute:1440,kind:'closed'}],'Asia/Shanghai','2026-10-07T17:00:00Z')).toBe('unavailable');
  expect(availabilityAt(schedule,[],'Asia/Shanghai','2026-10-07T18:00:00Z')).toBe('unavailable');
 });
 it('keeps the synthetic evening window half-open at 23:00 in school time', () => {
  const schedule=[{weekday:4,startMinute:1020,endMinute:1380,overnight:false}];
  expect(availabilityAt(schedule,[],'Asia/Shanghai','2026-10-08T14:59:00Z')).toBe('available');
  expect(availabilityAt(schedule,[],'Asia/Shanghai','2026-10-08T15:00:00Z')).toBe('unavailable');
 });
 it('uses an exclusive effective-until date, including overnight carry', () => {
  const schedule=[{weekday:3,startMinute:1380,endMinute:120,overnight:true,effectiveFrom:'2026-10-07',effectiveUntil:'2026-10-08'}];
  expect(availabilityAt(schedule,[],'Asia/Shanghai','2026-10-07T17:00:00Z')).toBe('available');
  expect(availabilityAt([{...schedule[0]!,weekday:4}],[],'Asia/Shanghai','2026-10-08T15:30:00Z')).toBe('unavailable');
  expect(availabilityAt([{weekday:4,startMinute:0,endMinute:1440,overnight:false,effectiveUntil:'2026-10-08'}],[],'Asia/Shanghai','2026-10-08T04:00:00Z')).toBe('unavailable');
 });
 it('evaluates both repeated DST instants and skipped wall time correctly', () => {
  const schedule=[{weekday:0,startMinute:60,endMinute:120,overnight:false}];
  expect(availabilityAt(schedule,[],'America/New_York','2026-11-01T05:30:00Z')).toBe('available');
  expect(availabilityAt(schedule,[],'America/New_York','2026-11-01T06:30:00Z')).toBe('available');
  expect(availabilityAt([{weekday:0,startMinute:120,endMinute:180,overnight:false}],[],'America/New_York','2026-03-08T07:30:00Z')).toBe('unavailable');
 });
 it('does not draw outside supply hours', () => {
  const scheduled={...candidate,availability:'unavailable' as const,schedules:[{weekday:4,startMinute:660,endMinute:780,overnight:false}],exceptions:[]};
  expect(drawCandidate([scheduled],{rng:()=>0})).toBeNull();
  expect(availabilityAt(scheduled.schedules,[],'Asia/Shanghai','2026-10-08T08:00:00Z')).toBe('unavailable');
  expect(drawCandidate([scheduled],{filters:{excludedDishIds:['dish']}})).toBeNull();
  expect(drawCandidate([{...scheduled,enabled:false}])).toBeNull();
 });
 it('unknown schedules never imply available; closures override openings', () => {
  expect(availabilityAt([],[],'UTC','2026-10-08T12:00:00Z')).toBe('unknown');
  const exceptions=[{localDate:'2026-10-08',startMinute:0,endMinute:1440,kind:'open' as const},{localDate:'2026-10-08',startMinute:600,endMinute:800,kind:'closed' as const}];
  expect(availabilityAt([],exceptions,'UTC','2026-10-08T12:00:00Z')).toBe('unavailable');
  expect(availabilityAt([],exceptions,'UTC','2026-10-08T15:00:00Z',false)).toBe('unavailable');
 });
});
