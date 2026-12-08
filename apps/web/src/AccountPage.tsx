import { errorMessage, requestJson } from './api-client';
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { authPost } from './auth-client';
import { readAccount, type Profile } from './auth';
import { markLocalMealSynced, readBootstrap, readHistory, type LocalMeal } from './offline/storage';
import { importableLocalMeals } from './offline/import-selection';
import { createManualMeal } from './api';
import { MySubmissions } from './ContributionForms';

export function AccountPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState(''); const [error, setError] = useState('');
  const [unownedPendingCount, setUnownedPendingCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readAccount(controller.signal).then(setProfile).catch(() => null)
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  async function logout() {
    setBusy(true); setError('');
    try { await authPost('/api/auth/sign-out', {}); window.location.assign('/'); }
    catch (failure) { setError(errorMessage(failure, '退出失败')); }
    finally { setBusy(false); }
  }
  async function importLocalHistory() {
    setBusy(true); setError('');
    try {
      const bootstrap = await readBootstrap();
      if (!bootstrap) throw new Error('菜单尚未准备好，请先联网打开首页');
      const meals: LocalMeal[] = await readHistory(bootstrap.school.id);
      const legacyPending=meals.filter(meal=>meal.source==='manual'&&meal.syncStatus==='pending'&&!meal.ownerUserId);
      setUnownedPendingCount(legacyPending.length);
      const {accepted,manual}=importableLocalMeals(meals,profile?.id??null);
      if (!accepted.length&&!manual.length) { setNotice(legacyPending.length?`有 ${legacyPending.length} 条旧版待确认记录未绑定账号，已保留在此设备，未导入。`:'此设备没有待导入的用餐记录。'); return; }
      let imported=0;let duplicates=0;
      if(accepted.length){const result=(await requestJson<{imported:number;duplicates:number}>('/api/v1/meal-logs/import',{method:'POST',body:JSON.stringify({items:accepted.map(({id,occurredAt,snapshot})=>({id,occurredAt,snapshot}))})})).data;imported+=result.imported;duplicates+=result.duplicates;}
      for(const meal of manual){
        const input={occurredAt:meal.occurredAt,...('offering' in meal.snapshot?{label:meal.snapshot.label,...(meal.snapshot.price?{price:meal.snapshot.price}:{}),currency:meal.snapshot.currency}:{offeringId:meal.snapshot.id})};
        await createManualMeal(meal.id,input);
        await markLocalMealSynced(bootstrap.school.id,meal.id);
        imported++;
      }
      setNotice(`导入完成：提交 ${imported} 条，历史重复 ${duplicates} 条。${legacyPending.length?`另有 ${legacyPending.length} 条旧版待确认记录未绑定账号，已保留未导入。`:''}`);
      window.location.assign('/history');
    } catch (failure) { setError(errorMessage(failure, '导入失败；此设备的记录仍保留，请稍后重试')); }
    finally { setBusy(false); }
  }
  if (loading) return <p role="status">正在加载账号…</p>;
  if (!profile) return <Navigate to="/account/appearance" replace/>;
  return <section className="account-page">
    <div className="page-heading"><h1>我的账号</h1></div>
    {notice && <p className="notice" role="status">{notice}</p>}{error && <p className="error-banner" role="alert">{error}</p>}
      <article className="account-card"><h2>{profile.nickname}</h2><p>已通过河南农业大学统一身份认证</p>
        {profile.adminAccess&&<Link className="secondary-button account-compact-action" to="/admin">管理后台</Link>}
        <button className="secondary-button" disabled={busy} onClick={() => void logout()}>退出登录</button>
      </article>
      <article className="account-card"><h2>导入此设备的历史</h2><p>只导入游客记录和当前账号待同步记录；重复导入不会新增重复记录。</p><button className="primary-button" disabled={busy} onClick={() => void importLocalHistory()}>导入本机用餐历史</button>{unownedPendingCount>0&&<p className="quiet-note">{unownedPendingCount} 条旧版待确认记录没有账号归属，保留在此设备且不会导入。</p>}</article>
      <MySubmissions/>
      <article className="account-card"><h2>帮助完善菜单</h2><p>补充窗口照片、纠正菜单信息，或告诉我们使用问题。</p><Link className="secondary-button" to="/feedback">提交产品建议</Link></article>
    <Link className="text-button account-appearance-link" to="/account/appearance">外观设置</Link>
  </section>;
}
