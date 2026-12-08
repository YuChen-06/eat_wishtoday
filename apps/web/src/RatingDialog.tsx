import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { X } from 'lucide-react';
import { fetchMyRating, revokeMyRating, saveMyRating, type Rating } from './api';
import { randomUuid } from './offline/random-uuid';

type Props={offeringId:string;offeringName:string;prompt?:boolean;onClose:()=>void;onSaved:()=>void};
export function RatingDialog({offeringId,offeringName,prompt=false,onClose,onSaved}:Props){
  const [rating,setRating]=useState<Rating|null>(null);const [etag,setEtag]=useState<string|null>(null);const [score,setScore]=useState(5);const [comment,setComment]=useState('');
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [confirmRevoke,setConfirmRevoke]=useState(false);
  const saveKey=useRef({signature:'',id:randomUuid()});const revokeKey=useRef(randomUuid());
  useEffect(()=>{let cancelled=false;void fetchMyRating(offeringId).then(value=>{if(cancelled)return;if(value){setRating(value.rating);setEtag(value.etag);setScore(value.rating.score);setComment(value.rating.comment??'');}}).catch(failure=>{if(!cancelled)setError(failure instanceof Error?failure.message:'评价暂时无法加载');}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[offeringId]);
  async function save(event:FormEvent){event.preventDefault();if(busy)return;const input={score,...(comment.trim()?{comment:comment.trim()}:{})};const signature=JSON.stringify(input);if(saveKey.current.signature!==signature)saveKey.current={signature,id:randomUuid()};setBusy(true);setError('');try{const value=await saveMyRating(offeringId,input,etag,saveKey.current.id);setRating(value.rating);setEtag(value.etag);onSaved();onClose();}catch(failure){setError(failure instanceof Error?failure.message:'评价保存失败；可以安全重试。');}finally{setBusy(false);}}
  async function revoke(){if(!etag||busy)return;setBusy(true);setError('');try{await revokeMyRating(offeringId,etag,revokeKey.current);setRating(current=>current?{...current,status:'revoked'}:null);setConfirmRevoke(false);onSaved();onClose();}catch(failure){setConfirmRevoke(false);setError(failure instanceof Error?failure.message:'撤回失败；可以安全重试。');}finally{setBusy(false);}}
  return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy&&!confirmRevoke)onClose();}}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="result-sheet rating-dialog" aria-describedby="rating-description" aria-busy={loading||busy}>
      <Dialog.Close className="sheet-close" aria-label="关闭评价" disabled={busy}><X size={24} aria-hidden="true"/></Dialog.Close>
      <Dialog.Title>{prompt?'顺手评价一下':`评价${offeringName}`}</Dialog.Title><Dialog.Description id="rating-description" className="page-description">评价针对这个窗口出售的菜品，之后可以修改或撤回。</Dialog.Description>
      {loading?<p role="status">正在读取评价…</p>:<form className="rating-form" onSubmit={event=>void save(event)}>
        <fieldset className="rating-options"><legend>口味评分</legend>{[1,2,3,4,5].map(value=><label key={value} className="rating-choice"><input type="radio" name="rating-score" value={value} checked={score===value} disabled={busy} onChange={()=>setScore(value)}/><span aria-hidden="true">★</span><span className="sr-only">{value} 星</span></label>)}</fieldset>
        <label className="field-label" htmlFor="rating-comment">补充一句（选填）</label><textarea id="rating-comment" maxLength={1000} value={comment} disabled={busy} onChange={event=>setComment(event.currentTarget.value)}/>
        {error&&<p role="alert" className="error-banner">{error}</p>}
        <button className="primary-button" type="submit" disabled={busy}>{busy?'正在保存…':rating?.status==='active'?'保存修改':'保存评价'}</button>
        {rating?.status==='active'&&<AlertDialog.Root open={confirmRevoke} onOpenChange={setConfirmRevoke}><AlertDialog.Trigger asChild><button className="text-button" type="button" disabled={busy}>撤回评价</button></AlertDialog.Trigger><AlertDialog.Portal><AlertDialog.Overlay className="dialog-overlay"/><AlertDialog.Content className="result-sheet confirm-dialog"><AlertDialog.Title>撤回这条评价？</AlertDialog.Title><AlertDialog.Description>撤回后，个人评分将不再参与菜品评价汇总。</AlertDialog.Description><div className="dialog-actions"><AlertDialog.Cancel asChild><button className="secondary-button" type="button" disabled={busy}>保留评价</button></AlertDialog.Cancel><AlertDialog.Action asChild><button className="danger-button secondary-button" type="button" disabled={busy} onClick={event=>{event.preventDefault();void revoke();}}>确认撤回</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>}
        {prompt&&<button className="text-button" type="button" disabled={busy} onClick={onClose}>稍后再说</button>}
      </form>}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
