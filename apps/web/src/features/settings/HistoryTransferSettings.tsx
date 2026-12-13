import { useRef, useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import {
  HISTORY_TRANSFER_MAX_BYTES,
  exportHistory,
  historyTransferErrorMessage,
  historyTransferFileName,
  importHistory,
  parseHistoryTransfer,
  previewHistoryImport,
  type HistoryImportPlan,
  type HistoryTransferEntry,
} from './history-transfer';
import { SettingsRow } from './SettingsRow';

type Message = { kind: 'info' | 'error'; text: string };

export function HistoryTransferSettings({ schoolId, onImported }: { schoolId?: string; onImported: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ entries: HistoryTransferEntry[]; plan: HistoryImportPlan } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  function downloadFile(json: string) {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = historyTransferFileName();
    anchor.rel = 'noopener';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportEntries() {
    if (!schoolId || busy) return;
    setBusy(true); setPreview(null); setMessage(null);
    try {
      const result = await exportHistory(schoolId);
      if (!result.count) { setMessage({ kind: 'info', text: '还没有可导出的用餐记录。' }); return; }
      downloadFile(result.json);
      setMessage({ kind: 'info', text: `已导出 ${result.count} 条记录。` });
    } catch { setMessage({ kind: 'error', text: '无法读取本机记录，请检查存储后重试。' }); }
    finally { setBusy(false); }
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !schoolId) return;
    setPreview(null); setMessage(null);
    if (file.size > HISTORY_TRANSFER_MAX_BYTES) { setMessage({ kind: 'error', text: historyTransferErrorMessage('oversized') }); return; }
    setBusy(true);
    try {
      const parsed = parseHistoryTransfer(await file.text(), schoolId);
      if (!parsed.ok) { setMessage({ kind: 'error', text: historyTransferErrorMessage(parsed.reason) }); return; }
      setPreview({ entries: parsed.file.entries, plan: await previewHistoryImport(schoolId, parsed.file.entries) });
    } catch { setMessage({ kind: 'error', text: '无法读取这份文件，请重试。' }); }
    finally { setBusy(false); }
  }

  async function applyImport() {
    if (!schoolId || !preview || busy) return;
    setBusy(true);
    try {
      const result = await importHistory(schoolId, preview.entries);
      setPreview(null);
      setMessage({ kind: 'info', text: result.imported ? `已导入 ${result.imported} 条记录${result.duplicates ? `，跳过 ${result.duplicates} 条重复记录` : ''}。` : '没有新的记录可导入。' });
      onImported();
    } catch { setMessage({ kind: 'error', text: '导入未完成，请检查本机存储后重试。' }); }
    finally { setBusy(false); }
  }

  return <>
    <div className="settings-group">
      <SettingsRow icon={<Download size={20}/>} label="导出用餐记录" value="JSON" disabled={!schoolId || busy} onClick={() => void exportEntries()}/>
      <SettingsRow icon={<Upload size={20}/>} label="导入用餐记录" value="JSON" disabled={!schoolId || busy} onClick={() => inputRef.current?.click()}/>
    </div>
    <input ref={inputRef} type="file" className="sr-only" accept=".json,application/json" aria-label="选择用餐记录文件" onChange={event => void chooseFile(event)}/>
    {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`${message.kind === 'error' ? 'error-banner' : 'notice'} settings-status`}>{message.text}</p>}
    {preview && <div className="settings-preview" role="group" aria-label="导入预览">
      <p>共 {preview.plan.total} 条记录，可导入 {preview.plan.entries.length} 条{preview.plan.duplicates ? `，跳过 ${preview.plan.duplicates} 条已有记录` : ''}。</p>
      <div className="settings-preview-actions">
        {!!preview.plan.entries.length && <button type="button" className="primary-button" disabled={busy} onClick={() => void applyImport()}>导入 {preview.plan.entries.length} 条记录</button>}
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setPreview(null)}>{preview.plan.entries.length ? '取消' : '关闭'}</button>
      </div>
    </div>}
  </>;
}
