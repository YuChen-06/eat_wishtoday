import { useCallback, useRef, useState } from 'react';
import type { BootstrapResponse } from '@eat/contracts';
import { errorMessage } from '../api-client';
import { updateDefaultCampus } from '../api';
import { currentExclusions } from '../offline/personal-exclusions';
import { writePreferences, type Preferences } from '../offline/storage';
import type { Profile } from '../auth';

type LoadedIdentity = {
  account: Profile | null;
  accountFailure: string | null;
  authFailed: string | null;
};

export function useIdentity() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [authFailure, setAuthFailure] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [adminAccess, setAdminAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [identityRetry, setIdentityRetry] = useState(0);
  const authFailureRef = useRef<string | null>(null);
  const campusChanged = useRef(false);
  const retryIdentity = useCallback(() => setIdentityRetry(value => value + 1), []);
  const retryIdentityIfFailing = useCallback(() => { if (authFailureRef.current) setIdentityRetry(value => value + 1); }, []);
  const begin = useCallback(() => { setLoading(true); setError(null); setAuthFailure(null); authFailureRef.current = null; }, []);
  const applyCatalog = useCallback((data: BootstrapResponse, next: Preferences) => {
    setBootstrap(data); setPreferences(next); setLoading(false);
  }, []);
  const applyAccount = useCallback(({ account, accountFailure, authFailed }: LoadedIdentity) => {
    setAccountError(accountFailure); setAuthFailure(authFailed); authFailureRef.current = authFailed;
    setAccountId(account?.id ?? null); setAuthenticated(Boolean(account)); setAdminAccess(Boolean(account?.adminAccess));
    const defaultCampusId = account?.defaultCampusId;
    if (defaultCampusId) {
      setPreferences(current => current && !campusChanged.current ? { ...current, campusId: defaultCampusId } : current);
    }
  }, []);
  const updatePreferences = useCallback(async (next: Preferences) => {
    if (!bootstrap) return false;
    try { const current = currentExclusions(next, bootstrap.school.timezone); await writePreferences(bootstrap.school.id, current, bootstrap.school.timezone); setPreferences(current); return true; }
    catch (failure) { setError(errorMessage(failure)); return false; }
  }, [bootstrap]);
  async function changeCampus(campusId: string) {
    if (!bootstrap || !preferences) return;
    campusChanged.current = true;
    if (!await updatePreferences({ ...preferences, campusId })) return;
    if (!authenticated) return;
    try { await updateDefaultCampus(campusId || null); }
    catch (failure) { setError(errorMessage(failure)); }
  }
  return { bootstrap, preferences, authenticated, accountId, authFailure, accountError, adminAccess, loading, error, setError, setLoading, identityRetry, retryIdentity, retryIdentityIfFailing, begin, applyCatalog, applyAccount, updatePreferences, changeCampus };
}
