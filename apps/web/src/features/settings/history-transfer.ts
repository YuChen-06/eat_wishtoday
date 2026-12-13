import { importLocalHistory, isLocalHistoryMeal, readHistory, type LocalMeal, type LocalMealImport, type ManualMealSnapshot, type OfferingSnapshot } from '../../offline/storage';

export const HISTORY_TRANSFER_FORMAT = 'eat-wishtoday.history';
export const HISTORY_TRANSFER_SCHEMA_VERSION = 1;
export const HISTORY_TRANSFER_MAX_BYTES = 2 * 1024 * 1024;
export const HISTORY_TRANSFER_MAX_ENTRIES = 1000;

export type HistoryTransferEntry = LocalMealImport;
export type HistoryTransferFile = {
  format: typeof HISTORY_TRANSFER_FORMAT;
  schemaVersion: typeof HISTORY_TRANSFER_SCHEMA_VERSION;
  exportedAt: string;
  schoolId: string;
  entries: HistoryTransferEntry[];
};
export type HistoryTransferFailure = 'oversized' | 'too-many' | 'corrupt' | 'unsupported' | 'school' | 'invalid';
export type HistoryTransferParseResult = { ok: true; file: HistoryTransferFile } | { ok: false; reason: HistoryTransferFailure };
export type HistoryImportPlan = { entries: HistoryTransferEntry[]; total: number; duplicates: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isBoundedString(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

function optionalString(value: unknown, maximum: number): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.length <= maximum);
}

function isManualSnapshot(snapshot: Record<string, unknown>): boolean {
  return 'offering' in snapshot;
}

function validSnapshot(value: unknown, schoolId: string): value is OfferingSnapshot | ManualMealSnapshot {
  if (!isRecord(value) || value.schoolId !== schoolId) return false;
  if (isManualSnapshot(value)) {
    return value.offering === null
      && isBoundedString(value.label, 200)
      && (value.price === null || typeof value.price === 'string')
      && isBoundedString(value.currency, 12);
  }
  return isBoundedString(value.id, 200)
    && isBoundedString(value.dishName, 200)
    && optionalString(value.dishId, 200)
    && optionalString(value.stallId, 200)
    && optionalString(value.stallName, 200)
    && optionalString(value.campusId, 200)
    && optionalString(value.campusName, 200)
    && optionalString(value.canteenId, 200)
    && optionalString(value.canteenName, 200)
    && optionalString(value.floorId, 200)
    && optionalString(value.floorLabel, 200)
    && optionalString(value.pricingMode, 40)
    && optionalString(value.pricingNote, 200)
    && optionalString(value.imageUrl, 2000)
    && (value.price === null || value.price === undefined || typeof value.price === 'string')
    && (value.currency === undefined || typeof value.currency === 'string');
}

/** Parses and fully validates a local history file. Nothing is written here. */
export function parseHistoryTransfer(text: string, expectedSchoolId: string): HistoryTransferParseResult {
  if (new TextEncoder().encode(text).byteLength > HISTORY_TRANSFER_MAX_BYTES) return { ok: false, reason: 'oversized' };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, reason: 'corrupt' }; }
  if (!isRecord(parsed)) return { ok: false, reason: 'corrupt' };
  if (parsed.schemaVersion !== HISTORY_TRANSFER_SCHEMA_VERSION) return { ok: false, reason: 'unsupported' };
  if (parsed.format !== undefined && parsed.format !== HISTORY_TRANSFER_FORMAT) return { ok: false, reason: 'unsupported' };
  if (!isBoundedString(parsed.schoolId, 200)) return { ok: false, reason: 'invalid' };
  if (parsed.schoolId !== expectedSchoolId) return { ok: false, reason: 'school' };
  if (!isTimestamp(parsed.exportedAt)) return { ok: false, reason: 'invalid' };
  if (!Array.isArray(parsed.entries)) return { ok: false, reason: 'invalid' };
  if (parsed.entries.length > HISTORY_TRANSFER_MAX_ENTRIES) return { ok: false, reason: 'too-many' };
  const entries: HistoryTransferEntry[] = [];
  for (const entry of parsed.entries) {
    if (!isRecord(entry) || !isBoundedString(entry.id, 200) || !isTimestamp(entry.occurredAt) || !validSnapshot(entry.snapshot, expectedSchoolId)) {
      return { ok: false, reason: 'invalid' };
    }
    entries.push({ id: entry.id, occurredAt: new Date(entry.occurredAt).toISOString(), snapshot: entry.snapshot });
  }
  return { ok: true, file: { format: HISTORY_TRANSFER_FORMAT, schemaVersion: HISTORY_TRANSFER_SCHEMA_VERSION, exportedAt: new Date(parsed.exportedAt).toISOString(), schoolId: parsed.schoolId, entries } };
}

/** Stable-id dedupe: an entry already on this device or repeated in the file is skipped. */
export function planHistoryImport(entries: HistoryTransferEntry[], existingIds: Iterable<string>): HistoryImportPlan {
  const seen = new Set(existingIds);
  const accepted: HistoryTransferEntry[] = [];
  let duplicates = 0;
  for (const entry of entries) {
    if (seen.has(entry.id)) { duplicates++; continue; }
    seen.add(entry.id);
    accepted.push(entry);
  }
  return { entries: accepted, total: entries.length, duplicates };
}

export function historyTransferErrorMessage(reason: HistoryTransferFailure): string {
  switch (reason) {
    case 'oversized': return `文件超过 ${HISTORY_TRANSFER_MAX_BYTES / 1024 / 1024} MB，未导入。`;
    case 'too-many': return `文件记录超过 ${HISTORY_TRANSFER_MAX_ENTRIES} 条，未导入。`;
    case 'corrupt': return '文件不是有效的 JSON，未导入。';
    case 'unsupported': return '文件版本不受支持，未导入。';
    case 'school': return '文件来自其他学校，未导入。';
    default: return '文件内容不完整或记录格式无效，未导入。';
  }
}

export function buildHistoryTransfer(schoolId: string, meals: LocalMeal[], exportedAt = new Date()): HistoryTransferFile {
  return {
    format: HISTORY_TRANSFER_FORMAT,
    schemaVersion: HISTORY_TRANSFER_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    schoolId,
    entries: meals.map(({ id, occurredAt, snapshot }) => ({ id, occurredAt, snapshot })),
  };
}

export async function exportHistory(schoolId: string, now = new Date()): Promise<{ file: HistoryTransferFile; json: string; count: number }> {
  const meals = (await readHistory(schoolId)).filter(meal => isLocalHistoryMeal(meal, schoolId));
  const file = buildHistoryTransfer(schoolId, meals, now);
  return { file, json: JSON.stringify(file, null, 2), count: file.entries.length };
}

export function historyTransferFileName(now = new Date()): string {
  return `eat-wishtoday-history-${now.toISOString().slice(0, 10)}.json`;
}

export async function previewHistoryImport(schoolId: string, entries: HistoryTransferEntry[]): Promise<HistoryImportPlan> {
  const meals = (await readHistory(schoolId)).filter(meal => isLocalHistoryMeal(meal, schoolId));
  return planHistoryImport(entries, meals.map(meal => meal.id));
}

export async function importHistory(schoolId: string, entries: HistoryTransferEntry[]): Promise<{ imported: number; duplicates: number; total: number }> {
  return importLocalHistory(schoolId, entries);
}
