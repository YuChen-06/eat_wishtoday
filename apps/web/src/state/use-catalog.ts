import { useCallback, useEffect, useRef, useState } from 'react';
import type { Offering } from '@eat/contracts';
import { fetchCampusCatalog } from '../api';
import { readCatalog, storageFailureMessage, writeCatalog } from '../offline/storage';

type CatalogSource = 'network' | 'cache' | 'none';

type Options = {
  schoolId?: string;
  campusId: string;
  onNotice?: (message: string) => void;
};

const emptyOfferings: Offering[] = [];
const refreshInterval = 5 * 60_000;

export function useCatalog({ schoolId, campusId, onNotice }: Options) {
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [scope, setScope] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState('');
  const [catalogSource, setCatalogSource] = useState<CatalogSource>('none');
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [refresh, setRefresh] = useState(0);
  const loadedScope = useRef('');
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  const key = schoolId && campusId ? `${schoolId}:${campusId}` : '';

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); reload(); };
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, [reload]);

  useEffect(() => {
    if (!key || !online || catalogLoading) return;
    const update = () => { if (document.visibilityState === 'visible' && navigator.onLine) reload(); };
    const timer = window.setInterval(update, refreshInterval);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [key, online, catalogLoading, reload]);

  useEffect(() => {
    if (!schoolId || !campusId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load(schoolId: string) {
      const switchingScope = loadedScope.current !== key;
      setScope(key); setCatalogLoading(true); setCatalogError(null); setStorageError('');
      if (switchingScope) { loadedScope.current = ''; setOfferings(emptyOfferings); setCatalogSource('none'); setCachedAt(null); }
      try {
        const cached = await readCatalog(schoolId, campusId).catch((failure: unknown) => {
          if (!signal.aborted) setStorageError(storageFailureMessage(failure, '无法读取本机菜单缓存。'));
          return null;
        });
        if (signal.aborted) return;
        if (cached && switchingScope) { loadedScope.current = key; setOfferings(cached.offerings); setCachedAt(cached.cachedAt); setCatalogSource('cache'); }
        if (cached && !navigator.onLine) { setCatalogSource('cache'); return; }
        try {
          const live = await fetchCampusCatalog(campusId, signal);
          if (signal.aborted) return;
          const fromCache = live.fromCache || !navigator.onLine;
          // A cached Workbox page is never written back to IDB or labeled as network:
          // a paginated pass with changing revisions already fails in fetchCampusCatalog,
          // so a snapshot only ever comes from one complete live revision.
          if (fromCache && cached) { setCatalogSource('cache'); return; }
          const stamp = live.generatedAt;
          loadedScope.current = key;
          setOfferings(live.items); setCachedAt(stamp); setCatalogSource(fromCache ? 'cache' : 'network');
          if (!fromCache) {
            if (cached && cached.catalogRevision !== live.catalogRevision) onNotice?.('菜单已更新。');
            await writeCatalog({ schoolId, campusId, offerings: live.items, cachedAt: stamp, catalogRevision: live.catalogRevision, timezone: live.timezone, nextCursor: null })
              .catch((failure: unknown) => { if (!signal.aborted) setStorageError(storageFailureMessage(failure, '无法保存离线菜单。')); });
          }
        } catch (failure) {
          if (signal.aborted) return;
          if (!cached && loadedScope.current !== key) throw failure;
          setCatalogSource('cache');
        }
      } catch { if (!signal.aborted) setCatalogError('菜单暂时无法加载，请检查网络后重试。'); }
      finally { if (!signal.aborted) setCatalogLoading(false); }
    }
    void load(schoolId); return () => controller.abort();
  }, [schoolId, campusId, key, refresh, onNotice]);

  if (!key || scope !== key) return { offerings: emptyOfferings, catalogLoading: !!key, catalogError: null, catalogSource: 'none' as const, cachedAt: null, online, reload, storageError: '' };
  return { offerings, catalogLoading: catalogLoading && catalogSource === 'none', catalogError, catalogSource, cachedAt, online, reload, storageError };
}
