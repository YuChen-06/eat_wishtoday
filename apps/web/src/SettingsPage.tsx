import { AppearancePage } from './AppearancePage';
import { ConfirmLocalAction } from './ui/ConfirmLocalAction';

export function SettingsPage({ canManage, onClearHistory, onResetPreferences }: { canManage: boolean; onClearHistory: () => Promise<void>; onResetPreferences: () => Promise<void> }) {
  return <div className="settings-page">
    <div className="page-heading"><h1>设置</h1></div>
    <AppearancePage/>
    <section aria-labelledby="local-data-title">
      <h2 id="local-data-title">本机数据</h2>
      <p className="quiet-note">用餐记录和校区偏好保存在此设备。</p>
      {canManage && <div className="settings-actions">
        <ConfirmLocalAction label="清除用餐记录" title="清除本机用餐记录？" description="将删除本校在此设备的用餐记录和待记录的决定。清除后无法恢复。" confirm="确认清除" onConfirm={onClearHistory}/>
        <ConfirmLocalAction label="重置用餐偏好" title="重置用餐偏好？" description="校区将恢复为默认校区，今日排除将清空。" confirm="确认重置" onConfirm={onResetPreferences}/>
      </div>}
    </section>
    <section aria-labelledby="about-title">
      <h2 id="about-title">关于项目</h2>
      <p className="quiet-note">今天吃什么，帮你查看校园菜单、选一餐并记录用餐。</p>
      <a className="text-button" href="https://github.com/YuChen-06/eat_wishtoday">项目源码</a>
    </section>
  </div>;
}
