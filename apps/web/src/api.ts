import type { BootstrapResponse, Offering, OfferingsResponse, MealLog, MealLogPage } from '@eat/contracts';
import { ApiError, requestJson } from './api-client';
async function getJson<T>(path: string, signal?: AbortSignal): Promise<{data:T;fromCache:boolean}> {
  const result = await requestJson<T>(path, { signal }, { credentials: 'omit' });
  return { data: result.data, fromCache: result.fromCache };
}
export function fetchBootstrap(signal?: AbortSignal) { return getJson<BootstrapResponse>('/api/v1/bootstrap', signal); }
export async function fetchCampusCatalog(campusId: string, signal?: AbortSignal): Promise<OfferingsResponse & {fromCache:boolean}> {
  const items: Offering[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let latest: OfferingsResponse;
  let revision: string | undefined;
  let fromCache=false;
  do {
    const params = new URLSearchParams({ campusId, limit: '200' });
    if (cursor) params.set('cursor', cursor);
    const response=await getJson<OfferingsResponse>(`/api/v1/offerings?${params}`, signal);
    latest=response.data; fromCache ||= response.fromCache;
    if (revision !== undefined && latest.catalogRevision !== revision) throw new Error('目录更新中，请刷新后重试');
    revision = latest.catalogRevision;
    items.push(...latest.items);
    cursor = latest.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('目录分页异常，请重试');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { ...latest!, items, nextCursor: null,fromCache };
}

export type Favorite = { id: string; schoolId: string; offeringId: string; createdAt: string; active: boolean; offering: Offering };
async function favoriteRequest<T>(path: string, init?: RequestInit): Promise<T> {
  try { return (await requestJson<T>(path, init)).data; }
  catch (error) {
    if (error instanceof ApiError) throw Object.assign(new Error(`收藏操作失败 (${error.status})`), { status: error.status, code: error.code });
    throw error;
  }
}
export async function fetchFavorites(): Promise<Favorite[]> {
  const items: Favorite[] = []; const cursors = new Set<string>(); let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: '100' }); if (cursor) params.set('cursor', cursor);
    const page = await favoriteRequest<{items: Favorite[]; nextCursor: string | null}>(`/api/v1/me/favorites?${params}`);
    items.push(...page.items); cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('收藏分页异常，请重试');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return items;
}
export async function putFavorite(offeringId: string): Promise<Favorite> {
  return favoriteRequest(`/api/v1/me/favorites/${encodeURIComponent(offeringId)}`, { method: 'PUT' });
}
export async function deleteFavorite(offeringId: string): Promise<void> {
  await favoriteRequest(`/api/v1/me/favorites/${encodeURIComponent(offeringId)}`, { method: 'DELETE' });
}
export async function importFavorites(items: {id: string; offeringId: string}[]): Promise<{imported: number; duplicates: number}> {
  return favoriteRequest('/api/v1/me/favorites/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) });
}

export type ManualMealInput = { occurredAt: string } & ({ offeringId: string } | { label: string; price?: string; currency?: string });
export type { MealLog } from '@eat/contracts';
export async function listMealLogs(cursor?: string, signal?: AbortSignal): Promise<MealLogPage> {
  const params = new URLSearchParams({ limit: '50' });
  if (cursor) params.set('cursor', cursor);
  return (await requestJson<MealLogPage>(`/api/v1/meal-logs?${params}`, { signal })).data;
}
export type Rating = { ratingId: string; offeringId: string; score: number; comment: string | null; status: 'active' | 'revoked'; revision: number };
export type OfferingDetail = { offering: Offering; ratingSummary: { average:number|null; count:number; distribution:Record<'1'|'2'|'3'|'4'|'5',number> }; mealsLast30Days:number; media:{offering:MediaImage[];dish:MediaImage[];stall:MediaImage[]} };
type MediaImage = {id:string;url:string;thumbnailUrl:string;altText:string;width:number;height:number;sortOrder:number;cover:boolean};
export type MyOfferingSummary = { mealCount:number; lastMealAt:string|null; rating:{score:number;status:'active'|'revoked'}|null };
export async function fetchOfferingDetail(offeringId:string,signal?:AbortSignal):Promise<OfferingDetail> {
  return (await requestJson<OfferingDetail>(`/api/v1/offerings/${encodeURIComponent(offeringId)}`,{ signal, cache: 'no-cache' },{ credentials: 'omit' })).data;
}
export async function fetchMyOfferingSummary(offeringId:string,signal?:AbortSignal):Promise<MyOfferingSummary> {
  return (await requestJson<MyOfferingSummary>(`/api/v1/offerings/${encodeURIComponent(offeringId)}/me`,{signal})).data;
}
async function personalRequest<T>(path: string, init?: RequestInit): Promise<{data:T;etag:string|null}> {
  const result = await requestJson<T>(path, init);
  return { data: result.data, etag: result.etag };
}
export async function createManualMeal(id: string, input: ManualMealInput): Promise<MealLog> {
  return (await personalRequest<MealLog>('/api/v1/meal-logs', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': id }, body: JSON.stringify({ source: 'manual', ...input }) })).data;
}
export async function importMealLogs(items: { id: string; occurredAt: string; snapshot: unknown }[]): Promise<{ imported: number; duplicates: number }> {
  return (await personalRequest<{ imported: number; duplicates: number }>('/api/v1/meal-logs/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) })).data;
}
export async function fetchMyRating(offeringId: string): Promise<{rating:Rating;etag:string}|null> {
  try {
    const result = await personalRequest<Rating>(`/api/v1/ratings/${encodeURIComponent(offeringId)}/me`);
    if (!result.etag) throw new Error('评分版本缺失，请刷新后重试');
    return { rating: result.data, etag: result.etag };
  } catch (error) {
    if (error instanceof Error && (error as Error & {status?:number}).status === 404) return null;
    throw error;
  }
}
export async function saveMyRating(offeringId: string, input: {score:number;comment?:string}, etag: string|null, key: string): Promise<{rating:Rating;etag:string}> {
  const result = await personalRequest<Rating>(`/api/v1/ratings/${encodeURIComponent(offeringId)}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', 'Idempotency-Key': key, ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) }, body: JSON.stringify(input),
  });
  if (!result.etag) throw new Error('评分版本缺失，请刷新后重试');
  return { rating: result.data, etag: result.etag };
}
export async function revokeMyRating(offeringId: string, etag: string, key: string): Promise<void> {
  await personalRequest<void>(`/api/v1/ratings/${encodeURIComponent(offeringId)}`, { method: 'DELETE', headers: { 'Idempotency-Key': key, 'If-Match': etag } });
}
export type Announcement = { id: string; revision: number; title: string; message: string; dismissible: boolean; ctaLabel: string | null; ctaPath: string | null };
export async function fetchAnnouncements(campusId?: string, signal?: AbortSignal): Promise<Announcement | null> {
  const query = new URLSearchParams();
  if (campusId) query.set('campusId', campusId);
  try { return (await requestJson<Announcement | null>(`/api/v1/announcements?${query}`, { signal })).data; }
  catch { return null; }
}
export async function updateDefaultCampus(defaultCampusId: string | null): Promise<void> {
  try { await requestJson('/api/v1/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ defaultCampusId }) }); }
  catch (error) {
    if (error instanceof ApiError) throw new Error('默认校区同步失败 (' + error.status + ')');
    throw new Error('默认校区同步失败，请联网后重试。');
  }
}
export async function updateMealLog(id: string, revision: number, change: { occurredAt?: string; offeringId?: string }): Promise<MealLog> {
  try {
    return (await requestJson<MealLog>(`/api/v1/meal-logs/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'if-match': `"${revision}"` }, body: JSON.stringify(change) })).data;
  } catch (error) {
    if (error instanceof ApiError) throw new Error(error.detail ?? '记录已在其他设备更新，请刷新后重试。');
    throw error;
  }
}
export async function deleteMealLog(id: string, revision: number): Promise<void> {
  try { await requestJson<void>(`/api/v1/meal-logs/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'if-match': `"${revision}"` } }); }
  catch (error) {
    if (error instanceof ApiError) throw new Error(error.detail ?? '记录已在其他设备更新，请刷新后重试。');
    throw error;
  }
}
