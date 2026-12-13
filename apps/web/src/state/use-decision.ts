import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { BootstrapResponse, Offering } from '@eat/contracts';
import { availabilityAt, drawCandidate, filterCandidates } from '@eat/decision-engine';
import { addDailyExclusion, currentExclusions } from '../offline/personal-exclusions';
import { randomUuid } from '../offline/random-uuid';
import { acceptLocal, readActiveAcceptance, storageFailureMessage, type LocalAcceptance, type Preferences } from '../offline/storage';
import { decisionCanteenForRoute } from '../decision-scope';
import { buildDecisionReel, drawReelDelays, rerollReelDelays } from '../decision-reel';
import type { HistoryEntry } from '../ProductScreens';

type Reel = { id: number; items: Offering[]; delays: readonly number[] };
type HistoryApi = { history: HistoryEntry[]; recordAcceptedMeal: (acceptance: LocalAcceptance) => Promise<void> };
type Options = {
  bootstrap: BootstrapResponse | null;
  preferences: Preferences | null;
  offerings: Offering[];
  now: Date;
  history: HistoryApi;
  updatePreferences: (next: Preferences) => Promise<boolean>;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
};

export function useDecision({ bootstrap, preferences, offerings, now, history, updatePreferences, onNotice, onError }: Options) {
  const location = useLocation(); const navigate = useNavigate();
  const [acceptance, setAcceptance] = useState<LocalAcceptance | null>(null);
  const [result, setResult] = useState<Offering | null>(null);
  const [reel, setReel] = useState<Reel | null>(null);
  const [reelIndex, setReelIndex] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [requestedCanteenId, setDecideCanteenId] = useState('');
  const decideCanteenId = requestedCanteenId && offerings.some(offering => offering.canteenId === requestedCanteenId) ? requestedCanteenId : '';
  const reelLocked = useRef(false);
  const reelGeneration = useRef(0);
  const [sessionId] = useState(randomUuid);
  const schoolId = bootstrap?.school.id;
  const timezone = bootstrap?.school.timezone ?? 'Asia/Shanghai';
  const clearAcceptance = useCallback(() => setAcceptance(null), []);
  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    void readActiveAcceptance(schoolId, timezone).then(saved => { if (active) setAcceptance(saved); })
      .catch((failure: unknown) => { if (active) onError(storageFailureMessage(failure, '无法读取本机的待记录决定。')); });
    return () => { active = false; };
  }, [schoolId, timezone, onError]);
  function candidatesAt(at: Date, evaluated: Offering[]) {
    const exclusions = preferences && currentExclusions(preferences, timezone, at);
    return filterCandidates(evaluated, { schoolId, campusId: preferences?.campusId, canteenId: decideCanteenId || undefined, excludedDishIds: exclusions?.excludedDishIds, excludedStallIds: exclusions?.excludedStallIds });
  }
  function evaluateAt(offering: Offering, at: Date): Offering {
    return { ...offering, availability: availabilityAt(offering.schedules ?? [], offering.exceptions ?? [], timezone, at, offering.enabled) };
  }
  const candidates = candidatesAt(now, offerings);

  useEffect(() => { setSheetOpen(false); setResult(null); cancelReel(); }, [location.pathname]);
  useEffect(() => {
    setDecideCanteenId(decisionCanteenForRoute(location.pathname, location.search));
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
  function draw(at: Date) {
    if (reelLocked.current) return;
    const recent = history.history.slice(0, 5).map(meal => meal.offering?.dishId).filter((id): id is string => !!id);
    const evaluated = offerings.map(offering => evaluateAt(offering, at));
    const eligible = candidatesAt(at, evaluated);
    const next = drawCandidate(eligible, { recentDishIds: recent });
    if (!next) { onNotice('暂无可抽选的菜品，请查看菜单或稍后重试。'); return; }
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
    if (!bootstrap || !result || rolling || saving) return;
    const at = new Date();
    const latest = offerings.find(offering => offering.id === result.id);
    const [eligible] = latest ? candidatesAt(at, [evaluateAt(latest, at)]) : [];
    if (!eligible) { onError('这道菜当前不可选，请再抽一次或查看菜单。'); return; }
    setSaving(true); onError(null);
    try { const saved = await acceptLocal({ schoolId: bootstrap.school.id, sessionId, offering: eligible }); setResult(eligible); setAcceptance(saved); onNotice('已决定，吃过后记得记录这餐。'); }
    catch (failure) { onError(storageFailureMessage(failure, '无法保存决定，请检查本机存储后重试。')); }
    finally { setSaving(false); }
  }
  async function recordMeal() {
    if (!bootstrap || !acceptance || saving) return;
    setSaving(true); onError(null);
    try {
      await history.recordAcceptedMeal(acceptance);
      setAcceptance(null); setResult(null); setSheetOpen(false);
      onNotice('用餐记录已保存。');
      navigate('/history');
    } catch (failure) { onError(storageFailureMessage(failure, '无法保存用餐记录，请检查本机存储后重试。')); }
    finally { setSaving(false); }
  }
  async function exclude(kind: 'dish' | 'stall', offering: Offering) {
    if (!preferences || !bootstrap) return;
    try {
      const next = addDailyExclusion(preferences, bootstrap.school.timezone, bootstrap.school.id, offering, kind);
      if (!await updatePreferences(next)) { onError('无法保存今日排除，请检查本机存储后重试。'); return; }
    } catch (failure) { onError(storageFailureMessage(failure, '无法保存今日排除，请重试。')); return; }
    onError(null); setSheetOpen(false); setResult(null); onNotice(kind === 'dish' ? '今天不选这道菜。' : '今天不选这个窗口。');
  }
  const shownResult = rolling && reel ? reel.items[reelIndex] : result;
  return { result, rolling, saving, sheetOpen, announcement, acceptance, draw, closeSheet, accept, recordMeal, exclude, shownResult, candidatesCount: candidates.length, decideCanteenId, setDecideCanteenId, clearAcceptance };
}
