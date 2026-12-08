import { useEffect } from 'react';
import { localDateAt } from '@eat/decision-engine';
import { fetchBootstrap } from '../api';
import { errorMessage } from '../api-client';
import { isProfileForSchool, readAccount, type Profile } from '../auth';
import { readBootstrap, readPreferences, writeBootstrap, type Preferences } from '../offline/storage';
import { useFavorites } from './use-favorites';
import { useHistory } from './use-history';
import { useDecision } from './use-decision';
import { useIdentity } from './use-identity';

type Options = {
  identity: ReturnType<typeof useIdentity>;
  favorites: ReturnType<typeof useFavorites>;
  history: ReturnType<typeof useHistory>;
  decision: ReturnType<typeof useDecision>;
};

export function useStartup({ identity, favorites, history, decision }: Options) {
  useEffect(() => {
    const controller = new AbortController(); let cancelled = false;
    async function start() {
      identity.begin();
      const accountResult = readAccount(controller.signal).catch(() => undefined);
      try {
        let data = await readBootstrap();
        try { const live = await fetchBootstrap(controller.signal); data = live.data; if (!live.fromCache) await writeBootstrap(live.data); }
        catch (failure) { if (controller.signal.aborted) return; if (!data) throw failure; }
        if (!data) throw new Error('没有可用菜单，请联网后重试');
        const saved = await readPreferences(data.school.id);
        const preferredCampus = saved?.campusId;
        const validCampus = data.campuses.some(campus => campus.id === preferredCampus);
        const preferences: Preferences = { campusId: validCampus ? preferredCampus! : data.campuses[0]?.id ?? '', excludedDishIds: saved?.excludedDishIds ?? [], excludedStallIds: saved?.excludedStallIds ?? [], exclusionLocalDate: saved?.exclusionLocalDate };
        const today = localDateAt(data.school.timezone, new Date());
        if (preferences.exclusionLocalDate !== today) { preferences.excludedDishIds = []; preferences.excludedStallIds = []; preferences.exclusionLocalDate = today; }
        await Promise.all([
          history.hydrateLocal(data.school.id, null, controller.signal),
          decision.hydrateAcceptance(data.school.id, data.school.timezone, controller.signal),
          favorites.hydrateLocal(data.school.id, controller.signal),
        ]);
        if (cancelled) return;
        identity.applyCatalog(data, preferences);
        const loaded = await accountResult;
        if (cancelled) return;
        let account: Profile | null = null; let accountFailure: string | null = null; let authFailed: string | null = null;
        if (loaded === undefined) authFailed = '暂时无法读取会话，账号同步暂不可用。';
        else if (loaded && !isProfileForSchool(loaded, data.school.id)) accountFailure = '当前账号不属于此学校。';
        else if (loaded) account = data.campuses.some(campus => campus.id === loaded.defaultCampusId) ? loaded : { ...loaded, defaultCampusId: null };
        identity.applyAccount({ account, accountFailure, authFailed });
        if (account) {
          const [favoritesResult, historyResult, localMeals] = await Promise.allSettled([
            favorites.fetchCloud(),
            history.fetchCloud(controller.signal),
            history.hydrateLocal(data.school.id, account.id, controller.signal),
          ]);
          if (cancelled) return;
          if (favoritesResult.status === 'fulfilled') favorites.applyCloud(favoritesResult.value); else favorites.applyCloudError(favoritesResult.reason);
          if (localMeals.status === 'rejected') history.applyCloudError(localMeals.reason);
          else if (historyResult.status === 'fulfilled') history.applyCloud(localMeals.value, account.id, historyResult.value);
          else history.applyCloudError(historyResult.reason);
        }
      } catch (failure) { if (!cancelled) identity.setError(errorMessage(failure)); }
      finally { if (!cancelled) identity.setLoading(false); }
    }
    void start(); return () => { cancelled = true; controller.abort(); };
  }, [identity.identityRetry]);
}
