import { useCallback, useEffect, useState } from 'react';
import { changeLocalMeal, clearLocalHistory, isLocalHistoryMeal, isQuotaExceededError, readHistory, recordLocalMeal, recordManualLocalMeal, type LocalAcceptance, type ManualMealSnapshot } from '../offline/storage';
import { localHistoryEntry, type HistoryEntry } from '../ProductScreens';
import type { ManualMealEntry } from '../ManualMealDialog';

export function useHistory(schoolId: string | undefined, onNotice: (message: string) => void) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  const read = useCallback(async (school: string) => (await readHistory(school))
    .filter(meal => isLocalHistoryMeal(meal, school)).map(localHistoryEntry), []);

  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    setHistoryLoading(true); setHistoryError(false);
    void read(schoolId).then(items => { if (active) setHistory(items); })
      .catch(() => { if (active) setHistoryError(true); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [schoolId, retry, read]);

  function saveEntry(entry: HistoryEntry) {
    setHistory(current => [entry, ...current.filter(meal => meal.id !== entry.id)].sort((first, second) => second.occurredAt.localeCompare(first.occurredAt)));
  }

  // Quota errors cannot be fixed automatically. Tell the user what frees space
  // (clearing local history in Settings) while the caller still sees a failure.
  function reportStorageFull(failure: unknown) {
    if (isQuotaExceededError(failure)) onNotice('本机存储空间不足，请清理浏览器数据后重试。');
  }

  async function saveManualMeal(entry: ManualMealEntry, editing?: HistoryEntry) {
    if (!schoolId) throw new Error('Missing school');
    const snapshot = entry.offering ?? { schoolId, offering: null, label: entry.label, price: entry.price, currency: entry.currency } satisfies ManualMealSnapshot;
    try {
      if (editing) {
        await changeLocalMeal(schoolId, editing.id, { occurredAt: entry.occurredAt, snapshot });
        saveEntry({ ...entry, id: editing.id });
      } else {
        const saved = await recordManualLocalMeal({ id: entry.id, schoolId, occurredAt: entry.occurredAt, snapshot });
        saveEntry(localHistoryEntry(saved));
      }
    } catch (failure) {
      reportStorageFull(failure);
      throw failure;
    }
    onNotice(editing ? '用餐记录已更新。' : '用餐记录已保存。');
  }

  async function deleteMeal(entry: HistoryEntry) {
    if (!schoolId) return;
    await changeLocalMeal(schoolId, entry.id);
    setHistory(current => current.filter(meal => meal.id !== entry.id));
    onNotice('用餐记录已删除。');
  }

  async function clearHistory() {
    if (!schoolId) return;
    await clearLocalHistory(schoolId);
    setHistory([]);
    onNotice('本机用餐记录已清除。');
  }

  async function recordAcceptedMeal(acceptance: LocalAcceptance) {
    if (!schoolId) throw new Error('Missing school');
    try {
      const saved = await recordLocalMeal({ schoolId, acceptanceId: acceptance.id, offering: acceptance.offering, occurredAt: new Date().toISOString() });
      saveEntry(localHistoryEntry(saved));
    } catch (failure) {
      reportStorageFull(failure);
      throw failure;
    }
  }

  return { history, historyError, historyLoading, retryHistory: () => setRetry(value => value + 1), saveManualMeal, deleteMeal, clearHistory, recordAcceptedMeal };
}
