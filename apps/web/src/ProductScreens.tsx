import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, ChevronDown } from 'lucide-react';
import type { Campus, Offering } from '@eat/contracts';
import { toOfferingSnapshot, type LocalAcceptance, type LocalMeal, type OfferingSnapshot } from './offline/storage';
import { ManualMealDialog, type ManualMealEntry } from './ManualMealDialog';
import { formatMealMoment } from './school-time';
import { formatOfferingPrice } from './display-semantics';
import { SelectField } from './ui/SelectField';
import { ConfirmLocalAction } from './ui/ConfirmLocalAction';

export type HistoryEntry = { id: string; occurredAt: string; label: string; price: string | null; currency: string; offering: OfferingSnapshot | null };
export function localHistoryEntry(meal: LocalMeal): HistoryEntry {
  const { id, occurredAt, snapshot } = meal;
  return 'offering' in snapshot
    ? { id, occurredAt, label: snapshot.label, price: snapshot.price, currency: snapshot.currency, offering: null }
    : { id, occurredAt, label: snapshot.dishName, price: snapshot.price, currency: snapshot.currency, offering: snapshot };
}

type CanteenProps = {
  canteens: [string, string][];
  canteenId: string;
  onCanteenChange: (id: string) => void;
};

type CatalogState = { catalogLoading: boolean; catalogError: string | null; catalogCount: number };

export function DecideScreen(props: CanteenProps & CatalogState & {
  candidateCount: number;
  saving: boolean;
  acceptance: LocalAcceptance | null;
  hasExclusions: boolean;
  onDraw: () => void;
  onRecordMeal: () => void;
}) {
  const { candidateCount, catalogLoading, catalogError, saving, acceptance } = props;
  const selectedCanteen = props.canteens.find(([id]) => id === props.canteenId)?.[1];
  return <section className="decide-page" aria-labelledby="decide-title">
    <div className="page-heading"><h1 id="decide-title">下一餐，吃什么？</h1></div>
    <details className="decision-scope">
      <summary><span>范围 · {selectedCanteen ?? '全部食堂'}</span><ChevronDown className="scope-chevron" size={18} aria-hidden="true"/></summary>
      <SelectField label="食堂" value={props.canteenId} onValueChange={props.onCanteenChange} options={[{ value: '', label: '全部食堂' }, ...props.canteens.map(([value, label]) => ({ value, label }))]}/>
    </details>
    <button className="primary-button" data-testid="draw" onClick={props.onDraw} disabled={catalogLoading || saving || !candidateCount}>帮我选一餐</button>
    {catalogLoading && <p className="quiet-note" role="status">正在加载菜单…</p>}
    {!catalogLoading && !catalogError && !candidateCount && <div className="decision-empty">
      <p>{!props.catalogCount ? '当前校区暂无菜单。' : props.hasExclusions ? '今日排除后暂无可选菜品。' : props.canteenId ? '当前食堂暂无可选菜品。' : '当前时段暂无可选菜品。'}</p>
      {!!props.catalogCount && <Link className="text-button" to="/explore">查看菜单</Link>}
    </div>}
    {acceptance && <div className="accepted-card"><p className="eyebrow">已决定，待记录</p><h2>{acceptance.offering.dishName}</h2><p>{acceptance.offering.canteenName} · {acceptance.offering.floorLabel} · {acceptance.offering.stallName}</p><button className="secondary-button" data-testid="record-meal" disabled={saving} onClick={props.onRecordMeal}>我吃过了，记录这餐</button></div>}
  </section>;
}

