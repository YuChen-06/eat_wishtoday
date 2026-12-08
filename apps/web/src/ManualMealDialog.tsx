import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { Offering } from '@eat/contracts';
import { fetchCampusCatalog, type ManualMealInput } from './api';
import { formatSchoolDateTime, resolveSchoolDateTime, utcOffsetLabel } from './school-time';
import { randomUuid } from './offline/random-uuid';
import { formatOfferingPrice } from './display-semantics';
import { SelectField } from './ui/SelectField';

export type ManualMealEntry = { id: string; occurredAt: string; offering: Offering | null; label: string; price: string | null; currency: string };
type Props = { campuses: {id:string;name:string}[]; timezone:string; initialCampusId:string; initialOffering?:Offering; mode?:'record'|'correct'; onClose:()=>void; onSubmit:(entry:ManualMealEntry,input:ManualMealInput)=>Promise<void>; onCorrect?:(entry:ManualMealEntry,input:ManualMealInput)=>Promise<void> };

export function ManualMealDialog({ campuses, timezone, initialCampusId, initialOffering, mode='record', onClose, onSubmit, onCorrect }: Props) {
  const [campusId,setCampusId]=useState(initialCampusId || campuses[0]?.id || '');
  const [offerings,setOfferings]=useState<Offering[]>([]); const [loading,setLoading]=useState(true); const [catalogError,setCatalogError]=useState('');
  const [search,setSearch]=useState(''); const [query,setQuery]=useState(''); const [composing,setComposing]=useState(false);
  const [selected,setSelected]=useState<Offering|null>(initialOffering??null); const [custom,setCustom]=useState(false); const [label,setLabel]=useState(''); const [price,setPrice]=useState('');
  const [occurredAt,setOccurredAt]=useState(()=>formatSchoolDateTime(new Date(),timezone)); const [ambiguous,setAmbiguous]=useState<string[]>([]); const [selectedInstant,setSelectedInstant]=useState('');
  const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  const attempt=useRef<{signature:string;id:string}|null>(null);
  useEffect(()=>{
    if(!campusId){setOfferings([]);setLoading(false);return;}
    const controller=new AbortController();setLoading(true);setCatalogError('');
    void fetchCampusCatalog(campusId,controller.signal).then(result=>setOfferings(result.items)).catch(failure=>{if(!controller.signal.aborted)setCatalogError(failure instanceof Error?failure.message:'菜单暂时无法加载');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[campusId]);
  const results=query.trim()?offerings.filter(item=>`${item.dishName} ${item.stallName} ${item.canteenName}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0,8):[];
  function changed(action:()=>void){if(busy)return;action();setError('');setAmbiguous([]);setSelectedInstant('');}
  async function submit(event:FormEvent){
    event.preventDefault();if(busy)return;
    if(!campusId){setError('请选择校区。');return;}
    if(mode==='correct'&&(custom||!selected)){setError('更正记录只能选择校园菜单中的菜品。');return;}
    if(custom&&(!label.trim()||label.trim().length>200)){setError('请输入 1–200 个字的菜名。');return;}
    if(custom&&price&&!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(price)){setError('价格最多保留两位小数。');return;}
    if(!custom&&!selected){setError('请选择菜单中的菜品，或按名称补记。');return;}
    const resolution=resolveSchoolDateTime(occurredAt,timezone);
    if(resolution.status==='invalid'){setError('请输入有效的用餐时间。');return;}
    if(resolution.status==='nonexistent'){setError('这个学校本地时间不存在，请改选其他时间。');return;}
    if(resolution.instants.length>1&&!selectedInstant){setAmbiguous(resolution.instants);setError('这个本地时间出现两次，请选择对应时区偏移。');return;}
    const instant=resolution.instants.find(item=>item===selectedInstant)??resolution.instants[0]!;
    if(Date.parse(instant)>Date.now()){setError('用餐时间不能晚于现在。');return;}
    const payload:ManualMealInput=selected&&!custom?{offeringId:selected.id,occurredAt:instant}:{label:label.trim(),...(price?{price}:{}),currency:'CNY',occurredAt:instant};
    const signature=JSON.stringify(payload);if(attempt.current?.signature!==signature)attempt.current={signature,id:randomUuid()};
    const entry:ManualMealEntry={id:attempt.current.id,occurredAt:instant,offering:custom?null:selected,label:custom?label.trim():selected!.dishName,price:custom?(price||null):selected!.price,currency:custom?'CNY':selected!.currency};
    setBusy(true);setError('');
    try{if(mode==='correct')await onCorrect?.(entry,payload);else await onSubmit(entry,payload);onClose();}catch(failure){setError(failure instanceof Error?failure.message:'保存失败；本机草稿已保留，可以安全重试。');}
    finally{setBusy(false);}
  }
  return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="result-sheet manual-meal-dialog" aria-describedby="manual-meal-description" aria-busy={busy}>
      <Dialog.Close className="sheet-close" aria-label="关闭补记" disabled={busy}><X size={24} aria-hidden="true"/></Dialog.Close>
      <Dialog.Title>{mode==='correct'?'更正菜品':'补记一餐'}</Dialog.Title><Dialog.Description id="manual-meal-description" className="page-description">{mode==='correct'?'更正后会保留原记录并按用餐时间重新核对价格。':'只保存到你的历史，不会创建决定记录。'}</Dialog.Description>
      <form className="manual-meal-form" onSubmit={event=>void submit(event)}>
        <label className="field-label" htmlFor="manual-campus">校区</label>
        <SelectField id="manual-campus" label="校区" value={campusId} disabled={busy||campuses.length<2} onValueChange={value=>changed(()=>{setCampusId(value);setSelected(null);setSearch('');setQuery('');})} options={campuses.map(item=>({value:item.id,label:item.name}))}/>
        {!custom&&!selected&&<><label className="field-label" htmlFor="manual-search">搜索菜品或窗口</label><input id="manual-search" type="search" value={search} placeholder="输入菜名、窗口或食堂" disabled={busy} onCompositionStart={()=>setComposing(true)} onCompositionEnd={event=>{setComposing(false);setSearch(event.currentTarget.value);setQuery(event.currentTarget.value);}} onChange={event=>{const value=event.currentTarget.value;setSearch(value);if(!composing)setQuery(value);}}/>
          {loading?<p role="status">正在加载菜单…</p>:catalogError?<p role="alert">{catalogError}</p>:<div className="manual-offering-results" aria-label="菜品搜索结果">{results.map(item=><button key={item.id} type="button" disabled={busy} onClick={()=>changed(()=>{setSelected(item);setQuery('');})}><strong>{item.dishName}</strong><span>{item.canteenName} · {item.floorLabel} · {item.stallName}</span><small>{formatOfferingPrice(item)}</small></button>)}</div>}
          {mode==='record'&&<button className="text-button" type="button" onClick={()=>changed(()=>{setCustom(true);setSelected(null);})}>没找到？按名称补记</button>}
        </>}
        {selected&&!custom&&<div className="manual-selected"><strong>{selected.dishName}</strong><span>{selected.campusName} · {selected.canteenName} · {selected.floorLabel} · {selected.stallName}</span><span>{formatOfferingPrice(selected)}</span><button className="text-button" type="button" disabled={busy} onClick={()=>changed(()=>{setSelected(null);setSearch('');})}>更换菜品</button></div>}
        {custom&&<><p className="quiet-note">可补记菜单中没有或已经下架的菜品；这条记录不会加入校园菜单。</p><label className="field-label" htmlFor="manual-label">菜名</label><input id="manual-label" maxLength={200} value={label} disabled={busy} onChange={event=>changed(()=>setLabel(event.currentTarget.value))}/><label className="field-label" htmlFor="manual-price">价格（选填）</label><input id="manual-price" type="number" min="0" step="0.01" inputMode="decimal" value={price} disabled={busy} onChange={event=>changed(()=>setPrice(event.currentTarget.value))}/><button className="text-button" type="button" disabled={busy} onClick={()=>changed(()=>setCustom(false))}>从菜单中选择</button></>}
        {mode==='record'&&<><label className="field-label" htmlFor="manual-time">用餐时间 <small>学校时区：{timezone}</small></label><input id="manual-time" type="datetime-local" value={occurredAt} disabled={busy} onChange={event=>changed(()=>setOccurredAt(event.currentTarget.value))}/>
        {!!ambiguous.length&&<fieldset className="accent-fieldset"><legend>这个时间出现两次，请选择一次</legend>{ambiguous.map(instant=><label key={instant} className="checkbox-label"><input type="radio" name="manual-offset" value={instant} checked={selectedInstant===instant} disabled={busy} onChange={()=>{setSelectedInstant(instant);setError('');}}/>{utcOffsetLabel(instant,timezone)}</label>)}</fieldset>}</>}
        {error&&<p role="alert" className="error-banner">{error}</p>}
        <button className="primary-button" type="submit" disabled={busy||(!custom&&(loading||!!catalogError))}>{busy?'正在保存…':mode==='correct'?'保存更正':'保存用餐记录'}</button>
      </form>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
