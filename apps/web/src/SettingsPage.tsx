import { Info, RotateCcw, Trash2 } from 'lucide-react';
import { AppearanceSettings } from './features/settings/AppearanceSettings';
import { CacheSettings } from './features/settings/CacheSettings';
import { HistoryTransferSettings } from './features/settings/HistoryTransferSettings';
import { SettingsConfirmRow } from './features/settings/SettingsConfirmRow';
import { SettingsRow } from './features/settings/SettingsRow';
import { SettingsSection } from './features/settings/SettingsSection';
import './features/settings/settings.css';

type Props = {
  canManage: boolean;
  schoolId?: string;
  timezone: string;
  cachedAt: string | null;
  catalogLoading: boolean;
  onRefreshCatalog: () => void;
  onHistoryImported: () => void;
  onClearHistory: () => Promise<void>;
  onResetPreferences: () => Promise<void>;
};

export function SettingsPage({ canManage, schoolId, timezone, cachedAt, catalogLoading, onRefreshCatalog, onHistoryImported, onClearHistory, onResetPreferences }: Props) {
  return <div className="settings-page">
    <div className="page-heading"><h1>设置</h1></div>
    <AppearanceSettings/>
    <SettingsSection title="用餐记录">
      <HistoryTransferSettings schoolId={canManage ? schoolId : undefined} onImported={onHistoryImported}/>
      <p className="settings-note">记录仅保存在此设备，清理浏览器数据前请先导出。</p>
      <div className="settings-group">
        <SettingsConfirmRow icon={<Trash2 size={20}/>} label="清除用餐记录" title="清除本机用餐记录？" description="将删除本校在此设备的用餐记录和待记录的决定。清除后无法恢复。" confirm="确认清除" disabled={!canManage} onConfirm={onClearHistory}/>
        <SettingsConfirmRow icon={<RotateCcw size={20}/>} label="重置用餐偏好" title="重置用餐偏好？" description="校区将恢复为默认校区，今日排除将清空。用餐记录和外观保持不变。" confirm="确认重置" disabled={!canManage} onConfirm={onResetPreferences}/>
      </div>
    </SettingsSection>
    <SettingsSection title="存储">
      <CacheSettings schoolId={canManage ? schoolId : undefined} timezone={timezone} cachedAt={cachedAt} catalogLoading={catalogLoading} onRefresh={onRefreshCatalog}/>
    </SettingsSection>
    <SettingsSection title="关于">
      <div className="settings-group">
        <SettingsRow icon={<Info size={20}/>} label="关于今天吃什么" to="/about"/>
      </div>
    </SettingsSection>
  </div>;
}