export function ExploreScreen(props: CanteenProps & CatalogState & {
  campus?: Campus;
  search: string;
  onSearchChange: (search: string) => void;
  availableOnly: boolean;
  onAvailableOnlyChange: (checked: boolean) => void;
  offerings: Offering[];
  onBrowseAll: () => void;
  onChooseFromCanteen: () => void;
}) {
  const [composing, setComposing] = useState(false);
  const [draftSearch, setDraftSearch] = useState(props.search);
  useEffect(() => setDraftSearch(props.search), [props.search]);
  const campus = props.campus;
  return <section aria-labelledby="explore-title">
    <div className="page-heading"><h1 id="explore-title">发现</h1></div>
    {campus && (campus.address || campus.overview || campus.colleges?.length || campus.majors?.length || campus.guidance?.length) ? <details className="campus-facts">
      <summary>{campus.name}速查</summary>
      <div className="campus-facts-body">
        {campus.address && <p>{campus.address}</p>}
        {campus.overview && <p>{campus.overview}</p>}
        {!!campus.colleges?.length && <div><strong>入驻学院</strong><ul>{campus.colleges.map(item => <li key={item}>{item}</li>)}</ul></div>}
        {!!campus.majors?.length && <div><strong>专业</strong><ul>{campus.majors.map(item => <li key={item}>{item}</li>)}</ul></div>}
        {!!campus.guidance?.length && <div><strong>新生提示</strong><ul>{campus.guidance.map(item => <li key={item}>{item}</li>)}</ul></div>}
      </div>
    </details> : null}
    <div className="catalog-controls">
      <label className="search-field"><span className="sr-only">搜索菜品或窗口</span><input type="search" placeholder="搜索菜品或窗口" value={draftSearch} onCompositionStart={() => setComposing(true)} onCompositionEnd={event => { setComposing(false); props.onSearchChange(event.currentTarget.value); }} onChange={event => { setDraftSearch(event.target.value); if (!composing) props.onSearchChange(event.target.value); }}/></label>
      <SelectField label="食堂" value={props.canteenId} onValueChange={props.onCanteenChange} options={[{ value: '', label: '全部食堂' }, ...props.canteens.map(([value, label]) => ({ value, label }))]}/>
      <button type="button" className="filter-chip" aria-pressed={props.availableOnly} onClick={() => props.onAvailableOnlyChange(!props.availableOnly)}>{props.availableOnly && <Check size={16} aria-hidden="true"/>}当前可选</button>
    </div>
    {props.catalogLoading ? <p role="status" className="quiet-note">正在加载菜单…</p> : !props.catalogError && <>
      {props.canteenId && !!props.offerings.length && <button type="button" className="text-button" onClick={props.onChooseFromCanteen}>从这个食堂帮我选</button>}
      {!!props.offerings.length && <ul className="offering-list">{props.offerings.map(offering => <li className="offering-card" key={offering.id}>
        <Link className="offering-card-content" to={`/offerings/${encodeURIComponent(offering.id)}`} state={{ snapshot: toOfferingSnapshot(offering) }}>
          {offering.imageUrl && <img src={offering.imageUrl} alt="" width={64} height={64} loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true; }}/>}
          <div className="offering-info">
            <div className="offering-title"><h2>{offering.dishName}</h2><span className={offering.price === null || offering.pricingMode === 'variable' ? 'price price-unknown' : 'price'}>{formatOfferingPrice(offering)}</span></div>
            <p className="offering-location">{offering.canteenName} · {offering.floorLabel} · {offering.stallName}</p>
            {offering.availability !== 'available' && <span className="unavailable-label">{offering.availability === 'unknown' ? '时段待确认' : '当前停供'}</span>}
          </div>
        </Link>
      </li>)}</ul>}
      {!props.offerings.length && <div className="empty-state"><h2>{!props.catalogCount ? '当前校区暂无菜单' : props.search || props.canteenId ? '没有符合筛选条件的菜品' : '当前时段暂无可选菜品'}</h2>
        {!!props.catalogCount && (props.search || props.availableOnly || props.canteenId) && <button className="secondary-button" onClick={props.onBrowseAll}>清除筛选</button>}
      </div>}
    </>}
  </section>;
}

export function HistoryScreen({ history, schoolId, campuses, campusId, timezone, loading, readError, onRetry, onSave, onDelete }: {
  history: HistoryEntry[];
  schoolId: string;
  campuses: { id: string; name: string }[];
  campusId: string;
  timezone: string;
  loading: boolean;
  readError: boolean;
  onRetry: () => void;
  onSave: (entry: ManualMealEntry, editing?: HistoryEntry) => Promise<void>;
  onDelete: (entry: HistoryEntry) => Promise<void>;
}) {
  const [editing, setEditing] = useState<HistoryEntry | null | undefined>(undefined);
  return <section aria-labelledby="history-title">
    <div className="page-heading"><h1 id="history-title">历史</h1></div>
    <p className="quiet-note">用餐记录仅保存在此设备。</p>
    <button className="secondary-button history-manual-entry" onClick={() => setEditing(null)}>补记一餐</button>
    {readError && <div className="error-banner" role="alert"><p>暂时无法读取本机记录。</p><button className="text-button" onClick={onRetry}>重试</button></div>}
    {loading && <p role="status">正在读取历史…</p>}
    {!!history.length && <ol className="history-list">{history.map(meal => <li className="history-card" data-testid="meal-history-record" key={meal.id}>
      <time dateTime={meal.occurredAt}>{formatMealMoment(meal.occurredAt, timezone)}</time>
      <h2>{meal.offering ? <Link to={`/offerings/${encodeURIComponent(meal.offering.id)}`} state={{ snapshot: meal.offering, history: true }}>{meal.label}</Link> : meal.label}</h2>
      {meal.offering && <p>{meal.offering.canteenName} · {meal.offering.floorLabel} · {meal.offering.stallName}</p>}
      <div className="history-footer">
        <span className={meal.price === null ? 'price price-unknown' : 'price'}>{meal.offering || meal.price !== null ? formatOfferingPrice({ price: meal.price, currency: meal.currency, pricingMode: meal.offering?.pricingMode }) : ''}</span>
        <div className="history-actions">
          <button className="text-button" type="button" aria-label={`编辑${meal.label}记录`} onClick={() => setEditing(meal)}>编辑</button>
          <ConfirmLocalAction label="删除" ariaLabel={`删除${meal.label}记录`} title="删除这条用餐记录？" description="这条记录将从此设备删除，且无法恢复。" confirm="确认删除" onConfirm={() => onDelete(meal)}/>
        </div>
      </div>
    </li>)}</ol>}
    {!history.length && !readError && !loading && <div className="empty-state"><h2>还没有用餐记录</h2><Link className="text-button" to="/">去选一餐</Link></div>}
    {editing !== undefined && <ManualMealDialog schoolId={schoolId} campuses={campuses} timezone={timezone} initialCampusId={editing?.offering?.campusId ?? campusId} editing={editing} onClose={() => setEditing(undefined)} onSubmit={entry => onSave(entry, editing ?? undefined)}/>}
  </section>;
}
