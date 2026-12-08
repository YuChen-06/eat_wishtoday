import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { BootstrapResponse, Offering } from '@eat/contracts';
import { availabilityAt, drawCandidate, filterCandidates } from '@eat/decision-engine';
import { errorMessage } from '../api-client';
import { addDailyExclusion, currentExclusions } from '../offline/personal-exclusions';
import { randomUuid } from '../offline/random-uuid';
import { acceptLocal, readActiveAcceptance, type LocalAcceptance, type OfferingSnapshot, type Preferences } from '../offline/storage';
import { decisionScopeForRoute, exploreDecisionCandidates } from '../decision-scope';
import { buildDecisionReel, drawReelDelays, rerollReelDelays } from '../decision-reel';
import type { HistoryEntry } from '../ProductScreens';
import { MealSyncError } from './use-history';

type Reel = { id: number; items: Offering[]; delays: readonly number[] };
type HistoryApi = { history: HistoryEntry[]; recordAcceptedMeal: (acceptance: LocalAcceptance) => Promise<{ ratingOffering: OfferingSnapshot | null }> };
type Options = {
  bootstrap: BootstrapResponse | null;
  preferences: Preferences | null;
  offerings: Offering[];
  now: Date;
  favoriteIds: ReadonlySet<string>;
  inactiveFavoriteIds: ReadonlySet<string>;
  history: HistoryApi;
  authenticated: boolean;
  updatePreferences: (next: Preferences) => Promise<boolean>;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
  onRate: (offering: OfferingSnapshot) => void;
};

