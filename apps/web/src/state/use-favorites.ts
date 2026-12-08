import { useCallback, useState } from 'react';
import type { BootstrapResponse, Offering } from '@eat/contracts';
import { deleteFavorite, fetchFavorites, importFavorites, putFavorite, type Favorite } from '../api';
import { errorMessage } from '../api-client';
import { clearFavorites, readFavorites, removeFavorite, setFavorite, type OfferingSnapshot } from '../offline/storage';

type Options = {
  bootstrap: BootstrapResponse | null;
  authenticated: boolean;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
};

export function useFavorites({ bootstrap, authenticated, onNotice, onError }: Options) {
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [favoriteSnapshots, setFavoriteSnapshots] = useState<Map<string, OfferingSnapshot>>(new Map());
  const [inactiveFavoriteIds, setInactiveFavoriteIds] = useState<Set<string>>(new Set());
  const [localFavoriteIds, setLocalFavoriteIds] = useState<Set<string>>(new Set());
  const [favoritesAvailable, setFavoritesAvailable] = useState(true);
  const [favoriteSavingIds, setFavoriteSavingIds] = useState<Set<string>>(new Set());
  const [importingFavorites, setImportingFavorites] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  const hydrateLocal = useCallback(async (schoolId: string, signal?: AbortSignal) => {
    try {
      const rows = await readFavorites(schoolId);
      if (signal?.aborted) return;
      const ids = new Set(rows.map(item => item.id));
      setFavoriteIds(ids); setFavoriteSnapshots(new Map(rows.map(item => [item.id, item]))); setLocalFavoriteIds(new Set(ids));
      setFavoritesAvailable(true); setFavoriteError(null);
    } catch (failure) {
      if (signal?.aborted) return;
      setFavoritesAvailable(false); setFavoriteError(errorMessage(failure));
    }
  }, []);
  const fetchCloud = useCallback(() => fetchFavorites(), []);
  const applyCloud = useCallback((rows: Favorite[]) => {
    const ids = new Set(rows.map(item => item.offeringId));
    setFavoriteIds(ids);
    setFavoriteSnapshots(new Map(rows.map(item => [item.offeringId, item.offering])));
    setInactiveFavoriteIds(new Set(rows.filter(item => !item.active).map(item => item.offeringId)));
    setFavoritesAvailable(true); setFavoriteError(null);
  }, []);
  const applyCloudError = useCallback((failure: unknown) => { setFavoritesAvailable(false); setFavoriteError(errorMessage(failure)); }, []);

  async function toggleFavorite(value: Offering | string) {
    const offeringId = typeof value === 'string' ? value : value.id;
    if (!favoritesAvailable || favoriteSavingIds.has(offeringId) || (!authenticated && !bootstrap)) return;
    const wasFavorite = favoriteIds.has(offeringId); const previousSnapshot = favoriteSnapshots.get(offeringId); const wasInactive = inactiveFavoriteIds.has(offeringId);
    setFavoriteIds(current => { const next = new Set(current); wasFavorite ? next.delete(offeringId) : next.add(offeringId); return next; });
    setFavoriteSnapshots(current => { const next = new Map(current); if (wasFavorite) next.delete(offeringId); else if (typeof value !== 'string') next.set(offeringId, value); return next; });
    setInactiveFavoriteIds(current => { const next = new Set(current); next.delete(offeringId); return next; });
    setFavoriteSavingIds(current => new Set(current).add(offeringId)); setFavoriteError(null); onError(null);
    try {
      if (authenticated) {
        if (wasFavorite) await deleteFavorite(offeringId);
        else {
          const saved = await putFavorite(offeringId);
          setFavoriteSnapshots(current => new Map(current).set(offeringId, saved.offering));
          setInactiveFavoriteIds(current => { const next = new Set(current); if (saved.active) next.delete(offeringId); else next.add(offeringId); return next; });
        }
      } else {
        if (wasFavorite) await removeFavorite(bootstrap!.school.id, offeringId); else if (typeof value !== 'string') await setFavorite(value);
        setLocalFavoriteIds(current => { const next = new Set(current); wasFavorite ? next.delete(offeringId) : next.add(offeringId); return next; });
      }
    } catch (failure) {
      setFavoriteIds(current => { const next = new Set(current); wasFavorite ? next.add(offeringId) : next.delete(offeringId); return next; });
      setFavoriteSnapshots(current => { const next = new Map(current); if (previousSnapshot) next.set(offeringId, previousSnapshot); else next.delete(offeringId); return next; });
      setInactiveFavoriteIds(current => { const next = new Set(current); if (wasInactive) next.add(offeringId); return next; }); setFavoriteError(errorMessage(failure));
    } finally { setFavoriteSavingIds(current => { const next = new Set(current); next.delete(offeringId); return next; }); }
  }

  async function retryFavorites() {
    if (!bootstrap) return;
    setFavoriteError(null);
    try {
      if (authenticated) {
        const rows = await fetchFavorites();
        setFavoriteIds(new Set(rows.map(item => item.offeringId)));
        setFavoriteSnapshots(new Map(rows.map(item => [item.offeringId, item.offering])));
        setInactiveFavoriteIds(new Set(rows.filter(item => !item.active).map(item => item.offeringId)));
      } else {
        const rows = await readFavorites(bootstrap.school.id);
        setFavoriteIds(new Set(rows.map(item => item.id)));
        setFavoriteSnapshots(new Map(rows.map(item => [item.id, item])));
        setLocalFavoriteIds(new Set(rows.map(item => item.id)));
      }
      setFavoritesAvailable(true);
    } catch (failure) { setFavoriteError(errorMessage(failure)); }
  }

  async function importLocalFavorites() {
    if (!authenticated || !bootstrap || importingFavorites || !localFavoriteIds.size) return;
    setImportingFavorites(true); onError(null); setFavoriteError(null);
    try {
      const ids = [...localFavoriteIds];
      const result = await importFavorites(ids.map(offeringId => ({ id: offeringId, offeringId })));
      let rows;
      try { rows = await fetchFavorites(); }
      catch {
        onNotice('本地收藏已导入账号。');
        setFavoriteError('账号收藏刷新失败，本地副本仍保留；稍后可安全重试。');
        return;
      }
      setFavoriteIds(new Set(rows.map(item => item.offeringId)));
      setFavoriteSnapshots(new Map(rows.map(item => [item.offeringId, item.offering])));
      setInactiveFavoriteIds(new Set(rows.filter(item => !item.active).map(item => item.offeringId)));
      try { await clearFavorites(bootstrap.school.id); }
      catch {
        onNotice('本地收藏已导入账号。');
        setFavoriteError('账号收藏已更新，但本地副本清理失败；稍后可安全重试。');
        return;
      }
      setLocalFavoriteIds(new Set());
      onNotice(`已导入 ${result.imported} 个本地收藏${result.duplicates ? `，${result.duplicates} 个已存在` : ''}。`);
    } catch (failure) { setFavoriteError(errorMessage(failure)); }
    finally { setImportingFavorites(false); }
  }

  return { favoriteIds, favoriteSnapshots, inactiveFavoriteIds, localFavoriteIds, favoritesAvailable, favoriteSavingIds, importingFavorites, favoriteError, hydrateLocal, fetchCloud, applyCloud, applyCloudError, toggleFavorite, retryFavorites, importLocalFavorites };
}
