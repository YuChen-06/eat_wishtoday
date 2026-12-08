import { errorMessage } from './api-client';
import { useEffect, useState } from 'react';
import { SelectField } from './ui/SelectField';
import { Link, NavLink } from 'react-router';
import { Check, ChevronDown, Heart } from 'lucide-react';
import type { Campus, Offering } from '@eat/contracts';
import type { LocalAcceptance, OfferingSnapshot } from './offline/storage';
import type { LocalMeal } from './offline/storage';
import { toOfferingSnapshot } from './offline/storage';
import { ManualMealDialog, type ManualMealEntry } from './ManualMealDialog';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import { formatMealMoment, formatSchoolDateTime, resolveSchoolDateTime } from './school-time';
import type { ManualMealInput } from './api';
import { formatOfferingPrice } from './display-semantics';

export type HistoryEntry = { id: string; occurredAt: string; label: string; price: string | null; currency: string; offering: OfferingSnapshot | null; source: 'local' | 'cloud'; recordSource?: 'manual'|'acceptance'|'anonymous-import'; revision?: number; pending?: boolean };
export function localHistoryEntry(meal:LocalMeal):HistoryEntry {
  const source=meal.syncStatus==='synced'?'cloud':'local';
  return 'offering' in meal.snapshot
    ? { id:meal.id, occurredAt:meal.occurredAt, label:meal.snapshot.label, price:meal.snapshot.price, currency:meal.snapshot.currency, offering:null, source, pending:meal.syncStatus==='pending' }
    : { id:meal.id, occurredAt:meal.occurredAt, label:meal.snapshot.dishName, price:meal.snapshot.price, currency:meal.snapshot.currency, offering:meal.snapshot, source, pending:meal.syncStatus==='pending' };
}
type CanteenProps = {
  canteens: [string, string][];
  canteenId: string;
  onCanteenChange: (id: string) => void;
};
export type DecideScreenProps = CanteenProps & {
  candidateCount: number;
  catalogCount: number;
  catalogLoading: boolean;
  catalogError: string | null;
  catalogSource: 'network' | 'cache' | 'none';
  saving: boolean;
  acceptance: LocalAcceptance | null;
  hasExclusions: boolean;
  favoritesOnly: boolean;
  favoriteCount: number;
  favoritesAvailable: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  onDraw: () => void;
  onRecordMeal: () => void;
  onBrowseAll: () => void;
};
export function DecideScreen(props: DecideScreenProps) {
  const { candidateCount, catalogLoading, catalogError, saving, acceptance } = props;
  const selectedCanteen = props.canteens.find(([id]) => id === props.canteenId)?.[1];
  const scopeLabel = [selectedCanteen ?? '全部食堂', props.favoritesOnly ? '仅收藏' : ''].filter(Boolean).join(' · ');
  return <section className="decide-page" aria-labelledby="decide-title">
    <div className="page-heading"><h1 id="decide-title">下一餐，轻松决定</h1></div>
    <div className="decision-card">
      <details className="decision-scope"><summary>范围 · {scopeLabel}<ChevronDown className="scope-chevron" size={18} aria-hidden="true"/></summary><label className="field-label" htmlFor="decide-canteen">食堂</label><SelectField id="decide-canteen" label="食堂" value={props.canteenId} onValueChange={props.onCanteenChange} options={[{ value: '', label: '全部食堂' }, ...props.canteens.map(([value, label]) => ({ value, label }))]}/><div className="catalog-filter-chips"><button type="button" className="filter-chip" aria-pressed={props.favoritesOnly} disabled={!props.favoritesAvailable} onClick={()=>props.onFavoritesOnlyChange(!props.favoritesOnly)}><Heart size={16} fill={props.favoritesOnly?'currentColor':'none'} aria-hidden="true"/>只从收藏中选择</button>{(props.canteenId || props.favoritesOnly) && <button type="button" className="text-button reset-scope" onClick={()=>{props.onCanteenChange('');props.onFavoritesOnlyChange(false);}}>恢复全部</button>}</div></details>
      {catalogLoading && <p className="candidate-count" role="status">正在更新菜单…</p>}
      {(catalogLoading || !!candidateCount) && <button className="primary-button" data-testid="draw" onClick={props.onDraw} disabled={catalogLoading || saving}>帮我选一餐</button>}
      {!catalogLoading && !catalogError && !candidateCount && <div className="decision-empty">
        <h2>{props.catalogSource === 'cache' ? '已保存菜单暂无可抽选菜品' : !props.catalogCount ? '当前校区暂无菜单' : props.favoritesOnly ? (props.favoriteCount ? '收藏中暂无当前可选菜品' : '还没有收藏菜品') : props.hasExclusions ? '今日排除后暂无可选菜品' : props.canteenId ? '当前食堂暂无可选菜品' : '当前时段暂无已确认可售菜品'}</h2>
        <button className="secondary-button" onClick={props.onBrowseAll}>{props.favoritesOnly ? '去菜单看看' : '查看全部菜单'}</button>
      </div>}
    </div>
    {acceptance && <div className="accepted-card"><p className="eyebrow">已决定，待记录</p><h2>{acceptance.offering.dishName}</h2><p>{acceptance.offering.stallName} · {acceptance.offering.canteenName} · {acceptance.offering.floorLabel}</p><button className="secondary-button" data-testid="record-meal" disabled={saving} onClick={props.onRecordMeal}>我吃过了，记录这餐</button></div>}
  </section>;
}

