import { useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { formatSchoolDateTime, resolveSchoolDateTime, utcOffsetLabel } from './school-time';
import { randomUuid } from './offline/random-uuid';
import { toOfferingSnapshot, type OfferingSnapshot } from './offline/storage';
import type { HistoryEntry } from './ProductScreens';
import { formatOfferingPrice } from './display-semantics';
import { useCatalog } from './state/use-catalog';
import { SelectField } from './ui/SelectField';

export type ManualMealEntry = { id: string; occurredAt: string; offering: OfferingSnapshot | null; label: string; price: string | null; currency: string };
type Props = {
  schoolId: string;
  campuses: { id: string; name: string }[];
  timezone: string;
  initialCampusId: string;
  initialOffering?: OfferingSnapshot;
  editing?: HistoryEntry | null;
  onClose: () => void;
  onSubmit: (entry: ManualMealEntry) => Promise<void>;
};

export function ManualMealDialog({ schoolId, campuses, timezone, initialCampusId, initialOffering, editing, onClose, onSubmit }: Props) {
  const [trigger] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const id = useRef<string | null>(null);
  const [campusId, setCampusId] = useState(initialCampusId || campuses[0]?.id || '');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [selected, setSelected] = useState(editing?.offering ?? initialOffering ?? null);
  const [custom, setCustom] = useState(Boolean(editing && !editing.offering) || !campusId);
  const [label, setLabel] = useState(editing?.offering ? '' : editing?.label ?? '');
  const [price, setPrice] = useState(editing?.offering ? '' : editing?.price ?? '');
  const [occurredAt, setOccurredAt] = useState(() => formatSchoolDateTime(new Date(editing?.occurredAt ?? Date.now()), timezone));
  const [ambiguous, setAmbiguous] = useState<string[]>([]);
  const [selectedInstant, setSelectedInstant] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const catalog = useCatalog({ schoolId, campusId: custom || selected ? '' : campusId });
  const term = query.trim().toLowerCase();
  const results = term ? catalog.offerings.filter(item => `${item.dishName} ${item.stallName} ${item.canteenName}`.toLowerCase().includes(term)).slice(0, 8) : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (custom && !label.trim()) { setError('请输入菜名。'); return; }
    if (custom && price && !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(price)) { setError('请输入有效价格，最多保留两位小数。'); return; }
    if (!custom && !selected) { setError('请选择菜品，或按名称补记。'); return; }
    const resolution = resolveSchoolDateTime(occurredAt, timezone);
    if (resolution.status === 'invalid') { setError('请输入有效的用餐时间。'); return; }
    if (resolution.status === 'nonexistent') { setError('这个学校本地时间不存在，请改选其他时间。'); return; }
    const originalTime = editing && occurredAt === formatSchoolDateTime(new Date(editing.occurredAt), timezone) ? editing.occurredAt : null;
    if (resolution.instants.length > 1 && !selectedInstant && !originalTime) { setAmbiguous(resolution.instants); setError('请选择对应的时区偏移。'); return; }
    const resolvedInstant = originalTime ?? (selectedInstant || resolution.instants[0]!);
    if (Date.parse(resolvedInstant) > Date.now()) { setError('用餐时间不能晚于现在。'); return; }
    id.current ??= randomUuid();
    const offering = custom ? null : selected;
    const currency = offering?.currency ?? (editing?.offering ? 'CNY' : editing?.currency ?? 'CNY');
    const entry: ManualMealEntry = { id: id.current, occurredAt: resolvedInstant, offering, currency, label: offering?.dishName ?? label.trim(), price: offering ? offering.price : price || null };
    setBusy(true); setError('');
    try { await onSubmit(entry); onClose(); }
    catch { setError('无法保存用餐记录，请检查本机存储后重试。'); }
    finally { setBusy(false); }
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
      <Dialog.Content className="result-sheet manual-meal-dialog" aria-busy={busy} onCloseAutoFocus={event => { if (trigger?.isConnected) { event.preventDefault(); trigger.focus({ preventScroll: true }); } }}>
        <Dialog.Close className="sheet-close" aria-label="关闭" disabled={busy}><X size={24} aria-hidden="true"/></Dialog.Close>
        <Dialog.Title>{editing ? '编辑用餐记录' : '补记一餐'}</Dialog.Title>
        <Dialog.Description className="sr-only">填写菜品和用餐时间。</Dialog.Description>
        <form className="manual-meal-form" onSubmit={event => void submit(event)}>
          {!custom && !selected && <>
            {campuses.length > 1 && <><label className="field-label" htmlFor="manual-campus">校区</label>
              <SelectField id="manual-campus" label="校区" value={campusId} disabled={busy} onValueChange={value => { setCampusId(value); setSearch(''); setQuery(''); }} options={campuses.map(item => ({ value: item.id, label: item.name }))}/></>}
            <label className="field-label" htmlFor="manual-search">搜索菜品或窗口</label>
            <input id="manual-search" type="search" value={search} disabled={busy} onCompositionStart={() => setComposing(true)} onCompositionEnd={event => { setComposing(false); setQuery(event.currentTarget.value); }} onChange={event => { setSearch(event.currentTarget.value); if (!composing) setQuery(event.currentTarget.value); }}/>
            {catalog.catalogLoading ? <p role="status">正在加载菜单…</p> : catalog.catalogError ? <div role="alert"><p>暂时无法加载菜单。</p><button className="text-button" type="button" onClick={catalog.reload}>重试</button></div> : <>
              {term && !results.length && <p className="quiet-note">没有找到菜品。</p>}
              {!!results.length && <div className="manual-offering-results" aria-label="菜品搜索结果">{results.map(item => <button key={item.id} type="button" disabled={busy} onClick={() => setSelected(toOfferingSnapshot(item))}><strong>{item.dishName}</strong><span>{item.canteenName} · {item.floorLabel} · {item.stallName}</span><small>{formatOfferingPrice(item)}</small></button>)}</div>}
            </>}
            <button className="text-button" type="button" disabled={busy} onClick={() => setCustom(true)}>按名称{editing ? '填写' : '补记'}</button>
          </>}
          {selected && !custom && <div className="manual-selected"><strong>{selected.dishName}</strong><span>{selected.canteenName} · {selected.floorLabel} · {selected.stallName}</span><span>{formatOfferingPrice(selected)}</span><button className="text-button" type="button" disabled={busy} onClick={() => setSelected(null)}>更换菜品</button></div>}
          {custom && <>
            <label className="field-label" htmlFor="manual-label">菜名</label><input id="manual-label" maxLength={200} value={label} disabled={busy} onChange={event => setLabel(event.currentTarget.value)}/>
            <label className="field-label" htmlFor="manual-price">价格（选填）</label><input id="manual-price" type="number" min="0" step="0.01" inputMode="decimal" value={price} disabled={busy} onChange={event => setPrice(event.currentTarget.value)}/>
            {campusId && <button className="text-button" type="button" disabled={busy} onClick={() => setCustom(false)}>从菜单中选择</button>}
          </>}
          <label className="field-label" htmlFor="manual-time">用餐时间</label><input id="manual-time" type="datetime-local" value={occurredAt} disabled={busy} onChange={event => { setOccurredAt(event.currentTarget.value); setAmbiguous([]); setSelectedInstant(''); }}/>
          {!!ambiguous.length && <fieldset className="accent-fieldset"><legend>这个时间出现两次</legend>{ambiguous.map(instant => <label key={instant} className="checkbox-label"><input type="radio" name="manual-offset" value={instant} checked={selectedInstant === instant} disabled={busy} onChange={() => { setSelectedInstant(instant); setError(''); }}/>{utcOffsetLabel(instant, timezone)}</label>)}</fieldset>}
          {error && <p role="alert" className="error-banner">{error}</p>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? '正在保存…' : '保存用餐记录'}</button>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
