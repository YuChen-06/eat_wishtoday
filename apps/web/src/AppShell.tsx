import type { ReactNode } from 'react';
import { SelectField } from './ui/SelectField';
import { NavLink } from 'react-router';
import { Utensils, Search, History, MapPin, Settings2 } from 'lucide-react';

type Props = {
  children: ReactNode;
  campuses: { id: string; name: string }[];
  campusId: string;
  onCampusChange: (campusId: string) => void;
};
const destinations = [{ to: '/', label: '决定', Icon: Utensils }, { to: '/explore', label: '发现', Icon: Search }, { to: '/history', label: '历史', Icon: History }];

export function AppShell({ children, campuses, campusId, onCampusChange }: Props) {
  return <div className="app-shell">
    <a className="skip-link" href="#main">跳到主要内容</a>
    <header className="app-header">
      <NavLink to="/" className="brand" aria-label="今天吃什么首页">今天吃什么</NavLink>
      <div className="campus-bar"><MapPin size={18} aria-hidden="true"/><label className="sr-only" htmlFor="campus">校区</label><SelectField id="campus" label="校区" value={campusId} disabled={!campuses.length} onValueChange={onCampusChange} options={campuses.length ? campuses.map(campus => ({ value: campus.id, label: campus.name })) : [{ value: '', label: '正在加载校区' }]}/></div>
      <div className="header-links">
        <NavLink to="/settings" className="settings-action" aria-label="设置"><Settings2 size={22} aria-hidden="true"/></NavLink>
      </div>
    </header>
    <main id="main" tabIndex={-1}>{children}</main>
    <nav className="bottom-navigation" aria-label="主要导航">{destinations.map(({ to, label, Icon }) => <NavLink to={to} end={to === '/'} key={to}><span className="navigation-icon" aria-hidden="true"><Icon size={24}/></span><span>{label}</span></NavLink>)}</nav>
  </div>;
}
