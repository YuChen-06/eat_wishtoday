import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import type { BootstrapResponse, Offering } from '@eat/contracts';
import { availabilityAt, localDateAt } from '@eat/decision-engine';
import { errorMessage } from './api-client';
import { useFeedback } from './ui/Feedback';
import { DailyExclusions } from './DailyExclusions';
import { AppShell } from './AppShell';
import { exploreDecisionPath } from './decision-scope';
import { DecideScreen, ExploreScreen, HistoryScreen, type HistoryEntry } from './ProductScreens';
import { AppearancePage } from './AppearancePage';
import { toOfferingSnapshot, type OfferingSnapshot } from './offline/storage';
import { RatingDialog } from './RatingDialog';
import { ManualMealDialog } from './ManualMealDialog';
import { ProductFeedbackPage } from './ContributionForms';
import { ResultSheet } from './ResultSheet';
import { StatusSlot } from './StatusSlot';
import { useIdentity } from './state/use-identity';
import { useCatalog } from './state/use-catalog';
import { useFavorites } from './state/use-favorites';
import { useHistory } from './state/use-history';
import { useDecision } from './state/use-decision';
import { useStartup } from './state/use-startup';

const AccountPage = lazy(() => import('./AccountPage').then(module => ({ default: module.AccountPage })));
const OfferingDetailPage = lazy(() => import('./OfferingDetailPage').then(module => ({ default: module.OfferingDetailPage })));

