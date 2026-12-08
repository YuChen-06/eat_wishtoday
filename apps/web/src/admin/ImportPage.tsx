import { useState } from 'react';
import { errorMessage, requestJson } from '../api-client';
import { useFeedback } from '../ui/Feedback';

type Preview = { digest: string; catalogRevision: number; counts: Record<'create' | 'update' | 'unchanged' | 'warning' | 'error', number>; rows: { row: number; action: string; campusName: string; canteenName: string; floorName: string; stallName: string; stallId: string; dishKey: string; dishName: string; pricingMode: string; price: string; currency: string; errors: { field: string; reason: string }[]; warnings: string[] }[] };
const countLabels = { create: '新建', update: '更新', unchanged: '不变', warning: '警告', error: '错误' } as const;

async function download(path: string, filename: string) {
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`下载失败 (${response.status})`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ImportPage() {
  const notify = useFeedback();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (task: () => Promise<void>, fallback: string) => { setBusy(true); setError(''); try { await task(); } catch (failure) { setError(errorMessage(failure, fallback)); } finally { setBusy(false); } };
  const upload = () => { const data = new FormData(); data.append('file', file!); return data; };
  return <>
    <header className="admin-command-bar"><h2>菜单导入 / 导出</h2><div className="admin-import-actions">
      <button className="secondary-button" onClick={() => void run(() => download('/api/v1/admin/catalog-import/template', 'campus-menu-template.csv'), '模板下载失败')}>下载模板</button>
      <button className="secondary-button" onClick={() => void run(() => download('/api/v1/admin/catalog-import/export', 'catalog.csv'), '导出失败')}>导出当前菜单</button>
    </div></header>
    <section className="admin-operation-panel catalog-import">
      <p className="quiet-note">每个菜品一行。固定价格填写价格，现场定价留空；同一菜品始终使用同一个菜品键。</p>
      <div className="import-upload">
        <div className="import-file-picker"><label className="secondary-button">选择文件<input aria-label="选择菜单 CSV" type="file" accept=".csv,text/csv" onChange={event => { setFile(event.target.files?.[0] ?? null); setPreview(null); setConfirmed(false); }}/></label><span className="import-filename" aria-live="polite">{file?.name ?? '未选择文件'}</span></div>
        <button className="primary-button" disabled={!file || busy} onClick={() => void run(async () => { setPreview(null); setPreview((await requestJson<Preview>('/api/v1/admin/catalog-import/preview', { method: 'POST', body: upload() })).data); }, '预览失败')}>{busy ? '检查中…' : '上传并预览'}</button>
      </div>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {preview && <>
        <div className="quality-summary import-counts">{(Object.keys(countLabels) as (keyof typeof countLabels)[]).map(key => <div key={key}><span>{countLabels[key]}</span><strong>{preview.counts[key]}</strong></div>)}</div>
        <div className="admin-table-wrap"><table className="admin-table" aria-label="导入预览"><thead><tr><th className="is-numeric">行</th><th>变更</th><th>位置</th><th>菜品</th><th className="is-numeric">价格</th><th>校验</th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.row}>
          <td className="is-numeric">{row.row}</td>
          <td>{({ create: '新建', update: '更新', unchanged: '不变', error: '错误' } as Record<string, string>)[row.action] ?? row.action}</td>
          <td>{[row.campusName, row.canteenName, row.floorName, row.stallName].join(' · ')}</td>
          <td>{row.dishName}<small className="quiet-note"> {row.dishKey}</small></td>
          <td className="is-numeric">{row.pricingMode === 'variable' ? '现场定价' : row.price ? `${row.price} ${row.currency}` : '—'}</td>
          <td>{[...row.errors.map(item => `${item.field}：${item.reason}`), ...row.warnings].join('；') || '—'}</td>
        </tr>)}</tbody></table></div>
        <label className="import-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>已核对预览，确认提交</label>
        <button className="primary-button" disabled={!confirmed || preview.counts.error > 0 || busy} onClick={() => void run(async () => {
          await requestJson('/api/v1/admin/catalog-import/commit', { method: 'POST', headers: { 'if-match': `"${preview.catalogRevision}"`, 'x-import-digest': preview.digest }, body: upload() });
          setPreview(null); setConfirmed(false); setFile(null); notify('导入已提交');
        }, '导入失败')}>提交导入</button>
      </>}
    </section>
  </>;
}
