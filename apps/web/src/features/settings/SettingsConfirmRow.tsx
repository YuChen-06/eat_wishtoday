import { useState, type ReactNode } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { ChevronRight } from 'lucide-react';

export function SettingsConfirmRow({ icon, label, title, description, confirm, disabled, onConfirm }: {
  icon: ReactNode;
  label: string;
  title: string;
  description: string;
  confirm: string;
  disabled?: boolean;
  onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function apply() {
    if (busy) return;
    setBusy(true); setError(false);
    try { await onConfirm(); setOpen(false); }
    catch { setError(true); }
    finally { setBusy(false); }
  }
  return <AlertDialog.Root open={open} onOpenChange={next => { if (!busy) { setOpen(next); setError(false); } }}>
    <AlertDialog.Trigger className="settings-row" aria-label={label} disabled={disabled}>
      <span className="settings-row-icon" aria-hidden="true">{icon}</span>
      <span className="settings-row-label">{label}</span>
      <span/>
      <span className="settings-row-affordance" aria-hidden="true"><ChevronRight size={18}/></span>
    </AlertDialog.Trigger>
    <AlertDialog.Portal><AlertDialog.Overlay className="dialog-overlay"/>
      <AlertDialog.Content className="result-sheet confirm-dialog" aria-busy={busy}>
        <AlertDialog.Title>{title}</AlertDialog.Title>
        <AlertDialog.Description>{description}</AlertDialog.Description>
        {error && <p className="error-banner" role="alert">无法更新本机数据，请检查存储后重试。</p>}
        <div className="dialog-actions">
          <AlertDialog.Cancel className="secondary-button" disabled={busy}>取消</AlertDialog.Cancel>
          <button type="button" className="danger-button secondary-button" disabled={busy} onClick={() => void apply()}>{busy ? '正在处理…' : confirm}</button>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}