export function App() {
  const location = useLocation(); const navigate = useNavigate();
  const notify = useFeedback();
  const [notice, setNotice] = useState<string | null>(null);
  const [detailRefetch, setDetailRefetch] = useState(0);
  const [ratingTarget, setRatingTarget] = useState<OfferingSnapshot | null>(null);
  const [manualOfferingTarget, setManualOfferingTarget] = useState<Offering | null>(null);
  const [correctingMeal, setCorrectingMeal] = useState<HistoryEntry | null>(null);
  const [canteenId, setCanteenId] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [now, setNow] = useState(new Date());

  const identity = useIdentity();
  const catalog = useCatalog({ schoolId: identity.bootstrap?.school.id, campusId: identity.preferences?.campusId ?? '', onNotice: setNotice, onReconnect: identity.retryIdentityIfFailing });
  const favorites = useFavorites({ bootstrap: identity.bootstrap, authenticated: identity.authenticated, onNotice: setNotice, onError: identity.setError });
  const history = useHistory({ bootstrap: identity.bootstrap, authenticated: identity.authenticated, accountId: identity.accountId, onNotice: setNotice, onRate: setRatingTarget, onDetailRefetch: () => setDetailRefetch(value => value + 1) });
  const timezone = identity.bootstrap?.school.timezone ?? 'Asia/Shanghai';
  const exclusions = identity.preferences?.exclusionLocalDate === localDateAt(timezone, now) ? identity.preferences : undefined;
  const filters = { campusId: identity.preferences?.campusId, excludedDishIds: exclusions?.excludedDishIds, excludedStallIds: exclusions?.excludedStallIds };
  const currentOfferings = useMemo(() => catalog.offerings.map(offering => ({ ...offering, availability: availabilityAt(offering.schedules ?? [], offering.exceptions ?? [], timezone, now, offering.enabled) })), [catalog.offerings, timezone, now]);
  const availableOfferings = currentOfferings.filter(offering => offering.availability === 'available');
  const decision = useDecision({ bootstrap: identity.bootstrap, preferences: identity.preferences, offerings: currentOfferings, now, favoriteIds: favorites.favoriteIds, inactiveFavoriteIds: favorites.inactiveFavoriteIds, history: { history: history.history, recordAcceptedMeal: history.recordAcceptedMeal }, authenticated: identity.authenticated, updatePreferences: identity.updatePreferences, onNotice: setNotice, onError: identity.setError, onRate: setRatingTarget });
  useStartup({ identity, favorites, history, decision });

  useEffect(() => { if (notice) { notify(notice); setNotice(null); } }, [notice, notify]);
  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') setNow(new Date()); };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);

  const canteens = [...new Map(currentOfferings.map(offering => [offering.canteenId, offering.canteenName])).entries()];
  const displayed = (availableOnly ? availableOfferings : currentOfferings).filter(offering => (!canteenId || offering.canteenId === canteenId) && `${offering.dishName} ${offering.stallName}`.toLowerCase().includes(search.trim().toLowerCase()));
  const hasExclusions = !!(filters.excludedDishIds?.length || filters.excludedStallIds?.length);
  const focusCampus = () => document.getElementById('campus')?.focus();
  const openDetail = (offering:Offering) => navigate(`/offerings/${encodeURIComponent(offering.id)}`,{state:{snapshot:toOfferingSnapshot(offering)}});
  const browseAll = () => { setFavoritesOnly(false); decision.setDecideFavoritesOnly(false); setAvailableOnly(false); setSearch(''); setCanteenId(''); decision.setDecideCanteenId(''); navigate('/explore'); };
  const draw = () => { const at = new Date(); setNow(at); decision.draw(at); };
  const pendingCatalog = catalog.catalogLoading;
  const appearanceRoute = location.pathname === '/settings' || location.pathname === '/account/appearance';
  const catalogIds = new Set(currentOfferings.map(offering => offering.id));
  const unavailableFavorites = pendingCatalog ? [] : [...favorites.favoriteIds].filter(id => favorites.inactiveFavoriteIds.has(id) || (!identity.authenticated && !catalogIds.has(id))).map(id => favorites.favoriteSnapshots.get(id)).filter((item): item is OfferingSnapshot => !!item);
  return <AppShell campuses={identity.bootstrap?.campuses ?? []} campusId={identity.preferences?.campusId ?? ''} authenticated={identity.authenticated} adminAccess={identity.adminAccess} onCampusChange={campusId => { setCanteenId(''); decision.resetScope(); void identity.changeCampus(campusId); }}>
    <StatusSlot error={identity.error} bootstrap={identity.bootstrap} catalogError={catalog.catalogError} authFailure={identity.authFailure} accountError={identity.accountError} favoriteError={favorites.favoriteError} sheetOpen={decision.sheetOpen} catalogLoading={catalog.catalogLoading} catalogSource={catalog.catalogSource} cachedAt={catalog.cachedAt} onRetry={() => identity.bootstrap ? catalog.reload() : window.location.reload()} onRetryAuth={identity.retryIdentity} onRetryFavorites={() => void favorites.retryFavorites()}/>
    {appearanceRoute ? <AppearancePage/> : identity.loading ? <div className="loading-state" role="status" aria-label="正在加载"><div className="skeleton skeleton-title"/><div className="skeleton skeleton-card"/><p>正在准备校园菜单…</p></div> : !identity.bootstrap ? <div className="empty-state"><h1>菜单暂时无法加载</h1><p>检查网络后点击重试。</p></div> : <Suspense fallback={<div className="loading-state" role="status">正在加载页面…</div>}><Routes>
      <Route path="/account/*" element={<AccountPage/>}/>
      <Route path="/feedback" element={<ProductFeedbackPage authenticated={identity.authenticated}/>}/>
      <Route path="/" element={<><DecideScreen canteens={canteens} canteenId={decision.decideCanteenId} onCanteenChange={decision.setDecideCanteenId} candidateCount={decision.candidatesCount} catalogCount={catalog.offerings.length} catalogLoading={pendingCatalog} catalogError={catalog.catalogError} catalogSource={catalog.catalogSource} saving={decision.saving || decision.rolling} acceptance={decision.acceptance} hasExclusions={hasExclusions} favoritesOnly={decision.decideFavoritesOnly} favoriteCount={favorites.favoriteIds.size} favoritesAvailable={favorites.favoritesAvailable} onFavoritesOnlyChange={decision.setDecideFavoritesOnly} onDraw={draw} onRecordMeal={() => void decision.recordMeal()} onBrowseAll={browseAll}/>{identity.preferences && <DailyExclusions offerings={catalog.offerings} preferences={identity.preferences} timezone={identity.bootstrap.school.timezone} onChange={identity.updatePreferences}/>}</>}/>
      <Route path="/explore" element={<ExploreScreen campus={identity.bootstrap.campuses.find(campus => campus.id === identity.preferences?.campusId)} canteens={canteens} canteenId={canteenId} onCanteenChange={setCanteenId} search={search} onSearchChange={setSearch} availableOnly={availableOnly} onAvailableOnlyChange={setAvailableOnly} offerings={displayed} catalogLoading={pendingCatalog} catalogError={catalog.catalogError} catalogSource={catalog.catalogSource} catalogCount={catalog.offerings.length} favoriteIds={favorites.favoriteIds} favoritePendingIds={favorites.favoriteSavingIds} inactiveFavoriteIds={favorites.inactiveFavoriteIds} favoritesAvailable={favorites.favoritesAvailable} onToggleFavorite={offering => void favorites.toggleFavorite(offering)} favoritesOnly={favoritesOnly} onFavoritesOnlyChange={setFavoritesOnly} localFavoriteCount={identity.authenticated ? favorites.localFavoriteIds.size : 0} unavailableFavorites={unavailableFavorites} importingFavorites={favorites.importingFavorites} onImportFavorites={() => void favorites.importLocalFavorites()} onRemoveFavorite={offeringId => void favorites.toggleFavorite(offeringId)} onBrowseAll={browseAll} onChangeCampus={focusCampus}/>}/>
      <Route path="/offerings/:offeringId" element={<OfferingDetailRoute refreshKey={detailRefetch} catalogRefresh={catalog.refresh} now={now} bootstrap={identity.bootstrap} authenticated={identity.authenticated} favoriteIds={favorites.favoriteIds} favoriteSavingIds={favorites.favoriteSavingIds} onFavorite={offering=>void favorites.toggleFavorite(offering)} onRate={offering=>setRatingTarget(toOfferingSnapshot(offering))} onRecord={offering=>setManualOfferingTarget(offering)}/>}/>
      <Route path="/history" element={<HistoryScreen history={history.history} cloudHistoryLoaded={history.historyCloudLoaded} authenticated={identity.authenticated} campuses={identity.bootstrap.campuses} campusId={identity.preferences?.campusId??''} loadingMore={history.historyLoading} readError={history.historyError} onRetryRead={() => void history.loadHistory(history.historyCloudLoaded ? history.historyCursor ?? undefined : undefined)} timezone={identity.bootstrap.school.timezone} hasMore={identity.authenticated && !!history.historyCursor} onLoadMore={() => void history.loadHistory(history.historyCursor ?? undefined)} onManualMeal={history.saveManualMeal} onRetryManual={entry=>void history.retryManualMeal(entry).catch(failure=>identity.setError(errorMessage(failure)))} onRate={setRatingTarget} onEditTime={(entry,occurredAt)=>history.correctHistoryMeal(entry,{occurredAt})} onCorrectOffering={setCorrectingMeal} onDeleteMeal={history.deleteHistoryMeal}/>}/>
      <Route path="*" element={<section className="empty-state"><h1>页面不存在</h1><button onClick={() => navigate('/')} className="primary-button">回到首页</button></section>}/>
    </Routes></Suspense>}
    {decision.sheetOpen && decision.result && decision.shownResult && <ResultSheet result={decision.result} shownResult={decision.shownResult} rolling={decision.rolling} error={identity.error} favoriteError={favorites.favoriteError} online={catalog.online} catalogSource={catalog.catalogSource} acceptance={decision.acceptance} saving={decision.saving} favoriteIds={favorites.favoriteIds} favoritesAvailable={favorites.favoritesAvailable} favoriteSavingIds={favorites.favoriteSavingIds} announcement={decision.announcement} candidatesCount={decision.candidatesCount} onClose={decision.closeSheet} onRecord={() => void decision.recordMeal()} onAccept={() => void decision.accept()} onDraw={draw} onToggleFavorite={offering => void favorites.toggleFavorite(offering)} onExclude={(kind, offering) => void decision.exclude(kind, offering)} onOpenDetail={openDetail}/>}
    {manualOfferingTarget&&identity.bootstrap&&<ManualMealDialog campuses={identity.bootstrap.campuses} timezone={identity.bootstrap.school.timezone} initialCampusId={manualOfferingTarget.campusId} initialOffering={manualOfferingTarget} onClose={()=>setManualOfferingTarget(null)} onSubmit={history.saveManualMeal}/>}
    {correctingMeal&&identity.bootstrap&&<ManualMealDialog mode="correct" campuses={identity.bootstrap.campuses} timezone={identity.bootstrap.school.timezone} initialCampusId={correctingMeal.offering?.campusId??identity.preferences?.campusId??identity.bootstrap.campuses[0]?.id??''} initialOffering={correctingMeal.offering as Offering|undefined} onClose={()=>setCorrectingMeal(null)} onSubmit={history.saveManualMeal} onCorrect={(_,input)=>'offeringId' in input?history.correctHistoryMeal(correctingMeal,{offeringId:input.offeringId}):Promise.reject(new Error('请选择菜单中的菜品。'))}/>}
    {ratingTarget && identity.authenticated && <RatingDialog offeringId={ratingTarget.id} offeringName={ratingTarget.dishName} prompt onClose={()=>setRatingTarget(null)} onSaved={()=>{setDetailRefetch(value=>value+1);notify('评价已保存。');}}/>}
  </AppShell>;
}

function OfferingDetailRoute(props:{refreshKey:number;catalogRefresh:number;now:Date;bootstrap:BootstrapResponse;authenticated:boolean;favoriteIds:ReadonlySet<string>;favoriteSavingIds:ReadonlySet<string>;onFavorite:(offering:Offering)=>void;onRate:(offering:Offering)=>void;onRecord:(offering:Offering)=>void}){
  const {offeringId=''}=useParams();const location=useLocation();const state=location.state as {snapshot?:OfferingSnapshot}|null;
  const fallback=state?.snapshot?.id===offeringId?state.snapshot:undefined;
  return <OfferingDetailPage refreshKey={props.refreshKey} catalogRefresh={props.catalogRefresh} now={props.now} offeringId={offeringId} authenticated={props.authenticated} timezone={props.bootstrap.school.timezone} favorite={props.favoriteIds.has(offeringId)} favoriteBusy={props.favoriteSavingIds.has(offeringId)} fallback={fallback} onFavorite={props.onFavorite} onRate={props.onRate} onRecord={props.onRecord}/>;
}
