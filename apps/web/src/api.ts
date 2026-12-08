import type { BootstrapResponse, Offering, OfferingsResponse } from '@eat/contracts';
import { requestJson } from './api-client';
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


export type OfferingDetail = { offering: Offering; ratingSummary: { average:number|null; count:number; distribution:Record<'1'|'2'|'3'|'4'|'5',number> }; mealsLast30Days:number; media:{offering:MediaImage[];dish:MediaImage[];stall:MediaImage[]} };
type MediaImage = {id:string;url:string;thumbnailUrl:string;altText:string;width:number;height:number;sortOrder:number;cover:boolean};

export async function fetchOfferingDetail(offeringId:string,signal?:AbortSignal):Promise<OfferingDetail> {
  return (await requestJson<OfferingDetail>(`/api/v1/offerings/${encodeURIComponent(offeringId)}`,{ signal, cache: 'no-cache' },{ credentials: 'omit' })).data;
}

export type Announcement = { id: string; revision: number; title: string; message: string; dismissible: boolean; ctaLabel: string | null; ctaPath: string | null };
export async function fetchAnnouncements(campusId?: string, signal?: AbortSignal): Promise<Announcement | null> {
  const query = new URLSearchParams();
  if (campusId) query.set('campusId', campusId);
  try { return (await getJson<Announcement | null>(`/api/v1/announcements?${query}`, signal)).data; }
  catch { return null; }
}