export type ExploreScreenProps = CanteenProps & {
  campus?: Campus;
  search: string;
  onSearchChange: (search: string) => void;
  availableOnly: boolean;
  onAvailableOnlyChange: (checked: boolean) => void;
  offerings: Offering[];
  catalogLoading: boolean;
  catalogError: string | null;
  catalogSource: 'network' | 'cache' | 'none';
  catalogCount: number;
  favoriteIds: ReadonlySet<string>;
  favoritePendingIds: ReadonlySet<string>;
  inactiveFavoriteIds: ReadonlySet<string>;
  favoritesAvailable: boolean;
  onToggleFavorite: (offering: Offering) => void;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  localFavoriteCount: number;
  unavailableFavorites: OfferingSnapshot[];
  onRemoveFavorite: (offeringId: string) => void;
  importingFavorites: boolean;
  onImportFavorites: () => void;
  onBrowseAll: () => void;
  onChangeCampus: () => void;
};
export function ExploreScreen(props: ExploreScreenProps) {
  const [composing, setComposing] = useState(false);
  const [draftSearch, setDraftSearch] = useState(props.search);
  useEffect(() => setDraftSearch(props.search), [props.search]);
  const campus = props.campus;
  const campusProfile = !!(campus && (campus.address || campus.overview || campus.colleges?.length || campus.majors?.length || campus.guidance?.length));
  const unavailableFavoriteIds = new Set(props.unavailableFavorites.map(item => item.id));
  const currentOfferings = props.offerings.filter(item => !unavailableFavoriteIds.has(item.id));
  const visibleOfferings = props.favoritesOnly ? currentOfferings.filter(item => props.favoriteIds.has(item.id)) : currentOfferings;
  const favoriteEmptyTitle = !props.favoriteIds.size ? '还没有收藏菜品' : props.search || props.canteenId ? '没有符合筛选条件的收藏' : props.availableOnly ? '当前校区暂无可选收藏' : '当前校区暂无可用收藏';
  return <section aria-labelledby="explore-title">
    <div className="page-heading"><h1 id="explore-title">看看有什么</h1></div>
    {campusProfile && <details className="campus-facts">
      <summary>{campus!.name}速查</summary>
      <div className="campus-facts-body">
        {campus!.address && <p>{campus!.address}</p>}
        {campus!.overview && <p>{campus!.overview}</p>}
        {!!campus!.colleges?.length && <div><strong>入驻学院</strong><ul>{campus!.colleges.map(item => <li key={item}>{item}</li>)}</ul></div>}
        {!!campus!.majors?.length && <div><strong>专业</strong><ul>{campus!.majors.map(item => <li key={item}>{item}</li>)}</ul></div>}
        {!!campus!.guidance?.length && <div><strong>新生提示</strong><ul>{campus!.guidance.map(item => <li key={item}>{item}</li>)}</ul></div>}
      </div>
    </details>}
    <div className="catalog-controls">
      <label className="search-field"><span className="sr-only">搜索菜品或窗口</span><input type="search" placeholder="搜索菜品或窗口" value={draftSearch} onCompositionStart={() => setComposing(true)} onCompositionEnd={event => { setComposing(false); props.onSearchChange(event.currentTarget.value); }} onChange={event => { setDraftSearch(event.target.value); if (!composing) props.onSearchChange(event.target.value); }}/></label>
      <SelectField label="食堂" value={props.canteenId} onValueChange={props.onCanteenChange} options={[{ value: '', label: '全部食堂' }, ...props.canteens.map(([value, label]) => ({ value, label }))]}/>
      <div className="catalog-filter-chips" aria-label="菜单筛选">
        <button type="button" className="filter-chip" aria-pressed={props.availableOnly} onClick={()=>props.onAvailableOnlyChange(!props.availableOnly)}>{props.availableOnly&&<Check size={16} aria-hidden="true"/>}当前可选</button>
        <button type="button" className="filter-chip" aria-pressed={props.favoritesOnly} disabled={!props.favoritesAvailable} onClick={()=>props.onFavoritesOnlyChange(!props.favoritesOnly)}><Heart size={16} fill={props.favoritesOnly?'currentColor':'none'} aria-hidden="true"/>收藏</button>
      </div>
    </div>
    {!!props.localFavoriteCount && <div className="favorite-import"><p>此设备有 {props.localFavoriteCount} 个本地收藏。</p><button className="secondary-button" disabled={props.importingFavorites} onClick={props.onImportFavorites}>{props.importingFavorites ? '正在导入…' : '导入到账号'}</button></div>}
    {!!props.unavailableFavorites.length && <section className="unavailable-favorites" aria-labelledby="unavailable-favorites-title"><h2 id="unavailable-favorites-title">暂不可用的收藏</h2>{props.unavailableFavorites.map(offering => <div key={offering.id}><span><strong>{offering.dishName}</strong><small>{offering.canteenName} · {offering.stallName} · {props.inactiveFavoriteIds.has(offering.id) ? '已下架' : '当前校区不可用'}</small></span><button className="text-button" disabled={props.favoritePendingIds.has(offering.id)} onClick={() => props.onRemoveFavorite(offering.id)}>取消收藏</button></div>)}</section>}
    {props.catalogLoading ? <div className="loading-state" role="status"><div className="skeleton skeleton-card"/><p>正在更新菜单…</p></div> : props.catalogError ? <div className="empty-state"><h2>菜单暂时无法加载</h2><p>请检查网络，或使用上方的重试按钮。</p></div> : <>
      {!!visibleOfferings.length && <div className="offering-list">{visibleOfferings.map(offering => <article className="offering-card" key={offering.id}>
        <Link className="offering-card-content" to={`/offerings/${encodeURIComponent(offering.id)}`} state={{snapshot:toOfferingSnapshot(offering)}}>
        {offering.imageUrl && <img src={offering.imageUrl} alt="" width={64} height={64} loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true; }}/>}
        <div className="offering-info"><div className="offering-title"><h2>{offering.dishName}</h2><span className={offering.price === null && offering.pricingMode !== 'variable' ? 'price price-unknown' : 'price'}>{formatOfferingPrice(offering)}</span></div><p className="offering-location">{offering.stallName} · {offering.canteenName} · {offering.floorLabel}</p>{offering.availability !== 'available' && <span className="unavailable-label">{offering.availability === 'unknown' ? '供应时段待确认' : '当前不在供应时段'}</span>}</div></Link>
        <button className="favorite-button" aria-pressed={props.favoriteIds.has(offering.id)} aria-label={props.favoriteIds.has(offering.id) ? `取消收藏${offering.dishName}` : `收藏${offering.dishName}`} disabled={!props.favoritesAvailable || props.favoritePendingIds.has(offering.id)} onClick={() => props.onToggleFavorite(offering)}><Heart size={20} fill={props.favoriteIds.has(offering.id) ? 'currentColor' : 'none'} aria-hidden="true"/></button>
      </article>)}</div>}
      {!visibleOfferings.length && <div className="empty-state"><h2>{props.favoritesOnly ? favoriteEmptyTitle : props.search || props.canteenId ? '没有符合筛选条件的菜品' : props.catalogSource === 'cache' ? '已保存菜单暂无符合条件的菜品' : !props.catalogCount ? '当前校区暂无菜单' : '当前没有已确认可售的菜品'}</h2><div className="empty-actions">
        {props.search ? <button className="secondary-button" onClick={() => { setDraftSearch(''); props.onSearchChange(''); }}>清除搜索</button>
          : props.availableOnly || props.favoritesOnly || props.canteenId ? <button className="secondary-button" onClick={props.onBrowseAll}>查看全部菜单</button>
          : <button className="secondary-button" onClick={props.onChangeCampus}>切换校区</button>}
      </div></div>}
    </>}
  </section>;
}

