import { useCallback, useMemo, useState } from 'react';
import { requestJson } from '../api-client';
import { usePagedList } from './usePagedList';
import { SelectField } from '../ui/SelectField';
import { auditActionName, auditResourceName } from './catalog-config';

type Event = { id: string; occurredAt: string; actorId: string; actorLabel: string; action: string; resourceType: string; resourceId: string; requestId: string; metadata: Record<string, unknown> };
type Page = { items: Event[]; timezone: string; nextCursor: string | null };
const resourceTypes = ['campus', 'canteen', 'floor', 'stall', 'dish', 'offering', 'price', 'schedule', 'exception', 'media'];
const actions = ['create', 'update', 'archive', 'restore', 'enable', 'disable', 'price.create', 'schedule.replace', 'exception.create', 'media.attach', 'media.update', 'media.detach'];
const imported = (event: Event) => event.metadata.operation === 'catalog_csv_import';

export function AuditPage() {
  const [filter, setFilter] = useState({ resourceType: '', action: '', actorId: '', from: '', to: '' });
  const [detail, setDetail] = useState<Event | null>(null);
  const fetchPage = useCallback(async (cursor?: string) => {
      const search = new URLSearchParams({ limit: '50' }); if (cursor) search.set('cursor', cursor);
      if (filter.resourceType) search.set('resourceType', filter.resourceType);
      if (filter.action) search.set('action', filter.action);
      if (filter.actorId) search.set('actorId', filter.actorId);
      if (filter.from) search.set('fromDate', filter.from);
      if (filter.to) search.set('toDate', filter.to);
      return (await requestJson<Page>(`/api/v1/admin/audit?${search}`)).data;
  }, [filter]);
  const { items: events, page, cursor, loading, error, more } = usePagedList<Event, Page>(fetchPage, '操作日志加载失败');
  const timezone = page?.timezone ?? 'Asia/Shanghai';
  const format = useMemo(() => new Intl.DateTimeFormat('zh-CN', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }), [timezone]);
  const actors = useMemo(() => Array.from(new Map(events.map(event => [event.actorId, event.actorLabel])).entries()), [events]);
  const set = (key: keyof typeof filter) => (value: string) => setFilter(current => ({ ...current, [key]: value }));
  return <>
    <header className="admin-command-bar"><h2>操作日志</h2></header>
    <div className="admin-toolbar audit-filters">
      <label>开始日期<input type="date" value={filter.from} onChange={event => set('from')(event.target.value)}/></label>
      <label>结束日期<input type="date" value={filter.to} onChange={event => set('to')(event.target.value)}/></label>
      <SelectField label="操作人" value={filter.actorId} onValueChange={set('actorId')} options={[{ value: '', label: '全部操作人' }, ...actors.map(([value, label]) => ({ value, label }))]}/>
      <SelectField label="资源类型" value={filter.resourceType} onValueChange={set('resourceType')} options={[{ value: '', label: '全部资源' }, ...resourceTypes.map(value => ({ value, label: auditResourceName(value) }))]}/>
      <SelectField label="操作" value={filter.action} onValueChange={set('action')} options={[{ value: '', label: '全部操作' }, ...actions.map(value => ({ value, label: auditActionName(value) }))]}/>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {events.length ? <div className="admin-table-wrap"><table className="admin-table" aria-label="操作日志"><thead><tr><th>时间（{timezone}）</th><th>操作人</th><th>操作</th><th>资源</th><th>摘要</th><th><span className="sr-only">详情</span></th></tr></thead><tbody>{events.map(event => <tr key={event.id}>
      <td>{format.format(new Date(event.occurredAt))}</td><td>{event.actorLabel}</td>
      <td>{imported(event) ? '菜单批量导入' : auditActionName(event.action)}</td>
      <td>{imported(event) ? '菜单批次' : auditResourceName(event.resourceType)}</td>
      <td>{imported(event) ? `新建 ${event.metadata.created} · 更新 ${event.metadata.updated} · 不变 ${event.metadata.unchanged}` : String(event.metadata.label ?? event.metadata.effectiveDate ?? event.metadata.localDate ?? event.metadata.amount ?? event.metadata.mediaId ?? '—')}</td>
      <td><button className="text-button" onClick={() => setDetail(event)}>详情</button></td>
    </tr>)}</tbody></table></div> : !error && <div className="empty-state"><h3>暂无操作记录</h3></div>}
    {detail && <section className="account-card audit-detail"><div className="admin-row-title"><h3>{detail.actorLabel} · {imported(detail) ? '菜单批量导入' : `${auditActionName(detail.action)} ${auditResourceName(detail.resourceType)}`}</h3><button className="text-button" onClick={() => setDetail(null)}>关闭</button></div><pre>{JSON.stringify(detail.metadata, null, 2)}</pre><p>请求编号：{detail.requestId}</p></section>}
    {cursor && <button className="secondary-button admin-load-more" disabled={loading} onClick={more}>加载更多</button>}
  </>;
}
