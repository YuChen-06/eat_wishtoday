import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { ArrowLeft, ClipboardCheck, FileSpreadsheet, LogOut, Megaphone, PanelLeftClose, PanelLeftOpen, ScrollText, Store } from 'lucide-react';
import { ApiError, errorMessage, requestJson } from '../api-client';
import { AdminSignIn } from './AdminSignIn';

const CatalogPage = lazy(() => import('./CatalogPage').then(module => ({ default: module.CatalogPage })));
const QualityPage = lazy(() => import('./QualityPage').then(module => ({ default: module.QualityPage })));
const AuditPage = lazy(() => import('./AuditPage').then(module => ({ default: module.AuditPage })));
const ImportPage = lazy(() => import('./ImportPage').then(module => ({ default: module.ImportPage })));
const AnnouncementsPage = lazy(() => import('./AnnouncementsPage').then(module => ({ default: module.AnnouncementsPage })));

const sections = [
  { to: '/admin/catalog/offerings', match: '/admin/catalog', label: '目录', Icon: Store },
  { to: '/admin/quality', label: '数据质量', Icon: ClipboardCheck },
  { to: '/admin/import', label: '导入 / 导出', Icon: FileSpreadsheet },
  { to: '/admin/announcements', label: '公告', Icon: Megaphone },
  { to: '/admin/audit', label: '操作日志', Icon: ScrollText },
];

type Access = 'loading' | 'granted' | 'signed-out' | 'denied' | 'unavailable';
type AuthMode = { access: 'enabled' | 'disabled' | 'misconfigured'; password: boolean; logoutUrl: string | null };

const defaultAuthMode: AuthMode = { access: 'disabled', password: true, logoutUrl: null };

async function probeAdminSession(signal: AbortSignal): Promise<{ access: Access; mode: AuthMode }> {
  let response: Response;
  try {
    response = await fetch('/api/admin-access/session', { signal, credentials: 'same-origin', headers: { accept: 'application/json' } });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    return { access: 'unavailable', mode: defaultAuthMode };
  }
  const accessHeader = response.headers.get('x-admin-access');
  const mode: AuthMode = {
    access: accessHeader === 'enabled' || accessHeader === 'misconfigured' ? accessHeader : 'disabled',
    password: response.headers.get('x-admin-password-auth') === 'enabled',
    logoutUrl: response.headers.get('x-admin-access-logout'),
  };
  if (response.status === 204) return { access: 'granted', mode };
  if (response.status === 403) return { access: 'denied', mode };
  if (response.status === 401) return { access: 'signed-out', mode };
  return { access: 'unavailable', mode };
}

export function AdminApp() {
  const [access, setAccess] = useState<Access>('loading');
  const [authMode, setAuthMode] = useState<AuthMode>(defaultAuthMode);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('admin-sidebar-collapsed') === 'true'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('admin-sidebar-collapsed', String(collapsed)); } catch { /* Collapse state is a local convenience. */ } }, [collapsed]);
  useEffect(() => {
    if (access !== 'loading') return;
    const controller = new AbortController();
    probeAdminSession(controller.signal)
      .then(result => { setAuthMode(result.mode); setAccess(result.access); })
      .catch(error => { if (error?.name !== 'AbortError') setAccess('unavailable'); });
    return () => controller.abort();
  }, [access]);

  async function signOut() {
    setSignOutBusy(true);
    setSignOutError('');
    try {
      if (authMode.password) await requestJson('/api/admin-auth/sign-out', { method: 'POST' });
      if (authMode.access !== 'disabled' && authMode.logoutUrl) {
        window.location.assign(authMode.logoutUrl);
        return;
      }
      setAccess('signed-out');
    } catch (failure) {
      setSignOutError(errorMessage(failure, '退出失败，请重试'));
    } finally {
      setSignOutBusy(false);
    }
  }

  return <div className="admin-shell">
    <a className="skip-link" href="#main">跳到主要内容</a>
    <div className="admin-workspace" data-collapsed={collapsed}>
      {access === 'granted' && <aside className="admin-sidebar" aria-label="管理导航">
        <div className="admin-sidebar-brand"><h1>运营后台</h1><button className="admin-sidebar-toggle" type="button" aria-label={collapsed ? '展开管理导航' : '折叠管理导航'} title={collapsed ? '展开管理导航' : '折叠管理导航'} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>{collapsed ? <PanelLeftOpen size={18} aria-hidden="true"/> : <PanelLeftClose size={18} aria-hidden="true"/>}</button></div>
        <nav>{sections.map(({ to, match, label, Icon }) => { const current = pathname.startsWith(match ?? to); return <Link key={to} to={to} aria-label={label} title={collapsed ? label : undefined} aria-current={current ? 'page' : undefined} className={current ? 'is-current' : ''}><Icon size={18} aria-hidden="true"/><span>{label}</span></Link>; })}</nav>
        <Link className="admin-sidebar-return" to="/" aria-label="返回用户端" title={collapsed ? '返回用户端' : undefined}><ArrowLeft size={17} aria-hidden="true"/><span>返回用户端</span></Link>
        {(authMode.password || authMode.logoutUrl) && <button className="icon-button admin-sign-out" type="button" aria-label="退出后台" title="退出后台" onClick={() => void signOut()} disabled={signOutBusy}><LogOut size={18} aria-hidden="true"/></button>}
        {signOutError && <p role="alert">{signOutError}</p>}
      </aside>}
      <main className={access === 'granted' ? 'admin-main' : 'admin-main admin-auth-main'} id="main" tabIndex={-1}>
        {access === 'loading' ? <div className="loading-state" role="status">正在确认权限…</div>
          : access === 'signed-out' ? (authMode.password
            ? <AdminSignIn onSuccess={() => setAccess('loading')}/>
            : <div className="empty-state"><h2>{authMode.access === 'enabled' ? '需要通过 Cloudflare Access 验证' : '管理员登录未启用'}</h2><button className="secondary-button" onClick={() => window.location.reload()}>重新验证</button><Link to="/">返回首页</Link></div>)
          : access === 'denied' ? <div className="empty-state"><h2>没有管理权限</h2><button className="secondary-button" onClick={() => void signOut()} disabled={signOutBusy}>退出后台</button>{signOutError && <p role="alert">{signOutError}</p>}<Link to="/">返回首页</Link></div>
          : access === 'unavailable' ? <div className="empty-state" role="alert"><h2>暂时无法连接服务</h2><button className="secondary-button" onClick={() => window.location.reload()}>重试</button></div>
          : <Suspense fallback={<div className="loading-state" role="status">正在加载…</div>}><Routes>
            <Route index element={<Navigate to="catalog/offerings" replace/>}/>
            <Route path="catalog/:resource" element={<CatalogPage/>}/>
            <Route path="quality" element={<QualityPage/>}/>
            <Route path="import" element={<ImportPage/>}/>
            <Route path="announcements" element={<AnnouncementsPage/>}/>
            <Route path="audit" element={<AuditPage/>}/>
            <Route path="*" element={<Navigate to="catalog/offerings" replace/>}/>
          </Routes></Suspense>}
      </main>
    </div>
  </div>;
}
