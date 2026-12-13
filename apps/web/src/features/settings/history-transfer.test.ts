import { describe, expect, it } from 'vitest';
import type { LocalMeal, ManualMealSnapshot, OfferingSnapshot } from '../../offline/storage';
import {
  HISTORY_TRANSFER_FORMAT,
  HISTORY_TRANSFER_MAX_ENTRIES,
  buildHistoryTransfer,
  parseHistoryTransfer,
  planHistoryImport,
  type HistoryTransferEntry,
} from './history-transfer';

const schoolId = 'school-a';
const offeringSnapshot = {
  id: 'offer-1', schoolId, dishId: 'dish-1', dishName: '牛肉面', stallId: 'stall-1', stallName: '家常窗口',
  campusId: 'campus-1', campusName: '北校区', canteenId: 'canteen-1', canteenName: '林荫餐厅',
  floorId: 'floor-1', floorLabel: '1层', pricingMode: 'fixed', price: '12.00', currency: 'CNY', availability: 'available',
} as OfferingSnapshot;
const manualSnapshot: ManualMealSnapshot = { schoolId, offering: null, label: '自带饭', price: null, currency: 'CNY' };

function entry(id: string, snapshot: OfferingSnapshot | ManualMealSnapshot = offeringSnapshot): HistoryTransferEntry {
  return { id, occurredAt: '2026-10-11T04:30:00.000Z', snapshot };
}

function file(entries: HistoryTransferEntry[], overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: HISTORY_TRANSFER_FORMAT,
    schemaVersion: 1,
    exportedAt: '2026-10-12T04:00:00.000Z',
    schoolId,
    entries,
    ...overrides,
  });
}

describe('history transfer validation', () => {
  it('accepts the versioned shape and normalizes timestamps', () => {
    const result = parseHistoryTransfer(file([entry('meal-1'), entry('meal-2', manualSnapshot)]), schoolId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.schemaVersion).toBe(1);
    expect(result.file.schoolId).toBe(schoolId);
    expect(result.file.entries).toHaveLength(2);
    expect(result.file.entries[0]?.snapshot).toEqual(offeringSnapshot);
    expect(result.file.entries[1]?.occurredAt).toBe('2026-10-11T04:30:00.000Z');
  });

  it('accepts a file without the optional format marker but keeps the required version', () => {
    const withoutFormat = file([entry('meal-1')]).replace(`"format":"${HISTORY_TRANSFER_FORMAT}",`, '');
    expect(parseHistoryTransfer(withoutFormat, schoolId).ok).toBe(true);
  });

  it('rejects corrupt, unsupported, foreign-school and incomplete files', () => {
    expect(parseHistoryTransfer('{broken', schoolId)).toMatchObject({ ok: false, reason: 'corrupt' });
    expect(parseHistoryTransfer('[]', schoolId)).toMatchObject({ ok: false, reason: 'corrupt' });
    expect(parseHistoryTransfer(file([entry('meal-1')], { schemaVersion: 2 }), schoolId)).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(parseHistoryTransfer(file([entry('meal-1')], { format: 'other-app' }), schoolId)).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(parseHistoryTransfer(file([entry('meal-1')], { schoolId: 'school-b' }), schoolId)).toMatchObject({ ok: false, reason: 'school' });
    expect(parseHistoryTransfer(file([entry('meal-1')], { exportedAt: 'yesterday' }), schoolId)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(parseHistoryTransfer(file([{ ...entry('meal-1'), occurredAt: 'later' }]), schoolId)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(parseHistoryTransfer(file([entry('meal-1', { ...offeringSnapshot, schoolId: 'school-b' })]), schoolId)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(parseHistoryTransfer(file([entry('meal-1', { ...manualSnapshot, label: '' })]), schoolId)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('rejects oversized files and too many entries before importing', () => {
    expect(parseHistoryTransfer(' '.repeat(2 * 1024 * 1024 + 1), schoolId)).toMatchObject({ ok: false, reason: 'oversized' });
    const tooMany = Array.from({ length: HISTORY_TRANSFER_MAX_ENTRIES + 1 }, (_, index) => entry(`meal-${index}`));
    expect(parseHistoryTransfer(file(tooMany), schoolId)).toMatchObject({ ok: false, reason: 'too-many' });
  });

  it('deduplicates by stable id against existing records and within the file', () => {
    const plan = planHistoryImport([entry('meal-a'), entry('meal-b'), entry('meal-a')], ['meal-b']);
    expect(plan.total).toBe(3);
    expect(plan.duplicates).toBe(2);
    expect(plan.entries.map(item => item.id)).toEqual(['meal-a']);
  });

  it('exports only stable identity, occurrence time and snapshot', () => {
    const meals: LocalMeal[] = [
      { id: 'meal-1', schoolId, occurredAt: '2026-10-11T04:30:00.000Z', recordedAt: '2026-10-11T04:31:00.000Z', provenance: 'anonymous-local', ownerUserId: 'should-not-export', snapshot: offeringSnapshot },
      { id: 'meal-2', schoolId, occurredAt: '2026-10-10T04:30:00.000Z', recordedAt: '2026-10-10T04:31:00.000Z', provenance: 'anonymous-local', source: 'manual', syncStatus: 'local', snapshot: manualSnapshot },
    ];
    const exported = buildHistoryTransfer(schoolId, meals, new Date('2026-10-12T04:00:00.000Z'));
    expect(exported.exportedAt).toBe('2026-10-12T04:00:00.000Z');
    expect(exported.entries).toEqual([
      { id: 'meal-1', occurredAt: '2026-10-11T04:30:00.000Z', snapshot: offeringSnapshot },
      { id: 'meal-2', occurredAt: '2026-10-10T04:30:00.000Z', snapshot: manualSnapshot },
    ]);
    expect(exported.entries[0]).not.toHaveProperty('ownerUserId');
  });
});
