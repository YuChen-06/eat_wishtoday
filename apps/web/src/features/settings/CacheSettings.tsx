import { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, RefreshCw } from 'lucide-react';
import { formatMealMoment } from '../../school-time';
import { clearPublicCaches, formatBytes, readStorageSummary, type StorageSummary } from './cache-management';
import { requestPersistentStorage } from '../../offline/storage';
import { SettingsRow } from './SettingsRow';

type Message = { kind: 'info' | 'note' | 'error'; text: string };

export function CacheSettings({ schoolId, timezone, cachedAt, catalogLoading, onRefresh }: {
  schoolId?: string;
  timezone: string;
  cachedAt: string | null;
  catalogLoading: boolean;
  onRefresh: () => void;
}) {
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [persistDenied, setPersistDenied] = useState(false);
  const refreshSummary = useCallback(async () => setSummary(await readStorageSummary()), []);

  useEffect(() => { void refreshSummary(); }, [refreshSummary]);

  async function clearCache() {
    if (!schoolId || busy) return;
    setBusy(true); setMessage(null);
    try {
      await clearPublicCaches(schoolId);
      await refreshSummary();
      onRefresh();
      setMessage({ kind: 'info', text: '缓存已清理。' });
    } catch { setMessage({ kind: 'error', text: '无法清理缓存，请稍后重试。' }); }
    finally { setBusy(false); }
  }

  async function persistStorage() {
    if (busy || persistDenied) return;
    setBusy(true); setMessage(null);
    try {
      const granted = await requestPersistentStorage();
      await refreshSummary();
      if (granted) setMessage({ kind: 'info', text: '已开启存储保护。' });
      else {
        setPersistDenied(true);
        setMessage({ kind: 'note', text: '浏览器暂未开启存储保护，数据仍会保留到系统需要空间。' });
      }
    } catch { setMessage({ kind: 'error', text: '无法开启存储保护，请检查浏览器存储设置。' }); }
    finally { setBusy(false); }
  }

  const persistValue = summary === null ? '…' : summary.persisted === null ? '浏览器不支持' : summary.persisted ? '已开启' : '标准存储';
  const usage = summary?.usage ?? null;
  const updated = cachedAt && Number.isFinite(Date.parse(cachedAt)) ? `更新于 ${formatMealMoment(cachedAt, timezone)}` : '尚未更新';
  const note = [updated, usage === null ? '' : `本机存储约 ${formatBytes(usage)}`].filter(Boolean).join(' · ');
  const messageClass = message?.kind === 'note' ? 'settings-note' : message?.kind === 'error' ? 'error-banner settings-status' : 'notice settings-status';

  return <>
    <div className="settings-group">
      <SettingsRow icon={<RefreshCw size={20}/>} label="更新菜单" value={catalogLoading ? '更新中' : undefined} disabled={!schoolId || catalogLoading} onClick={onRefresh}/>
      <SettingsRow icon={<Database size={20}/>} label="清理缓存" disabled={!schoolId || busy} onClick={() => void clearCache()}/>
      <SettingsRow icon={<HardDrive size={20}/>} label="存储保护" value={persistValue} disabled={!summary || summary.persisted === null || summary.persisted || persistDenied || busy} onClick={() => void persistStorage()}/>
    </div>
    {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={messageClass}>{message.text}</p>}
    <p className="settings-note">{note}</p>
  </>;
}
