import {openDB, type DBSchema} from 'idb';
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
interface Storage extends DBSchema {
  preferences: {key:string;value:Preferences};
  catalog: {key:string;value:CatalogSnapshot};
  bootstrap: {key:string;value:BootstrapResponse};
  acceptances: {key:string;value:LocalAcceptance};
  meals: {key:string;value:LocalMeal};
  favorites: {key:string;value:OfferingSnapshot};
}
const DATABASE = 'eat-wishtoday-anonymous-v1';
const namespace = (schoolId:string) => `anonymous:${schoolId}`;
const favoriteKey = (schoolId:string,offeringId:string) => `${namespace(schoolId)}:${offeringId}`;
const catalogKey = (schoolId:string,campusId:string) => `${namespace(schoolId)}:${campusId}`;
function database() {
  return openDB<Storage>(DATABASE, 3, {async upgrade(db, oldVersion, _newVersion, transaction) {
    for (const name of ['preferences', 'catalog', 'bootstrap', 'acceptances', 'meals'] as const) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    }
    if (!db.objectStoreNames.contains('favorites')) db.createObjectStore('favorites');
    if (oldVersion === 2) {
      const store = transaction.objectStore('favorites'); let cursor = await store.openCursor();
      while (cursor) {
        const nextKey = favoriteKey(cursor.value.schoolId, cursor.value.id);
        if (cursor.key !== nextKey) { await store.put(cursor.value, nextKey); await cursor.delete(); }
        cursor = await cursor.continue();
      }
    }
  }});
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
  const value:LocalAcceptance={id:randomUuid(),schoolId:input.schoolId,sessionId:input.sessionId,status:'active',offering:toOfferingSnapshot(input.offering),acceptedAt:new Date().toISOString()};
  await transaction.store.put(value,value.id); await transaction.done; return value;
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
  await transaction.done; return value;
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
  return value;
}
export async function readHistory(schoolId:string):Promise<LocalMeal[]> {
  return (await (await database()).getAll('meals')).filter(row=>row.schoolId===schoolId).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt));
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
