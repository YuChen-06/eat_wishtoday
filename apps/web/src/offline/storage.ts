import {openDB, type DBSchema, type IDBPDatabase} from 'idb';
import type {BootstrapResponse, Offering} from '@eat/contracts';
import {localDateAt} from '@eat/decision-engine';
import {currentExclusions} from './personal-exclusions';
import {randomUuid} from './random-uuid';

export interface Preferences {
  campusId: string; excludedDishIds: string[]; excludedStallIds: string[]; exclusionLocalDate?: string;
}
interface CatalogSnapshot {
  schoolId: string; campusId: string; offerings: Offering[]; cachedAt: string; catalogRevision: string;
  timezone: string; nextCursor: string | null;
}
export type OfferingSnapshot = Pick<Offering, 'id' | 'schoolId' | 'dishId' | 'dishName' | 'stallId' | 'stallName' | 'campusId' | 'campusName' | 'canteenId' | 'canteenName' | 'floorId' | 'floorLabel' | 'pricingMode' | 'pricingNote' | 'price' | 'currency' | 'availability' | 'imageUrl'>;
export type ManualMealSnapshot = { schoolId: string; offering: null; label: string; price: string | null; currency: string };
export interface LocalAcceptance {
  id: string; schoolId: string; sessionId: string; status: 'active' | 'fulfilled' | 'cancelled' | 'superseded';
  offering: OfferingSnapshot; acceptedAt: string; fulfilledAt?: string;
}
export interface LocalMeal {
  id: string; schoolId: string; acceptanceId?: string; occurredAt: string; recordedAt: string;
  ownerUserId?: string;
  provenance: 'anonymous-local'; source?: 'manual'; syncStatus?: 'local' | 'pending' | 'synced'; snapshot: OfferingSnapshot | ManualMealSnapshot;
}
export type LocalMealImport = { id: string; occurredAt: string; snapshot: OfferingSnapshot | ManualMealSnapshot };
interface Storage extends DBSchema {
  preferences: {key:string;value:Preferences};
  catalog: {key:string;value:CatalogSnapshot};
  bootstrap: {key:string;value:BootstrapResponse};
  acceptances: {key:string;value:LocalAcceptance};
  meals: {key:string;value:LocalMeal};
}
const DATABASE = 'eat-wishtoday-anonymous-v1';
const DATABASE_VERSION = 4;
const STORES = ['preferences', 'catalog', 'bootstrap', 'acceptances', 'meals'] as const;
const namespace = (schoolId:string) => `anonymous:${schoolId}`;
const catalogKey = (schoolId:string,campusId:string) => `${namespace(schoolId)}:${campusId}`;

/** A blocked upgrade or a version error must surface instead of leaving callers waiting forever. */
export class StorageUnavailableError extends Error {
  constructor(message = 'Local storage is unavailable') { super(message); this.name = 'StorageUnavailableError'; }
}

export function isQuotaExceededError(error: unknown): boolean {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as {name: unknown}).name) : '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

export function storageFailureMessage(error: unknown, fallback: string): string {
  if (isQuotaExceededError(error)) return '本机存储空间不足，请清理浏览器数据后重试。';
  if (error instanceof StorageUnavailableError) return '本机存储暂时不可用，请关闭其他页面后重试。';
  return fallback;
}

/**
 * Only a decision the user can no longer act on is removable: rows that are
 * already superseded or cancelled and were accepted more than 30 days ago.
 * Active decisions stay actionable, fulfilled decisions stay as the provenance
 * of a recorded meal, and meal rows are never pruned.
 */
export const ACCEPTANCE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function isPrunableAcceptance(row: Pick<LocalAcceptance, 'status' | 'acceptedAt'>, now = Date.now()): boolean {
  if (row.status !== 'superseded' && row.status !== 'cancelled') return false;
  const acceptedAt = Date.parse(row.acceptedAt);
  return Number.isFinite(acceptedAt) && now - acceptedAt > ACCEPTANCE_RETENTION_MS;
}

interface AcceptanceCursor {
  readonly value: LocalAcceptance;
  delete(): Promise<void>;
  continue(): Promise<AcceptanceCursor | null>;
}
interface AcceptanceStore { openCursor(): Promise<AcceptanceCursor | null>; }
interface UpgradeDatabase {
  readonly objectStoreNames: {contains(name: string): boolean};
  createObjectStore(name: string): unknown;
  deleteObjectStore(name: string): void;
}

export async function pruneAcceptanceRows(store: AcceptanceStore, now = Date.now()): Promise<void> {
  let cursor = await store.openCursor();
  while (cursor) {
    if (isPrunableAcceptance(cursor.value, now)) await cursor.delete();
    cursor = await cursor.continue();
  }
}

