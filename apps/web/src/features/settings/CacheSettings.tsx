import { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, RefreshCw } from 'lucide-react';
import { cachedAtLabel, clearPublicCaches, formatBytes, readStorageSummary, requestPersistentStorage, type StorageSummary } from './cache-management';
import { SettingsRow } from './SettingsRow';

type Message = { kind: 'info' | 'error'; text: string };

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
  const refreshSummary = useCallback(async () => setSummary(await readStorageSummary()), []);

  useEffect(() => { void refreshSummary(); }, [refreshSummary]);

  async function clearCache() {
    if (!schoolId || busy) return;
    setBusy(true); setMessage(null);
    try {
      await clearPublicCaches(schoolId);
      await refreshSummary();
      onRefresh();
      setMessage({ kind: 'info', text: '菜单缓存已清除。' });
    } catch { setMessage({ kind: 'error', text: '无法清除菜单缓存，请稍后重试。' }); }
    finally { setBusy(false); }
  }

  async function persistStorage() {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const granted = await requestPersistentStorage();
      await refreshSummary();
      setMessage(granted ? { kind: 'info', text: '已允许持久存储；浏览器仍可能清理本机数据。' } : { kind: 'error', text: '浏览器暂未允许持久存储。' });
    } catch { setMessage({ kind: 'error', text: '无法申请持久存储。' }); }
    finally { setBusy(false); }
  }

  const persistedValue = summary === null ? '…' : summary.persisted === null ? '不支持' : summary.persisted ? '已允许' : '未允许';
  const usage = summary?.usage ?? null;
  const note = [cachedAtLabel(cachedAt, timezone), usage === null ? '' : `本站已用 ${formatBytes(usage)}（浏览器估算）`].filter(Boolean).join(' · ');

  return <>
    <h3 className="settings-subheading">菜单缓存</h3>
    <div className="settings-group">
      <SettingsRow icon={<RefreshCw size={20}/>} label="刷新校园菜单" value={catalogLoading ? '刷新中' : cachedAt ? '已缓存' : '未缓存'} disabled={!schoolId || catalogLoading} onClick={onRefresh}/>
      <SettingsRow icon={<Database size={20}/>} label="清除菜单缓存" disabled={!schoolId || busy} onClick={() => void clearCache()}/>
      <SettingsRow icon={<HardDrive size={20}/>} label="允许持久存储" value={persistedValue} disabled={!summary || summary.persisted === null || summary.persisted || busy} onClick={() => void persistStorage()}/>
    </div>
    {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`${message.kind === 'error' ? 'error-banner' : 'notice'} settings-status`}>{message.text}</p>}
    <p className="settings-note">{note}</p>
    <p className="settings-note">浏览器可能自动清理本机数据。菜单缓存可随时重建，个人记录请自行导出备份。</p>
  </>;
}
