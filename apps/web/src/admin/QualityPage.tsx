import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { requestJson } from '../api-client';
import { usePagedList } from './usePagedList';
import { resourceForIssue } from './catalog-config';

type Issue = { rule: string; resourceType: string; resourceId: string; label: string; reason: string; severity: 'error' | 'warning' | 'info' };
type Page = { items: Issue[]; counts: Record<string, number>; nextCursor: string | null };
const rules: Record<string, string> = { offering_no_current_price: '缺少有效价格', offering_inactive_parent: '上级已停用或归档', offering_no_image: '缺少菜品图片', stall_no_wayfinding: '缺少窗口照片', dish_without_active_offering: '没有在售供应项' };

export function QualityPage() {
  const navigate = useNavigate();
  const fetchPage = useCallback(async (cursor?: string) => { const search = new URLSearchParams({ limit: '50' }); if (cursor) search.set('cursor', cursor); return (await requestJson<Page>(`/api/v1/admin/data-quality?${search}`)).data; }, []);
  const { items: issues, page, cursor, loading, error, reload, more } = usePagedList<Issue, Page>(fetchPage, '数据质量检查失败');
  const counts = page?.counts ?? {};
  return <>
    <header className="admin-command-bar"><h2>数据质量</h2><button className="secondary-button" disabled={loading} onClick={() => void reload()}>重新检查</button></header>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="quality-summary">{Object.entries(rules).map(([rule, label]) => <div key={rule}><span>{label}</span><strong>{counts[rule] ?? 0}</strong></div>)}</div>
    {issues.length ? <div className="admin-table-wrap"><table className="admin-table" aria-label="目录问题"><thead><tr><th>级别</th><th>问题</th><th>目录对象</th><th><span className="sr-only">操作</span></th></tr></thead><tbody>{issues.map(issue => <tr key={`${issue.rule}:${issue.resourceId}`}>
      <td><span className={`quality-severity ${issue.severity}`}>{issue.severity === 'error' ? '需处理' : issue.severity === 'warning' ? '建议' : '提示'}</span></td>
      <td>{issue.reason}</td><td>{issue.label}</td>
      <td><button className="text-button" onClick={() => navigate(`/admin/catalog/${resourceForIssue(issue.resourceType)}?q=${encodeURIComponent(issue.resourceId)}`)}>打开记录</button></td>
    </tr>)}</tbody></table></div> : !error && <div className="empty-state"><h3>没有发现问题</h3></div>}
    {cursor && <button className="secondary-button admin-load-more" disabled={loading} onClick={more}>加载更多</button>}
  </>;
}