/**
 * Schema changes are additive except for the v4 removal of the anonymous
 * client's unused `favorites` store. Other stores and their rows are untouched,
 * and a failed or blocked upgrade never falls back to a lower version.
 */
export async function upgradeStorage(db: UpgradeDatabase, oldVersion: number, prune: () => Promise<void>): Promise<void> {
  for (const name of STORES) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
  if (db.objectStoreNames.contains('favorites')) db.deleteObjectStore('favorites');
  if (oldVersion < DATABASE_VERSION) await prune();
}

const BLOCKED_UPGRADE_TIMEOUT_MS = 2_000;

let connection: Promise<IDBPDatabase<Storage>> | null = null;
let upgradeBlocked = false;

function closeConnection() {
  const current = connection;
  connection = null;
  if (current) void current.then(db => db.close()).catch(() => {});
}

function openDatabase(): Promise<IDBPDatabase<Storage>> {
  let rejectBlocked!: (reason: unknown) => void;
  const blocked = new Promise<never>((_, reject) => { rejectBlocked = reject; });
  void blocked.catch(() => {});
  let blockedTimer: ReturnType<typeof setTimeout> | undefined;
  const opened = openDB<Storage>(DATABASE, DATABASE_VERSION, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      return upgradeStorage(db, oldVersion, () => pruneAcceptanceRows(transaction.objectStore('acceptances')));
    },
    // Another tab may need a newer schema. Close this connection so its upgrade can proceed.
    blocking() { closeConnection(); },
    terminated() { closeConnection(); },
    blocked() {
      upgradeBlocked = true;
      clearTimeout(blockedTimer);
      blockedTimer = setTimeout(() => rejectBlocked(new StorageUnavailableError('blocked upgrade')), BLOCKED_UPGRADE_TIMEOUT_MS);
    },
  });
  const settle = () => { upgradeBlocked = false; clearTimeout(blockedTimer); };
  void opened.then(settle, settle);
  return Promise.race([opened, blocked]).catch(error => {
    clearTimeout(blockedTimer);
    // The open may still complete after the caller stopped waiting; do not leak that connection.
    void opened.then(db => db.close()).catch(() => {});
    throw error;
  });
}

function database(): Promise<IDBPDatabase<Storage>> {
  if (upgradeBlocked) return Promise.reject(new StorageUnavailableError('blocked upgrade'));
  if (!connection) {
    const opened = openDatabase();
    connection = opened;
    void opened.catch(() => { if (connection === opened) connection = null; });
  }
  return connection;
}

/**
 * Ask the browser to keep this origin's storage. Callers share one in-flight
 * request, and a later call may retry after the browser has settled. This is
 * best-effort: it never blocks a write and never promises permanence.
 */
let persistenceRequested = false;
let persistenceRequest: Promise<boolean | null> | null = null;

/** Request persistence automatically once, after the first meaningful local write. */
export function ensurePersistentStorage(): void {
  if (persistenceRequested) return;
  persistenceRequested = true;
  void requestPersistentStorage();
}

/** Ask once; returns the browser decision, or null when unsupported. */
export function requestPersistentStorage(): Promise<boolean | null> {
  if (persistenceRequest) return persistenceRequest;
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (!storage || typeof storage.persist !== 'function') return Promise.resolve(null);
    persistenceRequest = storage.persist().then(
      granted => granted,
      () => null,
    ).finally(() => { persistenceRequest = null; });
    return persistenceRequest;
  } catch { return Promise.resolve(null); }
}

