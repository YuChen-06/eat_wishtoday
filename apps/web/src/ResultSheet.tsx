import { useState } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import type { Offering } from '@eat/contracts';
import { formatOfferingPrice } from './display-semantics';
import { ActionMenu } from './ui/ActionMenu';
import type { LocalAcceptance } from './offline/storage';

type Props = {
  result: Offering;
  shownResult: Offering;
  rolling: boolean;
  error: string | null;
  online: boolean;
  catalogSource: 'network' | 'cache' | 'none';
  acceptance: LocalAcceptance | null;
  saving: boolean;
  announcement: string;
  candidatesCount: number;
  onClose: () => void;
  onRecord: () => void;
  onAccept: () => void;
  onDraw: () => void;
  onExclude: (kind: 'dish' | 'stall', offering: Offering) => void;
  onOpenDetail: (offering: Offering) => void;
};

export function ResultSheet(props: Props) {
  const { result, shownResult, rolling, error, online, catalogSource, acceptance, saving, announcement, candidatesCount, onClose, onRecord, onAccept, onDraw, onExclude, onOpenDetail } = props;
  const [trigger] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const offlineNote = !online || catalogSource === 'cache' ? '离线菜单，价格和可售状态请到窗口确认。' : null;
  return <Drawer.Root open swipeDirection="down" onOpenChange={open => { if (!open) onClose(); }}>
    <Drawer.Portal>
      <Drawer.Backdrop className="dialog-overlay result-backdrop"/>
      <Drawer.Viewport className="result-viewport">
        <Drawer.Popup className="result-sheet result-drawer" aria-busy={rolling} finalFocus={trigger?.isConnected ? () => trigger : true}>
          <Drawer.Close className="sheet-grabber" aria-label="关闭结果"><span aria-hidden="true"/></Drawer.Close>
          <Drawer.Content className="result-drawer-content">
            <Drawer.Description className="sr-only">查看菜品，决定这餐或再次抽取。吃过后再记录。</Drawer.Description>
            {error && <p className="error-banner" role="alert">{error}</p>}
            <Drawer.Title className="sr-only">抽取结果</Drawer.Title>
            <h2 className="reel-dish" aria-hidden={rolling ? true : undefined} key={shownResult.id}>{shownResult.dishName}</h2>
            <p className="result-location" aria-hidden={rolling ? true : undefined}>{shownResult.canteenName} · {shownResult.floorLabel} · {shownResult.stallName}</p>
            <p className={shownResult.price === null || shownResult.pricingMode === 'variable' ? 'result-price price-unknown' : 'result-price'} aria-hidden={rolling ? true : undefined}>{formatOfferingPrice(shownResult)}</p>
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
            {offlineNote && <p className="quiet-note result-supply-note">{offlineNote}</p>}
            <div className="result-actions">
              {acceptance?.offering.id === result.id ? <button className="primary-button" data-testid="record-meal" disabled={rolling || saving} onClick={onRecord}>我吃过了，记录这餐</button> : <button className="primary-button" data-testid="accept" disabled={rolling || saving} onClick={onAccept}>就吃这个</button>}
              <button className="secondary-button" data-testid="reroll" onClick={onDraw} disabled={rolling || saving || !candidatesCount}>{rolling ? '正在抽取…' : '再抽一次'}</button>
            </div>
            <div className="result-utility-actions">
              <ActionMenu label="更多操作" items={[{label:'今天不吃这道菜',disabled:rolling,onSelect:()=>onExclude('dish',result)},{label:'今天不选这个窗口',disabled:rolling,onSelect:()=>onExclude('stall',result)}]}/>
              <button className="text-button" disabled={rolling} onClick={()=>onOpenDetail(result)}>查看菜品详情</button>
            </div>
          </Drawer.Content>
        </Drawer.Popup>
      </Drawer.Viewport>
    </Drawer.Portal>
  </Drawer.Root>;
}