export type HistoryScreenProps = {
  history: HistoryEntry[];
  cloudHistoryLoaded: boolean;
  timezone?: string;
  authenticated: boolean;
  campuses: {id:string;name:string}[];
  campusId: string;
  hasMore: boolean;
  loadingMore: boolean;
  readError: string | null;
  onRetryRead: () => void;
  onLoadMore: () => void;
  onManualMeal: (entry:ManualMealEntry,input:ManualMealInput)=>Promise<void>;
  onRetryManual: (entry:HistoryEntry)=>void;
  onRate: (offering:OfferingSnapshot)=>void;
  onEditTime: (entry:HistoryEntry,occurredAt:string)=>Promise<void>;
  onCorrectOffering: (entry:HistoryEntry)=>void;
  onDeleteMeal: (entry:HistoryEntry)=>Promise<void>;
};
export function HistoryScreen({ history, cloudHistoryLoaded, timezone, authenticated, campuses, campusId, hasMore, loadingMore, readError, onRetryRead, onLoadMore, onManualMeal, onRetryManual, onRate, onEditTime, onCorrectOffering, onDeleteMeal }: HistoryScreenProps) {
  const [manualOpen,setManualOpen]=useState(false);
  const [editingTime,setEditingTime]=useState<HistoryEntry|null>(null);
  const [deleting,setDeleting]=useState<HistoryEntry|null>(null);
  const [actionError,setActionError]=useState('');
  return <section aria-labelledby="history-title">
    <div className="page-heading"><h1 id="history-title">我的用餐记录</h1>{!cloudHistoryLoaded && <p className="page-description">{authenticated ? '账号历史暂未完整加载' : '仅保存在此设备'}</p>}</div>
    {actionError&&<p className="error-banner" role="alert">{actionError}</p>}
    {readError&&<div className="error-banner" role="alert"><p>{readError}</p><button className="text-button" disabled={loadingMore} onClick={onRetryRead}>重试加载历史</button></div>}
    {history.length > 0 && <button className="secondary-button history-manual-entry" onClick={()=>setManualOpen(true)}>补记一餐</button>}
    {history.length ? <>
      <ol className="history-list">{history.map(meal => <li className="history-card" data-testid="meal-history-record" key={meal.id}>
        <time dateTime={meal.occurredAt}>{formatMealMoment(meal.occurredAt, timezone)}</time>
        <h2>{meal.offering ? <Link to={`/offerings/${meal.offering.id}`} state={{ snapshot: meal.offering }}>{meal.label}</Link> : meal.label}</h2>
        {meal.offering ? <p>{meal.offering.campusName} · {meal.offering.canteenName} · {meal.offering.floorLabel} · {meal.offering.stallName}</p> : <p>手动记录</p>}
        <div className="history-footer"><span className={meal.price===null?'price price-unknown':'price'}>{formatOfferingPrice({ price: meal.price, currency: meal.currency, pricingMode: meal.offering?.pricingMode })}</span><span className="history-source">{meal.pending ? '待确认' : meal.source === 'cloud' ? '已同步' : '仅此设备'}</span></div>
        <div className="history-actions">
          {meal.pending && <button className="text-button" onClick={() => onRetryManual(meal)}>重试保存</button>}
          {authenticated && meal.offering && !meal.pending && <button className="text-button" onClick={() => onRate(meal.offering!)}>评价这道菜</button>}
          {authenticated && meal.source === 'cloud' && meal.revision !== undefined && <details className="history-menu"><summary aria-label={`管理${meal.label}记录`}>管理记录</summary><div>
            <button type="button" onClick={() => setEditingTime(meal)}>修改时间</button>
            {meal.recordSource === 'manual' && <button type="button" onClick={() => onCorrectOffering(meal)}>更正菜品</button>}
            <button type="button" className="danger-button" onClick={() => setDeleting(meal)}>删除记录</button>
          </div></details>}
        </div>
      </li>)}</ol>
      {hasMore && !readError && <button className="secondary-button" disabled={loadingMore} onClick={onLoadMore}>{loadingMore ? '正在加载…' : '加载更多历史'}</button>}
    </> : !readError && !loadingMore && <div className="empty-state"><h2>还没有用餐记录</h2><div className="empty-actions"><NavLink className="primary-button" to="/">去选一餐</NavLink><button className="text-button" onClick={()=>setManualOpen(true)}>补记一餐</button></div></div>}
    {loadingMore&&!history.length&&<p role="status">正在加载历史…</p>}
    {manualOpen&&<ManualMealDialog campuses={campuses} timezone={timezone??'Asia/Shanghai'} initialCampusId={campusId} onClose={()=>setManualOpen(false)} onSubmit={onManualMeal}/>}
    {editingTime&&<TimeCorrectionDialog entry={editingTime} timezone={timezone??'Asia/Shanghai'} onClose={()=>setEditingTime(null)} onSave={async occurredAt=>{await onEditTime(editingTime,occurredAt);setEditingTime(null);}}/>}
    <AlertDialog.Root open={!!deleting} onOpenChange={open=>{if(!open) setDeleting(null);}}><AlertDialog.Portal><AlertDialog.Overlay className="dialog-overlay"/><AlertDialog.Content className="result-sheet confirm-dialog"><AlertDialog.Title>删除这条用餐记录？</AlertDialog.Title><AlertDialog.Description>收藏和评价会保留。</AlertDialog.Description><div className="dialog-actions"><AlertDialog.Cancel asChild><button className="secondary-button" type="button">保留记录</button></AlertDialog.Cancel><button className="danger-button secondary-button" type="button" onClick={()=>{if(!deleting)return;void onDeleteMeal(deleting).then(()=>setDeleting(null)).catch(failure=>setActionError(errorMessage(failure, '删除失败，请重试。')));}}>确认删除</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
  </section>;
}