export async function readBootstrap(): Promise<BootstrapResponse|null> { return (await (await database()).get('bootstrap','deployment')) ?? null; }
export async function writeBootstrap(value:BootstrapResponse):Promise<void> { await (await database()).put('bootstrap',value,'deployment'); }
export async function readPreferences(schoolId:string):Promise<Preferences|null> {
  const db=await database(); const value=await db.get('preferences',namespace(schoolId));
  if (!value) return null;
  const bootstrap=await readBootstrap();
  return currentExclusions(value,bootstrap?.school.id === schoolId ? bootstrap.school.timezone : 'Asia/Shanghai');
}
export async function writePreferences(schoolId:string,value:Preferences,timezone='Asia/Shanghai'):Promise<void> {
  await (await database()).put('preferences',currentExclusions(value,timezone),namespace(schoolId));
}
export async function readCatalog(schoolId:string,campusId:string):Promise<CatalogSnapshot|null> {
  return (await (await database()).get('catalog',catalogKey(schoolId,campusId))) ?? null;
}
export async function writeCatalog(value:CatalogSnapshot):Promise<void> {
  const db=await database(); await db.put('catalog',value,catalogKey(value.schoolId,value.campusId));
}
/** Removes only rebuildable public catalog snapshots; personal stores are never touched. */
export async function clearCatalogCache(schoolId:string):Promise<void> {
  const db=await database(); const transaction=db.transaction('catalog','readwrite');
  const prefix=`${namespace(schoolId)}:`; let cursor=await transaction.store.openCursor();
  while(cursor){ if(String(cursor.key).startsWith(prefix)) await cursor.delete(); cursor=await cursor.continue(); }
  await transaction.done;
}
export function toOfferingSnapshot(offering:Offering|OfferingSnapshot):OfferingSnapshot {
  const {id,schoolId,dishId,dishName,stallId,stallName,campusId,campusName,canteenId,canteenName,floorId,floorLabel,pricingMode,pricingNote,price,currency,availability,imageUrl}=offering;
  return {id,schoolId,dishId,dishName,stallId,stallName,campusId,campusName,canteenId,canteenName,floorId,floorLabel,pricingMode,price:pricingMode==='variable'?null:price,currency,availability,...(pricingMode==='variable'&&pricingNote ? {pricingNote}: {}),...(imageUrl ? {imageUrl}: {})};
}
export async function acceptLocal(input:{schoolId:string;sessionId:string;offering:Offering}):Promise<LocalAcceptance> {
  if (input.offering.schoolId !== input.schoolId) throw new Error('Offering school mismatch');
  const db=await database(); const transaction=db.transaction('acceptances','readwrite');
  const rows=await transaction.store.getAll();
  for (const row of rows) if (row.schoolId === input.schoolId && row.status === 'active') {
    await transaction.store.put({...row,status:'superseded'},row.id);
  }
  await pruneAcceptanceRows(transaction.store);
  const value:LocalAcceptance={id:randomUuid(),schoolId:input.schoolId,sessionId:input.sessionId,status:'active',offering:toOfferingSnapshot(input.offering),acceptedAt:new Date().toISOString()};
  await transaction.store.put(value,value.id);
  await transaction.done;
  ensurePersistentStorage();
  return value;
}
export function acceptanceIsFresh(acceptedAt:string, timezone:string, now:Date|string=new Date()):boolean {
  const accepted=Date.parse(acceptedAt); if(!Number.isFinite(accepted))return false;
  return localDateAt(timezone,new Date(accepted))===localDateAt(timezone,now);
}
export async function readActiveAcceptance(schoolId:string,timezone='Asia/Shanghai',now:Date=new Date()):Promise<LocalAcceptance|null> {
  const rows=await (await database()).getAll('acceptances');
  return rows.find(row=>row.schoolId===schoolId && row.status==='active' && acceptanceIsFresh(row.acceptedAt,timezone,now)) ?? null;
}
export async function recordLocalMeal(input:{schoolId:string;acceptanceId:string;offering:Offering|OfferingSnapshot;occurredAt:string}):Promise<LocalMeal> {
  if (!Number.isFinite(Date.parse(input.occurredAt))) throw new Error('Invalid occurredAt');
  const db=await database(); const transaction=db.transaction(['meals','acceptances'],'readwrite');
  const key=`${namespace(input.schoolId)}:${input.acceptanceId}`;
  const existing=await transaction.objectStore('meals').get(key);
  if (existing) {
    await transaction.done;
    if (!isLocalHistoryMeal(existing, input.schoolId)) throw new Error('Private meal');
    return existing;
  }
  const acceptance=await transaction.objectStore('acceptances').get(input.acceptanceId);
  if (!acceptance || acceptance.schoolId!==input.schoolId || acceptance.status!=='active') {
    transaction.abort(); await transaction.done.catch(()=>{}); throw new Error('Active acceptance required');
  }
  if (input.offering.id !== acceptance.offering.id || input.offering.schoolId!==input.schoolId) {
    transaction.abort(); await transaction.done.catch(()=>{}); throw new Error('Acceptance offering mismatch');
  }
  const value:LocalMeal={id:randomUuid(),schoolId:input.schoolId,acceptanceId:acceptance.id,occurredAt:new Date(input.occurredAt).toISOString(),recordedAt:new Date().toISOString(),provenance:'anonymous-local',snapshot:acceptance.offering};
  await transaction.objectStore('meals').put(value,key);
  await transaction.objectStore('acceptances').put({...acceptance,status:'fulfilled',fulfilledAt:value.recordedAt},acceptance.id);
  await transaction.done;
  ensurePersistentStorage();
  return value;
}
export async function recordManualLocalMeal(input:{id:string;schoolId:string;occurredAt:string;snapshot:OfferingSnapshot|ManualMealSnapshot}):Promise<LocalMeal> {
  if (!Number.isFinite(Date.parse(input.occurredAt)) || input.snapshot.schoolId !== input.schoolId || ('offering' in input.snapshot && input.snapshot.offering !== null)) throw new Error('Invalid manual meal');
  const key=`${namespace(input.schoolId)}:manual:${input.id}`; const db=await database();
  const transaction=db.transaction('meals','readwrite');
  const existing=await transaction.store.get(key);
  if (existing) {
    await transaction.done;
    if (!isLocalHistoryMeal(existing, input.schoolId) || existing.occurredAt!==new Date(input.occurredAt).toISOString() || JSON.stringify(existing.snapshot)!==JSON.stringify(input.snapshot)) throw new Error('Manual meal retry does not match saved entry');
    return existing;
  }
  const value:LocalMeal={id:input.id,schoolId:input.schoolId,occurredAt:new Date(input.occurredAt).toISOString(),recordedAt:new Date().toISOString(),provenance:'anonymous-local',source:'manual',syncStatus:'local',snapshot:input.snapshot};
  await Promise.all([transaction.store.put(value,key), transaction.done]);
  ensurePersistentStorage();
  return value;
}
export async function readHistory(schoolId:string):Promise<LocalMeal[]> {
  return (await (await database()).getAll('meals')).filter(row=>row.schoolId===schoolId).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt));
}
/**
 * Writes validated local entries in one transaction. Existing ids and occupied keys are
 * skipped, so an import can never replace a record already on this device.
 */
