import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { AdminSubmissionItem as AdminSubmission } from '@eat/contracts';
import { errorMessage, requestJson } from '../api-client';
import { SelectField } from '../ui/SelectField';
import { usePagedList } from './usePagedList';

type Page = { items: AdminSubmission[]; nextCursor: string | null };
const kindLabel: Record<AdminSubmission['kind'], string> = { stall_wayfinding: '窗口导视', offering_correction: '菜品纠错', product_feedback: '产品建议' };
const format = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

function openCatalog(resource: 'stalls' | 'offerings', id: string) {
  window.open(`/admin/catalog/${resource}?q=${encodeURIComponent(id)}`, '_blank', 'noopener,noreferrer');
}

export function SubmissionsPage() {
  const [status, setStatus] = useState('pending');
  const [kind, setKind] = useState('');
  const [selected, setSelected] = useState<AdminSubmission | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const fetchPage = useCallback(async (cursor?: string) => { const search = new URLSearchParams({ status }); if (kind) search.set('kind', kind); if (cursor) search.set('cursor', cursor); return (await requestJson<Page>(`/api/v1/admin/submissions?${search}`)).data; }, [kind, status]);
  const { items, cursor, loading, error, setError, reload, more } = usePagedList<AdminSubmission>(fetchPage, '提交加载失败');
  // After resolving a pending item, open the next one so review can continue.
  const selectNext = useRef(false);
  useEffect(() => { if (selectNext.current && !loading) { selectNext.current = false; setSelected(items[0] ?? null); } }, [items, loading]);
  async function resolve(value: 'accepted' | 'rejected') {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      await requestJson(`/api/v1/admin/submissions/${selected.id}/resolve`, { method: 'POST', body: JSON.stringify({ status: value, ...(reason.trim() ? { reason: reason.trim() } : {}) }) });
      setReason(''); selectNext.current = status === 'pending'; if (!selectNext.current) setSelected(null); await reload();
    } catch (failure) { setError(errorMessage(failure, '处理失败')); }
    finally { setBusy(false); }
  }
  return <>
    <header className="admin-command-bar"><h2>用户提交</h2></header>
    <div className="admin-toolbar">
      <SelectField label="状态" value={status} onValueChange={setStatus} options={[{ value: 'pending', label: '待审核' }, { value: 'accepted', label: '已受理' }, { value: 'rejected', label: '未采纳' }]}/>
      <SelectField label="类型" value={kind} onValueChange={setKind} options={[{ value: '', label: '全部类型' }, ...Object.entries(kindLabel).map(([value, label]) => ({ value, label }))]}/>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {items.length ? <div className="admin-table-wrap"><table className="admin-table" aria-label="用户提交"><thead><tr><th>提交时间</th><th>类型</th><th>对象</th><th>摘要</th><th>提交人</th><th><span className="sr-only">操作</span></th></tr></thead><tbody>{items.map(item => <tr key={item.id} aria-selected={selected?.id === item.id}>
      <td>{format.format(new Date(item.createdAt))}</td><td>{kindLabel[item.kind]}</td><td>{item.targetLabel ?? '—'}</td><td className="admin-cell-text">{item.message.slice(0, 90)}</td><td>{item.submitterLabel}</td>
      <td><button className="text-button" onClick={() => { setSelected(item); setReason(''); }}>查看</button></td>
    </tr>)}</tbody></table></div> : !error && <div className="empty-state"><h3>没有提交</h3></div>}
    {cursor && <button className="secondary-button admin-load-more" disabled={loading} onClick={more}>加载更多</button>}
    {selected && <section className="account-card submission-admin-detail">
      <div className="admin-row-title"><h3>{kindLabel[selected.kind]}</h3><button className="text-button" onClick={() => setSelected(null)}>关闭</button></div>
      <p>{selected.message}</p>
      <p className="quiet-note">{selected.submitterLabel} · {format.format(new Date(selected.createdAt))}</p>
      {selected.mediaId && <img className="submission-photo" src={`/api/v1/admin/submissions/${selected.id}/media?variant=thumb`} alt="待审核的窗口照片"/>}
      {selected.offeringId && <div className="submission-links"><Link to={`/offerings/${selected.offeringId}`} target="_blank" rel="noreferrer">查看菜品详情</Link><button className="text-button" onClick={() => openCatalog('offerings', selected.offeringId!)}>在新标签页核实 / 修改目录</button></div>}
      {selected.stallId && <button className="text-button" onClick={() => openCatalog('stalls', selected.stallId!)}>在新标签页打开窗口目录</button>}
      {selected.status === 'pending' && <>
        <label>处理备注（可选）<textarea maxLength={500} value={reason} onChange={event => setReason(event.target.value)}/></label>
        <div className="submission-actions"><button className="secondary-button" disabled={busy} onClick={() => void resolve('rejected')}>未采纳</button><button className="primary-button" disabled={busy} onClick={() => void resolve('accepted')}>确认已受理</button></div>
      </>}
    </section>}
  </>;
}
