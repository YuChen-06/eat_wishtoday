import { useCallback, useEffect, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { AdminAnnouncement } from '@eat/contracts';
import { errorMessage, requestJson } from '../api-client';
import { useFeedback } from '../ui/Feedback';
import { SelectField } from '../ui/SelectField';
import { usePagedList } from './usePagedList';

type Page = { items: AdminAnnouncement[]; nextCursor: string | null };
type Form = { campusId: string; title: string; message: string; enabled: boolean; dismissible: boolean; startsAt: string; endsAt: string; ctaLabel: string; ctaPath: string };
const empty: Form = { campusId: '', title: '', message: '', enabled: false, dismissible: true, startsAt: '', endsAt: '', ctaLabel: '', ctaPath: '' };
// datetime-local shows and parses wall-clock time in the browser's zone.
const inputDate = (value: string | null) => { if (!value) return ''; const date = new Date(value); const pad = (part: number) => String(part).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; };
const shown = (value: string | null, fallback: string) => value ? new Date(value).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' }) : fallback;

export function AnnouncementsPage() {
  const notify = useFeedback();
  const [archived, setArchived] = useState('false');
  const [campuses, setCampuses] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<AdminAnnouncement | 'new' | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const fetchPage = useCallback(async (cursor?: string) => { const search = new URLSearchParams({ archived }); if (cursor) search.set('cursor', cursor); return (await requestJson<Page>(`/api/v1/admin/announcements?${search}`)).data; }, [archived]);
  const { items, cursor, loading, error, setError, reload, more } = usePagedList<AdminAnnouncement>(fetchPage, '公告加载失败');
  useEffect(() => { void requestJson<{ campuses: { id: string; name: string }[] }>('/api/v1/bootstrap').then(result => setCampuses(result.data.campuses)).catch(() => {}); }, []);
  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => setForm(current => ({ ...current, [key]: value }));
  function open(item: AdminAnnouncement | 'new') {
    setFormError(''); setEditing(item);
    setForm(item === 'new' ? empty : { campusId: item.campusId ?? '', title: item.title, message: item.message, enabled: item.enabled, dismissible: item.dismissible, startsAt: inputDate(item.startsAt), endsAt: inputDate(item.endsAt), ctaLabel: item.ctaLabel ?? '', ctaPath: item.ctaPath ?? '' });
  }
  async function run(task: () => Promise<unknown>, done: string, fallback: string) {
    setBusy(true); setFormError('');
    try { await task(); notify(done); await reload(); return true; }
    catch (failure) { (editing ? setFormError : setError)(errorMessage(failure, fallback)); return false; }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const current = editing;
    const body = { campusId: form.campusId || null, title: form.title, message: form.message, enabled: form.enabled, dismissible: form.dismissible, startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null, endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null, ctaLabel: form.ctaLabel || null, ctaPath: form.ctaPath || null };
    const saved = await run(() => current && current !== 'new'
      ? requestJson(`/api/v1/admin/announcements/${current.id}`, { method: 'PUT', headers: { 'if-match': `"${current.revision}"` }, body: JSON.stringify(body) })
      : requestJson('/api/v1/admin/announcements', { method: 'POST', body: JSON.stringify(body) }), '公告已保存', '公告保存失败');
    if (saved) setEditing(null);
  }
  const toggleArchive = (item: AdminAnnouncement) => void run(() => requestJson(`/api/v1/admin/announcements/${item.id}/${item.archivedAt ? 'restore' : 'archive'}`, { method: 'POST', headers: { 'if-match': `"${item.revision}"` } }), item.archivedAt ? '已恢复' : '已归档', '操作失败');
  return <>
    <header className="admin-command-bar"><h2>公告</h2><button className="primary-button" onClick={() => open('new')}>新建公告</button></header>
    <div className="admin-toolbar"><SelectField label="归档状态" value={archived} onValueChange={setArchived} options={[{ value: 'false', label: '未归档' }, { value: 'true', label: '已归档' }]}/></div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {items.length ? <div className="admin-table-wrap"><table className="admin-table" aria-label="公告"><thead><tr><th>标题</th><th>范围</th><th>状态</th><th>展示时间</th><th><span className="sr-only">操作</span></th></tr></thead><tbody>{items.map(item => <tr key={item.id}>
      <td>{item.title}{!item.dismissible && <small className="quiet-note"> · 不可关闭</small>}</td>
      <td>{campuses.find(campus => campus.id === item.campusId)?.name ?? '全校'}</td>
      <td><span className="admin-status" data-status={item.archivedAt ? 'archived' : item.enabled ? 'enabled' : 'disabled'}>{item.archivedAt ? '已归档' : item.enabled ? '启用' : '停用'}</span></td>
      <td>{shown(item.startsAt, '立即')} – {shown(item.endsAt, '长期')}</td>
      <td><div className="admin-row-actions">{!item.archivedAt && <button className="text-button" onClick={() => open(item)}>编辑</button>}<button className="text-button" disabled={busy} onClick={() => toggleArchive(item)}>{item.archivedAt ? '恢复' : '归档'}</button></div></td>
    </tr>)}</tbody></table></div> : !error && <div className="empty-state"><h3>没有公告</h3></div>}
    {cursor && <button className="secondary-button admin-load-more" disabled={loading} onClick={more}>加载更多</button>}

    <Dialog.Root open={!!editing} onOpenChange={value => { if (!value) setEditing(null); }}>
      <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="admin-drawer" aria-describedby={undefined}>
        <div className="admin-drawer-header"><Dialog.Title>{editing === 'new' ? '新建公告' : '编辑公告'}</Dialog.Title><Dialog.Close className="icon-button" aria-label="关闭"><X size={18} aria-hidden="true"/></Dialog.Close></div>
        <form className="admin-form announcement-editor" onSubmit={event => void save(event)}>
          <label>范围<SelectField label="范围" value={form.campusId} onValueChange={set('campusId')} options={[{ value: '', label: '全校' }, ...campuses.map(campus => ({ value: campus.id, label: campus.name }))]}/></label>
          <label>标题<input required maxLength={100} value={form.title} onChange={event => set('title')(event.target.value)}/></label>
          <label>内容<textarea required maxLength={500} value={form.message} onChange={event => set('message')(event.target.value)}/></label>
          <div className="announcement-window"><label>开始时间<input type="datetime-local" value={form.startsAt} onChange={event => set('startsAt')(event.target.value)}/></label><label>结束时间<input type="datetime-local" value={form.endsAt} onChange={event => set('endsAt')(event.target.value)}/></label></div>
          <label>CTA 文案（可选）<input maxLength={40} value={form.ctaLabel} onChange={event => set('ctaLabel')(event.target.value)}/></label>
          <label>站内路径（可选）<input maxLength={200} placeholder="/feedback" value={form.ctaPath} onChange={event => set('ctaPath')(event.target.value)}/></label>
          <label className="checkbox-label"><input role="switch" type="checkbox" checked={form.dismissible} onChange={event => set('dismissible')(event.target.checked)}/>允许用户关闭</label>
          <label className="checkbox-label"><input role="switch" type="checkbox" checked={form.enabled} onChange={event => set('enabled')(event.target.checked)}/>启用</label>
          <div className="announcement-preview"><small>预览</small><strong>{form.title || '公告标题'}</strong><p>{form.message || '公告内容'}</p>{form.ctaLabel && <span>{form.ctaLabel}</span>}</div>
          {formError && <p className="error-banner" role="alert">{formError}</p>}
          <div className="admin-form-actions"><button className="primary-button" disabled={busy}>{busy ? '保存中…' : '保存公告'}</button><Dialog.Close className="secondary-button" type="button">取消</Dialog.Close></div>
        </form>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
  </>;
}