export async function importLocalHistory(schoolId:string, entries:LocalMealImport[]):Promise<{imported:number;duplicates:number;total:number}> {
  for(const entry of entries) if(!entry.id || entry.snapshot.schoolId!==schoolId || !Number.isFinite(Date.parse(entry.occurredAt))) throw new Error('Invalid imported meal');
  const db=await database(); const transaction=db.transaction('meals','readwrite');
  const occupiedKeys=new Set<string>(); const existingIds=new Set<string>();
  let cursor=await transaction.store.openCursor();
  while(cursor){
    occupiedKeys.add(String(cursor.key));
    if(cursor.value.schoolId===schoolId) existingIds.add(cursor.value.id);
    cursor=await cursor.continue();
  }
  let imported=0; let duplicates=0;
  for(const entry of entries){
    const key=`${namespace(schoolId)}:manual:${entry.id}`;
    if(existingIds.has(entry.id) || occupiedKeys.has(key)) { duplicates++; continue; }
    const manual='offering' in entry.snapshot && entry.snapshot.offering===null;
    const value:LocalMeal={id:entry.id,schoolId,occurredAt:new Date(entry.occurredAt).toISOString(),recordedAt:new Date().toISOString(),provenance:'anonymous-local',...(manual?{source:'manual' as const,syncStatus:'local' as const}:{}),snapshot:entry.snapshot};
    await transaction.store.put(value,key);
    occupiedKeys.add(key); existingIds.add(entry.id); imported++;
  }
  await transaction.done;
  return {imported,duplicates,total:entries.length};
}

export function isLocalHistoryMeal(meal: LocalMeal, schoolId: string) {
  return meal.schoolId === schoolId && !meal.ownerUserId && !(meal.source === 'manual' && meal.syncStatus === 'pending');
}

export async function changeLocalMeal(schoolId: string, id: string, change?: Pick<LocalMeal, 'occurredAt' | 'snapshot'>) {
  if (change && (change.snapshot.schoolId !== schoolId || !Number.isFinite(Date.parse(change.occurredAt)))) throw new Error('Invalid local meal');
  const db = await database();
  const transaction = db.transaction('meals', 'readwrite');
  let cursor = await transaction.store.openCursor();
  while (cursor) {
    if (cursor.value.id === id && isLocalHistoryMeal(cursor.value, schoolId)) {
      await Promise.all([change ? cursor.update({ ...cursor.value, ...change }) : cursor.delete(), transaction.done]);
      return;
    }
    cursor = await cursor.continue();
  }
  await transaction.done;
  throw new Error('Missing local meal');
}

export async function clearLocalHistory(schoolId: string) {
  const db = await database();
  const transaction = db.transaction(['meals', 'acceptances'], 'readwrite');
  const completion = transaction.done.catch(() => {});
  try {
    const privateAcceptances = new Set<string>();
    let meal = await transaction.objectStore('meals').openCursor();
    while (meal) {
      if (isLocalHistoryMeal(meal.value, schoolId)) await meal.delete();
      else if (meal.value.acceptanceId) privateAcceptances.add(meal.value.acceptanceId);
      meal = await meal.continue();
    }
    let acceptance = await transaction.objectStore('acceptances').openCursor();
    while (acceptance) {
      if (acceptance.value.schoolId === schoolId && !privateAcceptances.has(acceptance.value.id)) await acceptance.delete();
      acceptance = await acceptance.continue();
    }
  } catch (failure) {
    try { transaction.abort(); } catch {}
    await completion;
    throw failure;
  }
  await transaction.done;
}
