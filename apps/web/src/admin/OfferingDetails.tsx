import { useEffect, useState, type FormEvent } from 'react';
import { requestJson } from '../api-client';
import { formatOfferingPrice } from '../display-semantics';
import { SelectField } from '../ui/SelectField';

type Offering = { id: string; revision: number; dishName: string; stallName: string; pricingMode?: 'fixed'|'variable'; pricingNote?: string|null };
type Page<T> = { items: T[]; nextCursor: string | null };
type Price = { id: string; amount: string; currency: string; validFrom: string; validUntil: string | null };
type Schedule = { id: string; weekday: number; startMinute: number; endMinute: number; overnight: boolean; effectiveFrom: string | null; effectiveUntil: string | null };
type Exception = { id: string; localDate: string; startMinute: number; endMinute: number; kind: 'open' | 'closed' };
type Window = { weekday: string; start: string; end: string; overnight: boolean };

const minute = (time: string) => { const [hours, minutes] = time.split(':').map(Number); return hours! * 60 + minutes!; };
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const localDateTime = () => { const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000); return date.toISOString().slice(0, 16); };

export function OfferingDetails({ offering }: { offering: Offering }) {
  const [revision, setRevision] = useState(offering.revision);
  const [prices, setPrices] = useState<Page<Price>>({ items: [], nextCursor: null });
  const [schedules, setSchedules] = useState<Page<Schedule>>({ items: [], nextCursor: null });
  const [exceptions, setExceptions] = useState<Page<Exception>>({ items: [], nextCursor: null });
  const [effectiveFrom, setEffectiveFrom] = useState(localDateTime());
  const [amount, setAmount] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [windows, setWindows] = useState<Window[]>([{ weekday: '1', start: '11:00', end: '14:00', overnight: false }]);
  const [exception, setException] = useState({ localDate: '', start: '11:00', end: '14:00', kind: 'closed' as 'open' | 'closed' });
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    const { data } = await requestJson<{ prices: Page<Price>; schedules: Page<Schedule>; exceptions: Page<Exception> }>(`/api/v1/admin/offerings/${offering.id}/availability`);
    setPrices(data.prices); setSchedules(data.schedules); setExceptions(data.exceptions);
  }
  useEffect(() => { void load().catch(failure => setError(failure instanceof Error ? failure.message : '目录加载失败')); }, [offering.id]);

  async function save(path: string, method: 'POST' | 'PUT', body: unknown): Promise<boolean> {
    setBusy(true); setError('');
    try {
      const result = await requestJson(path, { method, headers: { 'if-match': `"${revision}"` }, body: JSON.stringify(body) });
      const nextRevision = Number(result.etag?.replaceAll('"', ''));
      if (Number.isInteger(nextRevision)) setRevision(nextRevision);
      await load();
      return true;
    } catch (failure) { setError(failure instanceof Error ? failure.message : '保存失败'); return false; }
    finally { setBusy(false); }
  }
  async function addPrice(event: FormEvent) {
    event.preventDefault();
    if (await save(`/api/v1/admin/offerings/${offering.id}/prices`, 'POST', { amount, currency: 'CNY', validFrom: new Date(effectiveFrom).toISOString() })) setAmount('');
  }
  async function setSchedule(event: FormEvent) {
    event.preventDefault();
    await save(`/api/v1/admin/offerings/${offering.id}/schedules`, 'PUT', { effectiveDate, schedules: windows.map(item => ({ weekday: Number(item.weekday), startMinute: minute(item.start), endMinute: minute(item.end), overnight: item.overnight })) });
  }
  async function addException(event: FormEvent) {
    event.preventDefault();
    await save(`/api/v1/admin/offerings/${offering.id}/exceptions`, 'POST', { localDate: exception.localDate, startMinute: minute(exception.start), endMinute: minute(exception.end), kind: exception.kind });
  }
  async function more<T>(resource: 'prices' | 'schedules' | 'exceptions', page: Page<T>, update: (value: Page<T>) => void) {
    if (!page.nextCursor) return;
    setLoadingMore(true);
    try {
      const next = await requestJson<Page<T>>(`/api/v1/admin/offerings/${offering.id}/${resource}?limit=50&cursor=${encodeURIComponent(page.nextCursor)}`);
      update({ items: [...page.items, ...next.data.items], nextCursor: next.data.nextCursor });
    } catch (failure) { setError(failure instanceof Error ? failure.message : '加载失败'); }
    finally { setLoadingMore(false); }
  }
  const listDate = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '持续有效';

  return <section className="admin-offering-details" aria-label="价格与营业时间">
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="admin-detail-grid">
      <article><h3>价格历史</h3>{offering.pricingMode==='variable'&&<p className="quiet-note">{formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'variable', pricingNote: offering.pricingNote })}</p>}<ul>{prices.items.map(item => <li key={item.id}>{item.amount} {item.currency} · {listDate(item.validFrom)} 至 {listDate(item.validUntil)}</li>)}</ul>{prices.nextCursor && <button className="text-button" disabled={loadingMore} onClick={() => void more('prices', prices, setPrices)}>加载更多价格</button>}
        {offering.pricingMode!=='variable'&&<form onSubmit={event => void addPrice(event)}><label>新价格（元）<input type="number" min="0" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)}/></label><label>生效时间（本地时间）<input type="datetime-local" required value={effectiveFrom} onChange={event => setEffectiveFrom(event.target.value)}/></label><button className="secondary-button" disabled={busy}>追加价格</button></form>}
      </article>
      <details className="admin-advanced-schedule"><summary>高级配置 · 供应时段</summary><article><h3>每周营业时间</h3><ul>{schedules.items.map(item => <li key={item.id}>周{['日','一','二','三','四','五','六'][item.weekday]} {clock(item.startMinute)}–{clock(item.endMinute)} · {item.effectiveFrom ?? '默认'} 至 {item.effectiveUntil ?? '持续'}</li>)}</ul>{schedules.nextCursor && <button className="text-button" disabled={loadingMore} onClick={() => void more('schedules', schedules, setSchedules)}>加载更多时段</button>}
        <form onSubmit={event => void setSchedule(event)}><label>生效日期（学校时区）<input type="date" required value={effectiveDate} onChange={event => setEffectiveDate(event.target.value)}/></label>{windows.map((item, index) => <div className="admin-schedule-window" key={index}><SelectField label={`营业日 ${index + 1}`} value={item.weekday} onValueChange={weekday => setWindows(current => current.map((row, i) => i === index ? { ...row, weekday } : row))} options={['周日','周一','周二','周三','周四','周五','周六'].map((label, value) => ({ value: String(value), label }))}/><input aria-label={`开始时间 ${index + 1}`} type="time" required value={item.start} onChange={event => setWindows(current => current.map((row, i) => i === index ? { ...row, start: event.target.value } : row))}/><input aria-label={`结束时间 ${index + 1}`} type="time" required value={item.end} onChange={event => setWindows(current => current.map((row, i) => i === index ? { ...row, end: event.target.value } : row))}/><label><input type="checkbox" checked={item.overnight} onChange={event => setWindows(current => current.map((row, i) => i === index ? { ...row, overnight: event.target.checked } : row))}/>跨日</label><button type="button" className="text-button" onClick={() => setWindows(current => current.filter((_, i) => i !== index))} aria-label={`删除营业时段 ${index + 1}`}>删除</button></div>)}<button type="button" className="text-button" onClick={() => setWindows(current => [...current, { weekday: '1', start: '11:00', end: '14:00', overnight: false }])}>添加时段</button><button className="secondary-button" disabled={busy}>安排新营业时间</button></form>
      </article></details>
      <details className="admin-advanced-schedule"><summary>临时停售 / 日期例外</summary><article><h3>日期例外</h3><ul>{exceptions.items.map(item => <li key={item.id}>{item.localDate} {clock(item.startMinute)}–{clock(item.endMinute)} · {item.kind === 'open' ? '临时营业' : '临时停业'}</li>)}</ul>{exceptions.nextCursor && <button className="text-button" disabled={loadingMore} onClick={() => void more('exceptions', exceptions, setExceptions)}>加载更多例外</button>}
        <form onSubmit={event => void addException(event)}><label>日期<input type="date" required value={exception.localDate} onChange={event => setException(current => ({ ...current, localDate: event.target.value }))}/></label><label>开始<input type="time" required value={exception.start} onChange={event => setException(current => ({ ...current, start: event.target.value }))}/></label><label>结束<input type="time" required value={exception.end} onChange={event => setException(current => ({ ...current, end: event.target.value }))}/></label><SelectField label="状态" value={exception.kind} onValueChange={kind => setException(current => ({ ...current, kind: kind as 'open' | 'closed' }))} options={[{value:'closed',label:'临时停业'},{value:'open',label:'临时营业'}]}/><button className="secondary-button" disabled={busy}>添加日期例外</button></form>
      </article></details>
    </div>
  </section>;
}