function TimeCorrectionDialog({entry,timezone,onClose,onSave}:{entry:HistoryEntry;timezone:string;onClose:()=>void;onSave:(instant:string)=>Promise<void>}){
  const [value,setValue]=useState(()=>formatSchoolDateTime(new Date(entry.occurredAt),timezone));const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)onClose();}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="result-sheet manual-meal-dialog"><Dialog.Title>修改用餐时间</Dialog.Title><Dialog.Description className="page-description">学校时区 {timezone}</Dialog.Description><form onSubmit={event=>{event.preventDefault();const result=resolveSchoolDateTime(value,timezone);if(result.status!=='resolved'){setError(result.status==='nonexistent'?'这个学校本地时间不存在，请改选其他时间。':'请输入有效时间。');return;}if(result.instants.length>1){setError('该时间在学校时区出现两次，请选其他时间以避免歧义。');return;}if(Date.parse(result.instants[0]!)>Date.now()){setError('用餐时间不能晚于现在。');return;}setBusy(true);void onSave(result.instants[0]!).catch(failure=>setError(errorMessage(failure, '保存失败，请重试。'))).finally(()=>setBusy(false));}}><label className="field-label" htmlFor="history-time">用餐时间</label><input id="history-time" type="datetime-local" value={value} disabled={busy} onChange={event=>setValue(event.currentTarget.value)}/>{error&&<p className="error-banner" role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy?'正在保存…':'保存时间'}</button><button className="text-button" type="button" disabled={busy} onClick={onClose}>取消</button></form></Dialog.Content></Dialog.Portal></Dialog.Root>;
}
