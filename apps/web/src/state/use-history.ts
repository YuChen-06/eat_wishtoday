import { useCallback, useState } from 'react';
import type { BootstrapResponse, MealLogPage } from '@eat/contracts';
import { createManualMeal, deleteMealLog, importMealLogs, listMealLogs, updateMealLog, type ManualMealInput, type MealLog } from '../api';
import { errorMessage } from '../api-client';
import { pendingLocalMeals, visibleLocalMeals } from '../display-semantics';
import { markLocalMealPending, markLocalMealSynced, readHistory, recordLocalMeal, recordManualLocalMeal, toOfferingSnapshot, type LocalAcceptance, type LocalMeal, type ManualMealSnapshot, type OfferingSnapshot } from '../offline/storage';
import { localHistoryEntry, type HistoryEntry } from '../ProductScreens';
import type { ManualMealEntry } from '../ManualMealDialog';

function localHistory(meals: LocalMeal[], userId: string | null): HistoryEntry[] {
  return visibleLocalMeals(meals, userId).map(localHistoryEntry);
}
function cloudHistory(items: MealLog[]): HistoryEntry[] {
  return items.map(item => ({ id:item.id, occurredAt:item.occurredAt, label:item.snapshot.label, price:item.snapshot.price, currency:item.snapshot.currency, offering:item.snapshot.offering ? toOfferingSnapshot(item.snapshot.offering) : null, source:'cloud', recordSource:item.source, revision:item.revision }));
}
export class MealSyncError extends Error {
  readonly recordedLocally = true;
  constructor(message: string) { super(message); this.name = 'MealSyncError'; }
}

type Options = {
  bootstrap: BootstrapResponse | null;
  authenticated: boolean;
  accountId: string | null;
  onNotice: (message: string | null) => void;
  onRate: (offering: OfferingSnapshot) => void;
  onDetailRefetch: () => void;
};

