import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Star, Trash2 } from 'lucide-react';
import { requestJson } from '../api-client';

type Media = { id: string; url: string; thumbnailUrl:string; altText: string; width: number; height: number; sortOrder: number; cover: boolean };
type Target = 'dishes' | 'stalls' | 'offerings';

export function CatalogMediaManager({ target, id, label }: { target: Target; id: string; label: string }) {
  const base = `/api/v1/admin/catalog/${target}/${encodeURIComponent(id)}/media`;
  const [items, setItems] = useState<Media[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() { const page = await requestJson<{ items: Media[] }>(base); setItems(page.data.items); }
  useEffect(() => { let alive = true; void requestJson<{ items: Media[] }>(base).then(page => { if (alive) setItems(page.data.items); }).catch(failure => { if (alive) setError(failure instanceof Error ? failure.message : '照片加载失败'); }).finally(()=>{if(alive)setLoading(false);}); return () => { alive = false; }; }, [base]);
  async function change(media: Media, patch: Partial<Pick<Media, 'sortOrder'|'cover'|'altText'>>) {
    setBusy(true); setError('');
    try { await requestJson(`${base}/${media.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }); await load(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '照片更新失败'); }
    finally { setBusy(false); }
  }
  async function upload(file: File) {
    setBusy(true); setError('');
    try { const form = new FormData(); form.append('file', file); await requestJson<Media>(base, { method: 'POST', body: form }); await load(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '照片上传失败'); }
    finally { setBusy(false); }
  }
  async function remove(media: Media) {
    setBusy(true); setError('');
    try { await requestJson<void>(`${base}/${media.id}`, { method: 'DELETE' }); await load(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '照片移除失败'); }
    finally { setBusy(false); }
  }
  return <section className="catalog-media-manager" aria-label={`${label}照片`}>
    <div className="admin-row-title"><div><h3>照片与导视</h3><p>最多 12 张；上传后会压缩为 WebP。</p></div><label className="secondary-button media-upload-button"><ImagePlus size={17} aria-hidden="true"/>添加照片<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||items.length>=12} onChange={event=>{const file=event.currentTarget.files?.[0];if(file)void upload(file);event.currentTarget.value='';}}/></label></div>
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {loading?<p role="status">正在加载照片…</p>:items.length?<ol className="admin-media-list">{items.map((item,index)=><li key={item.id}><img src={item.thumbnailUrl} alt={item.altText} width={item.width} height={item.height} loading="lazy"/><div><label>图片说明<input maxLength={300} value={item.altText} disabled={busy} onChange={event=>setItems(current=>current.map(row=>row.id===item.id?{...row,altText:event.target.value}:row))}/></label><div className="admin-media-actions"><button type="button" className="text-button" disabled={busy||item.cover} onClick={()=>void change(item,{cover:true})}><Star size={16} aria-hidden="true"/>{item.cover?'当前封面':'设为封面'}</button><button type="button" className="text-button" aria-label="保存图片说明" disabled={busy} onClick={()=>void change(item,{altText:item.altText})}>保存说明</button><button type="button" className="text-button" aria-label="上移照片" disabled={busy||index===0} onClick={()=>void change(item,{sortOrder:index-1})}><ArrowUp size={16}/></button><button type="button" className="text-button" aria-label="下移照片" disabled={busy||index===items.length-1} onClick={()=>void change(item,{sortOrder:index+1})}><ArrowDown size={16}/></button><button type="button" className="text-button danger-button" disabled={busy} onClick={()=>void remove(item)}><Trash2 size={16} aria-hidden="true"/>移除关联</button></div></div></li>)}</ol>:<p className="quiet-note">还没有照片。</p>}
  </section>;
}