export function useDecision({ bootstrap, preferences, offerings, now, favoriteIds, inactiveFavoriteIds, history, authenticated, updatePreferences, onNotice, onError, onRate }: Options) {
  const location = useLocation(); const navigate = useNavigate();
  const [acceptance, setAcceptance] = useState<LocalAcceptance | null>(null);
  const [result, setResult] = useState<Offering | null>(null);
  const [reel, setReel] = useState<Reel | null>(null);
  const [reelIndex, setReelIndex] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [decideCanteenId, setDecideCanteenId] = useState('');
  const [decideFavoritesOnly, setDecideFavoritesOnly] = useState(false);
  const reelLocked = useRef(false);
  const reelGeneration = useRef(0);
  const [sessionId] = useState(randomUuid);
  const hydrateAcceptance = useCallback(async (schoolId: string, timezone: string, signal?: AbortSignal) => {
    const active = await readActiveAcceptance(schoolId, timezone);
    if (!signal?.aborted) setAcceptance(active);
    return active;
  }, []);
  const decisionOfferings = exploreDecisionCandidates(offerings, { canteenId: decideCanteenId, favoritesOnly: decideFavoritesOnly }, favoriteIds, inactiveFavoriteIds);
  const timezone = bootstrap?.school.timezone ?? 'Asia/Shanghai';
  function candidateFiltersAt(at: Date) {
    const exclusions = preferences && currentExclusions(preferences, timezone, at);
    return { campusId: preferences?.campusId, canteenId: decideCanteenId || undefined, excludedDishIds: exclusions?.excludedDishIds, excludedStallIds: exclusions?.excludedStallIds };
  }
  const candidates = filterCandidates(decisionOfferings, candidateFiltersAt(now));

  useEffect(() => { setSheetOpen(false); setResult(null); cancelReel(); }, [location.pathname]);
  useEffect(() => {
    const scope = decisionScopeForRoute(location.pathname, location.search);
    setDecideCanteenId(scope.canteenId);
    setDecideFavoritesOnly(scope.favoritesOnly);
  }, [location.pathname, location.search]);
  useEffect(() => {
    if (!reel || !sheetOpen) return;
    const generation = reel.id;
    let timer = 0; let index = 0;
    const advance = () => {
      if (reelGeneration.current !== generation) return;
      index++; setReelIndex(index);
      if (index === reel.items.length - 1) {
        setRolling(false); reelLocked.current = false;
        setAnnouncement(`抽中${reel.items[index]!.dishName}。`);
        return;
      }
      timer = window.setTimeout(advance, reel.delays[index]!);
    };
    timer = window.setTimeout(advance, reel.delays[0]!);
    return () => window.clearTimeout(timer);
  }, [reel, sheetOpen]);

  function cancelReel() {
    reelGeneration.current++;
    reelLocked.current = false;
    setRolling(false); setReel(null); setReelIndex(0); setAnnouncement('');
  }
  function closeSheet() { setSheetOpen(false); cancelReel(); }
  function resetScope() { setDecideCanteenId(''); setDecideFavoritesOnly(false); }
  function draw(at: Date) {
    if (reelLocked.current) return;
    const recent = history.history.slice(0, 5).map(meal => meal.offering?.dishId).filter((id): id is string => !!id);
    const evaluated = decisionOfferings.map(offering => ({ ...offering, availability: availabilityAt(offering.schedules ?? [], offering.exceptions ?? [], timezone, at, offering.enabled) }));
    const eligible = filterCandidates(evaluated, candidateFiltersAt(at));
    const next = drawCandidate(eligible, { recentDishIds: recent });
    if (!next) { onNotice('当前时段暂无符合条件的可售菜品。'); return; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || eligible.length < 2) {
      setResult(next); setReel(null); setRolling(false); setAnnouncement(`抽中${next.dishName}。`); setSheetOpen(true); onNotice(null); return;
    }
    const reroll = sheetOpen;
    const id = ++reelGeneration.current;
    reelLocked.current = true;
    setResult(next); setReelIndex(0); setAnnouncement(''); setRolling(true);
    setReel({ id, items: buildDecisionReel(eligible, next), delays: reroll ? rerollReelDelays : drawReelDelays });
    setSheetOpen(true); onNotice(null);
  }
  async function accept() {
    if (!bootstrap || !result || saving) return;
    setSaving(true); onError(null);
    try { const saved = await acceptLocal({ schoolId: bootstrap.school.id, sessionId, offering: result }); setAcceptance(saved); onNotice('已决定，吃过后记得记录这餐。'); }
    catch (failure) { onError(errorMessage(failure)); }
    finally { setSaving(false); }
  }
  async function recordMeal() {
    if (!bootstrap || !acceptance || saving) return;
    setSaving(true); onError(null);
    try {
      const { ratingOffering } = await history.recordAcceptedMeal(acceptance);
      if (ratingOffering) onRate(ratingOffering);
      setAcceptance(null); setResult(null); setSheetOpen(false);
      if (!authenticated) onNotice('已保存用餐记录，仅保存在此设备。');
      navigate('/history');
    } catch (failure) {
      if (failure instanceof MealSyncError) { setAcceptance(null); setResult(null); setSheetOpen(false); navigate('/history'); }
      onError(errorMessage(failure));
    }
    finally { setSaving(false); }
  }
  async function exclude(kind: 'dish' | 'stall', offering: Offering) {
    if (!preferences || !bootstrap) return;
    try {
      const next = addDailyExclusion(preferences, bootstrap.school.timezone, bootstrap.school.id, offering, kind);
      if (!await updatePreferences(next)) return;
    } catch (failure) { onError(errorMessage(failure)); return; }
    setSheetOpen(false); setResult(null); onNotice(kind === 'dish' ? '今天不选这道菜。' : '今天不选这个窗口。');
  }
  const shownResult = rolling && reel ? reel.items[reelIndex] : result;
  return { result, reel, reelIndex, rolling, saving, sheetOpen, announcement, acceptance, draw, cancelReel, closeSheet, accept, recordMeal, exclude, resetScope, shownResult, candidates, candidatesCount: candidates.length, decideCanteenId, setDecideCanteenId, decideFavoritesOnly, setDecideFavoritesOnly, hydrateAcceptance };
}
