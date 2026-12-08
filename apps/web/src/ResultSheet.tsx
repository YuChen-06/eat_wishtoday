import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Offering } from '@eat/contracts';
import { Heart, X } from 'lucide-react';
import { formatOfferingPrice } from './display-semantics';
import { ActionMenu } from './ui/ActionMenu';
import type { LocalAcceptance } from './offline/storage';

type Props = {
  result: Offering;
  shownResult: Offering;
  rolling: boolean;
  error: string | null;
  favoriteError: string | null;
  online: boolean;
  catalogSource: 'network' | 'cache' | 'none';
  acceptance: LocalAcceptance | null;
  saving: boolean;
  favoriteIds: ReadonlySet<string>;
  favoritesAvailable: boolean;
  favoriteSavingIds: ReadonlySet<string>;
  announcement: string;
  candidatesCount: number;
  onClose: () => void;
  onRecord: () => void;
  onAccept: () => void;
  onDraw: () => void;
  onToggleFavorite: (offering: Offering) => void;
  onExclude: (kind: 'dish' | 'stall', offering: Offering) => void;
  onOpenDetail: (offering: Offering) => void;
};

export function ResultSheet(props: Props) {
  const { result, shownResult, rolling, error, favoriteError, online, catalogSource, acceptance, saving, favoriteIds, favoritesAvailable, favoriteSavingIds, announcement, candidatesCount, onClose, onRecord, onAccept, onDraw, onToggleFavorite, onExclude, onOpenDetail } = props;
  const [trigger] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content onCloseAutoFocus={event => { if (trigger?.isConnected) { event.preventDefault(); trigger.focus({ preventScroll: true }); } }} className="result-sheet" aria-describedby="result-description" aria-busy={rolling}><Dialog.Description id="result-description" className="sr-only">查看菜品，决定这餐或再次抽取。吃过后再记录。</Dialog.Description><Dialog.Close className="sheet-close" aria-label="关闭结果"><X size={24} aria-hidden="true"/></Dialog.Close>
    {(error || favoriteError) && <p className="error-banner" role="alert">{error || favoriteError}</p>}
    <Dialog.Title className="sr-only">抽取结果</Dialog.Title>
    <h2 className="reel-dish" aria-hidden={rolling ? true : undefined} key={shownResult.id}>{shownResult.dishName}</h2>
    <p className="result-location" aria-hidden={rolling ? true : undefined}>{shownResult.stallName}<br/>{shownResult.canteenName} · {shownResult.floorLabel}</p>
    <p className={shownResult.price === null ? 'result-price price-unknown' : 'result-price'} aria-hidden={rolling ? true : undefined}>{formatOfferingPrice(shownResult)}</p>
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
    {(!online || catalogSource === 'cache') && <p className="quiet-note result-offline-note">离线菜单，价格和可售状态请到窗口确认。</p>}
    {acceptance?.offering.id === result.id ? <button className="primary-button" data-testid="record-meal" disabled={rolling || saving} onClick={onRecord}>我吃过了，记录这餐</button> : <button className="primary-button" data-testid="accept" disabled={rolling || saving} onClick={onAccept}>就吃这个</button>}
    <button className="secondary-button" data-testid="reroll" onClick={onDraw} disabled={rolling || saving || !candidatesCount}>{rolling ? '正在抽取…' : '再抽一次'}</button>
    <div className="result-utility-actions">
      <button className="favorite-sheet-button" aria-label={rolling ? '抽取后可收藏' : favoriteIds.has(result.id) ? '取消收藏' : '收藏这道菜'} aria-pressed={rolling ? undefined : favoriteIds.has(result.id)} disabled={rolling || !favoritesAvailable || favoriteSavingIds.has(result.id)} onClick={() => onToggleFavorite(result)}><Heart size={20} fill={favoriteIds.has(result.id) ? 'currentColor' : 'none'} aria-hidden="true"/></button>
      <ActionMenu label="更多操作" items={[{label:'今天不吃这道菜',disabled:rolling,onSelect:()=>onExclude('dish',result)},{label:'今天不选这个窗口',disabled:rolling,onSelect:()=>onExclude('stall',result)}]}/>
      <button className="text-button" onClick={()=>onOpenDetail(result)}>查看菜品详情</button>
    </div>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
