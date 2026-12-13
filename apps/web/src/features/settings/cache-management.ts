import { clearCatalogCache } from '../../offline/storage';
import { formatMealMoment } from '../../school-time';

/** Only the app's own rebuildable public caches; personal stores and preferences stay untouched. */
export const PUBLIC_CACHE_NAMES = ['eat-public-catalog-v1', 'eat-public-images-v1'] as const;

export type StorageSummary = { usage: number | null; quota: number | null; persisted: boolean | null };

export async function clearPublicCaches(schoolId: string): Promise<void> {
  if (typeof caches !== 'undefined' && typeof caches.delete === 'function') {
    // A missing cache resolves false and is already clean. A rejected delete is a real failure.
    await Promise.all(PUBLIC_CACHE_NAMES.map(name => caches.delete(name)));
  }
  await clearCatalogCache(schoolId);
}

export async function readStorageSummary(): Promise<StorageSummary> {
  let usage: number | null = null;
  let quota: number | null = null;
  let persisted: boolean | null = null;
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (typeof estimate?.usage === 'number') usage = estimate.usage;
    if (typeof estimate?.quota === 'number') quota = estimate.quota;
  } catch { /* Storage estimates are optional browser information. */ }
  try { persisted = (await navigator.storage?.persisted?.()) ?? null; } catch { /* Optional capability. */ }
  return { usage, quota, persisted };
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  try { return (await navigator.storage?.persist?.()) ?? null; } catch { return null; }
}

export function formatBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++; }
  return `${unit === 0 || amount >= 10 || Number.isInteger(amount) ? Math.round(amount) : amount.toFixed(1)} ${units[unit]}`;
}

export function cachedAtLabel(cachedAt: string | null, timezone: string): string {
  if (!cachedAt || !Number.isFinite(Date.parse(cachedAt))) return '尚未缓存菜单';
  return `菜单缓存于 ${formatMealMoment(cachedAt, timezone)}`;
}