export function useHistory({ bootstrap, authenticated, accountId, onNotice, onRate, onDetailRefetch }: Options) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyCloudLoaded, setHistoryCloudLoaded] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);

  const hydrateLocal = useCallback(async (schoolId: string, userId: string | null, signal?: AbortSignal) => {
    const meals = await readHistory(schoolId);
    if (!signal?.aborted) {
      setHistoryCloudLoaded(false); setHistoryError(null); setHistory(localHistory(meals, userId)); setHistoryCursor(null);
    }
    return meals;
  }, []);
  const fetchCloud = useCallback((signal?: AbortSignal) => listMealLogs(undefined, signal), []);
  const applyCloud = useCallback((localMeals: LocalMeal[], userId: string, page: MealLogPage) => {
    const pending = pendingLocalMeals(localMeals, userId).map(localHistoryEntry);
    const cloud = cloudHistory(page.items); const cloudIds = new Set(cloud.map(meal => meal.id));
    setHistory([...pending.filter(meal => !cloudIds.has(meal.id)), ...cloud]); setHistoryCursor(page.nextCursor); setHistoryCloudLoaded(true); setHistoryError(null);
  }, []);
  const applyCloudError = useCallback((failure: unknown) => { setHistoryCloudLoaded(false); setHistoryError(errorMessage(failure)); }, []);

  async function loadHistory(cursor?: string) {
    if (!bootstrap || !authenticated || historyLoading) return;
    setHistoryLoading(true); setHistoryError(null);
    try {
      const page = await listMealLogs(cursor);
      const cloud = cloudHistory(page.items);
      if (cursor) setHistory(current => [...current, ...cloud]);
      else {
        const pending = pendingLocalMeals(await readHistory(bootstrap.school.id), accountId);
        const cloudIds = new Set(cloud.map(meal => meal.id));
        setHistory([...pending.filter(meal => !cloudIds.has(meal.id)).map(localHistoryEntry), ...cloud]);
      }
      setHistoryCursor(page.nextCursor); setHistoryCloudLoaded(true);
    } catch (failure) {
      if (!cursor) { setHistoryCloudLoaded(false); setHistoryCursor(null); }
      setHistoryError(errorMessage(failure));
    }
    finally { setHistoryLoading(false); }
  }

  async function saveManualMeal(entry: ManualMealEntry, input: ManualMealInput) {
    if (!bootstrap) throw new Error('校园信息尚未准备好，请重试');
    const snapshot = entry.offering ? toOfferingSnapshot(entry.offering) : { schoolId:bootstrap.school.id,offering:null,label:entry.label,price:entry.price,currency:entry.currency } satisfies ManualMealSnapshot;
    if (!authenticated) {
      await recordManualLocalMeal({ id:entry.id,schoolId:bootstrap.school.id,occurredAt:entry.occurredAt,snapshot,syncStatus:'local' });
      setHistory(localHistory(await readHistory(bootstrap.school.id), null));
      if (entry.offering) onDetailRefetch();
      onNotice('已保存用餐记录，仅保存在此设备。');
      return;
    }
    if (!accountId) throw new Error('暂时无法保存到账号历史');
    await recordManualLocalMeal({ id:entry.id,schoolId:bootstrap.school.id,occurredAt:entry.occurredAt,snapshot,syncStatus:'pending',ownerUserId:accountId });
    let saved: MealLog;
    try { saved = await createManualMeal(entry.id, input); }
    catch (failure) { setHistory(localHistory(await readHistory(bootstrap.school.id), accountId)); throw failure; }
    await markLocalMealSynced(bootstrap.school.id, entry.id);
    setHistory(current => [...cloudHistory([saved]), ...current.filter(meal => meal.id !== entry.id)]);
    await loadHistory();
    if (entry.offering) onDetailRefetch();
    if (entry.offering) onRate(toOfferingSnapshot(entry.offering));
    else onNotice('用餐记录已保存到账号历史。');
  }

  async function retryManualMeal(entry: HistoryEntry) {
    if (!bootstrap || !authenticated || !accountId || !entry.pending) return;
    const pending = (await readHistory(bootstrap.school.id)).find(meal => meal.id === entry.id && meal.ownerUserId === accountId && meal.syncStatus === 'pending');
    if (!pending) throw new Error('此待同步记录不属于当前账号。');
    if (pending.source === 'manual') {
      const input: ManualMealInput = { occurredAt:entry.occurredAt,...(entry.offering?{offeringId:entry.offering.id}:{label:entry.label,...(entry.price?{price:entry.price}:{}),currency:entry.currency}) };
      const saved = await createManualMeal(entry.id, input);
      await markLocalMealSynced(bootstrap.school.id, entry.id);
      setHistory(current => current.map(meal => meal.id === entry.id ? cloudHistory([saved])[0]! : meal));
    } else {
      await importMealLogs([{ id: pending.id, occurredAt: pending.occurredAt, snapshot: pending.snapshot as OfferingSnapshot }]);
      await markLocalMealSynced(bootstrap.school.id, entry.id);
      setHistory(current => current.map(meal => meal.id === entry.id ? { ...meal, pending:false, source:'cloud' } : meal));
    }
    await loadHistory();
    onNotice('用餐记录已同步到账号。');
  }

  async function correctHistoryMeal(entry: HistoryEntry, change: { occurredAt?: string; offeringId?: string }) {
    const meal = await updateMealLog(entry.id, entry.revision!, change);
    const updated = cloudHistory([meal])[0]!;
    setHistory(current => current.map(item => item.id === entry.id ? updated : item).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))); onNotice('用餐记录已更新。');
  }

  async function deleteHistoryMeal(entry: HistoryEntry) {
    await deleteMealLog(entry.id, entry.revision!);
    setHistory(current => current.filter(item => item.id !== entry.id)); onNotice('用餐记录已删除。');
  }

  async function recordAcceptedMeal(acceptance: LocalAcceptance): Promise<{ ratingOffering: OfferingSnapshot | null }> {
    if (!bootstrap) throw new Error('校园信息尚未准备好，请重试');
    const saved = await recordLocalMeal({ schoolId: bootstrap.school.id, acceptanceId: acceptance.id, offering: acceptance.offering, occurredAt: new Date().toISOString(), ...(authenticated && accountId ? { ownerUserId: accountId } : {}) });
    setHistory(current => [localHistoryEntry(saved), ...current.filter(meal => meal.id !== saved.id)]);
    if (authenticated) {
      try { await importMealLogs([{ id: saved.id, occurredAt: saved.occurredAt, snapshot: saved.snapshot }]); }
      catch (failure) {
        await markLocalMealPending(bootstrap.school.id, saved.id);
        setHistory(current => [localHistoryEntry({ ...saved, syncStatus: 'pending' }), ...current.filter(meal => meal.id !== saved.id)]);
        throw new MealSyncError(`本机已记录，云端同步失败：${errorMessage(failure)}；可在历史页重试保存`);
      }
      setHistory(current => [{ ...localHistoryEntry(saved), source:'cloud' }, ...current.filter(meal => meal.id !== saved.id)]);
      await loadHistory();
      return { ratingOffering: acceptance.offering };
    }
    setHistory(localHistory(await readHistory(bootstrap.school.id), null));
    return { ratingOffering: null };
  }

  return { history, historyCloudLoaded, historyLoading, historyError, historyCursor, hydrateLocal, fetchCloud, applyCloud, applyCloudError, loadHistory, saveManualMeal, retryManualMeal, correctHistoryMeal, deleteHistoryMeal, recordAcceptedMeal };
}
