import { useState } from 'react';
import type { Offering } from '@eat/contracts';
import type { Preferences } from './offline/storage';
import { clearDailyExclusions, currentExclusions, removeDailyExclusion } from './offline/personal-exclusions';

export function DailyExclusions({ offerings, preferences, timezone, onChange }: {
  offerings: Offering[]; preferences: Preferences; timezone: string;
  onChange: (next: Preferences) => Promise<boolean>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = currentExclusions(preferences, timezone);
  const items = [
    ...active.excludedDishIds.map(id => ({ id, kind: 'dish' as const, label: offerings.find(item => item.dishId === id)?.dishName ?? '未在当前菜单中的菜品' })),
    ...active.excludedStallIds.map(id => ({ id, kind: 'stall' as const, label: offerings.find(item => item.stallId === id)?.stallName ?? '未在当前菜单中的窗口' })),
  ];
  if (!items.length) return null;
  async function save(next: Preferences) {
    if (saving) return;
    setSaving(true); setError(null);
    try { if (!await onChange(next)) setError('排除设置未保存，请重试。'); }
    catch { setError('排除设置未保存，请重试。'); }
    finally { setSaving(false); }
  }
  return <section aria-labelledby="daily-exclusions-title" className="daily-exclusions">
    <h2 id="daily-exclusions-title">今天不选</h2>
    <p className="secondary">仅在此设备生效，明天自动恢复。</p>
    <ul>{items.map(item => <li key={`${item.kind}:${item.id}`}>
      <span>{item.label} · {item.kind === 'dish' ? '菜品' : '窗口'}</span>
      <button type="button" className="text-button" disabled={saving} aria-label={`恢复选择${item.label}`} onClick={() => void save(removeDailyExclusion(preferences, timezone, item.kind, item.id))}>恢复选择</button>
    </li>)}</ul>
    <button type="button" className="text-button" disabled={saving} onClick={() => void save(clearDailyExclusions(preferences, timezone))}>清除今日排除</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
