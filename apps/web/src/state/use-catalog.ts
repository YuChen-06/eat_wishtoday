import { useCallback, useEffect, useRef, useState } from 'react';
import type { Offering } from '@eat/contracts';
import { fetchCampusCatalog } from '../api';
import { errorMessage } from '../api-client';
import { readCatalog, writeCatalog } from '../offline/storage';

type CatalogSource = 'network' | 'cache' | 'none';

type Options = {
  schoolId?: string;
  campusId: string;
  onNotice: (message: string | null) => void;
  onReconnect?: () => void;
};

const emptyOfferings: Offering[] = [];
const refreshInterval = 5 * 60_000;

export function useCatalog({ schoolId, campusId, onNotice, onReconnect }: Options) {
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [scope, setScope] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSource, setCatalogSource] = useState<CatalogSource>('none');
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [refresh, setRefresh] = useState(0);
  const loadedScope = useRef('');
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  const key = schoolId && campusId ? `${schoolId}:${campusId}` : '';

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); reload(); if (navigator.onLine) onReconnect?.(); };
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, [onReconnect, reload]);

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
      setScope(key); setCatalogLoading(true); setCatalogError(null);
      if (switchingScope) { loadedScope.current = ''; setOfferings(emptyOfferings); setCatalogSource('none'); setCachedAt(null); }
      try {
        const cached = await readCatalog(schoolId, campusId);
        if (signal.aborted) return;
        if (cached && switchingScope) { loadedScope.current = key; setOfferings(cached.offerings); setCachedAt(cached.cachedAt); setCatalogSource('cache'); }
        if (cached && !navigator.onLine) { setCatalogSource('cache'); return; }
        try {
          const live = await fetchCampusCatalog(campusId, signal);
          if (signal.aborted) return;
          const fromCache = live.fromCache || !navigator.onLine;
          if (fromCache && cached) { setCatalogSource('cache'); return; }
          const stamp = live.generatedAt;
          if (!fromCache) await writeCatalog({ schoolId, campusId, offerings: live.items, cachedAt: stamp, catalogRevision: live.catalogRevision, timezone: live.timezone, nextCursor: null });
          if (signal.aborted) return;
          loadedScope.current = key;
          setOfferings(live.items); setCachedAt(stamp); setCatalogSource(fromCache ? 'cache' : 'network');
          if (!fromCache && cached && cached.catalogRevision !== live.catalogRevision) onNotice('菜单已更新。');
        } catch (failure) {
          if (signal.aborted) return;
          if (!cached) throw failure;
          setCatalogSource('cache');
        }
      } catch (failure) { if (!signal.aborted) setCatalogError(errorMessage(failure)); }
      finally { if (!signal.aborted) setCatalogLoading(false); }
    }
    void load(schoolId); return () => controller.abort();
  }, [schoolId, campusId, key, refresh, onNotice]);

  if (scope !== key) return { offerings: emptyOfferings, catalogLoading: !!key, catalogError: null, catalogSource: 'none' as const, cachedAt: null, online, reload, refresh };
  return { offerings, catalogLoading: catalogLoading && catalogSource === 'none', catalogError, catalogSource, cachedAt, online, reload, refresh };
}
