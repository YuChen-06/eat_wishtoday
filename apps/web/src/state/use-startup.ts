import { useEffect, useState } from 'react';
import type { BootstrapResponse } from '@eat/contracts';
import { fetchBootstrap } from '../api';
import { currentExclusions } from '../offline/personal-exclusions';
import { readBootstrap, readPreferences, writeBootstrap, writePreferences, type Preferences } from '../offline/storage';

const defaults = (bootstrap: BootstrapResponse): Preferences => ({ campusId: bootstrap.campuses[0]?.id ?? '', excludedDishIds: [], excludedStallIds: [] });

export function useStartup() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true); setError(''); setStorageError('');
      let storageFailed = false;
      const cached = readBootstrap().catch(() => { storageFailed = true; return null; });
      try {
        const live = await fetchBootstrap(signal).catch(() => null);
        if (signal.aborted) return;
        const data = live?.data ?? await cached;
        if (!data) { if (!signal.aborted) setError('暂时无法加载校区，请检查网络后重试。'); return; }
        if (live && !live.fromCache) await writeBootstrap(data).catch(() => { storageFailed = true; });
        const saved = await readPreferences(data.school.id).catch(() => { storageFailed = true; return null; });
        if (signal.aborted) return;
        const next = saved && data.campuses.some(campus => campus.id === saved.campusId) ? saved : { ...defaults(data), ...saved, campusId: defaults(data).campusId };
        setBootstrap(data); setPreferences(currentExclusions(next, data.school.timezone));
        if (storageFailed) setStorageError('本机存储暂不可用，菜单仍可浏览。');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  async function updatePreferences(next: Preferences) {
    if (!bootstrap) return false;
    const current = currentExclusions(next, bootstrap.school.timezone);
    try {
      await writePreferences(bootstrap.school.id, current, bootstrap.school.timezone);
      setPreferences(current); setStorageError('');
      return true;
    } catch {
      setStorageError('无法保存用餐偏好，请检查本机存储后重试。');
      return false;
    }
  }

  return { bootstrap, preferences, loading, error, storageError, updatePreferences, reload: () => setRetry(value => value + 1), resetPreferences: () => bootstrap ? updatePreferences(defaults(bootstrap)) : Promise.resolve(false) };
}
