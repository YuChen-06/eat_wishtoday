import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { ChevronDown, X } from 'lucide-react';
import { announcementCtaPath, type Offering } from '@eat/contracts';
import { availabilityAt, localDateAt } from '@eat/decision-engine';
import { fetchAnnouncements, type Announcement } from './api';
import { AppShell } from './AppShell';
import { DailyExclusions } from './DailyExclusions';
import { decisionCanteenForRoute, exploreDecisionPath } from './decision-scope';
import { ManualMealDialog } from './ManualMealDialog';
import { toOfferingSnapshot, type OfferingSnapshot } from './offline/storage';
import { DecideScreen, ExploreScreen, HistoryScreen } from './ProductScreens';
import { StatusSlot } from './StatusSlot';
import { useCatalog } from './state/use-catalog';
import { useDecision } from './state/use-decision';
import { useHistory } from './state/use-history';
import { useStartup } from './state/use-startup';
import { useFeedback } from './ui/Feedback';

const OfferingDetailPage = lazy(() => import('./OfferingDetailPage').then(module => ({ default: module.OfferingDetailPage })));
const ResultSheet = lazy(() => import('./ResultSheet').then(module => ({ default: module.ResultSheet })));
const SettingsPage = lazy(() => import('./SettingsPage').then(module => ({ default: module.SettingsPage })));
const AboutPage = lazy(() => import('./AboutPage').then(module => ({ default: module.AboutPage })));

export function App() {
  const { pathname, search: routeSearch, hash } = useLocation();
  const navigate = useNavigate();
  const notify = useFeedback();
  const [actionError, setActionError] = useState<string | null>(null);
  const [manualOffering, setManualOffering] = useState<OfferingSnapshot | null>(null);
  const [canteenId, setCanteenId] = useState('');
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => new Date());

  const { bootstrap, preferences, loading, error, storageError, updatePreferences, reload, resetPreferences } = useStartup();
  const schoolId = bootstrap?.school.id;
  const campusId = preferences?.campusId ?? '';
  const timezone = bootstrap?.school.timezone ?? 'Asia/Shanghai';
  const catalog = useCatalog({ schoolId, campusId, onNotice: notify });
  const history = useHistory(schoolId, notify);
  const routeCanteenId = decisionCanteenForRoute(pathname, routeSearch);
  const currentOfferings = useMemo(() => catalog.offerings.map(offering => ({ ...offering, availability: availabilityAt(offering.schedules ?? [], offering.exceptions ?? [], timezone, now, offering.enabled) })), [catalog.offerings, timezone, now]);
  const decision = useDecision({ bootstrap, preferences, offerings: currentOfferings, now, history, updatePreferences, onNotice: message => { if (message) notify(message); }, onError: setActionError });
  const menuPage = pathname === '/' || pathname === '/explore';
  const utilityPage = pathname === '/settings' || pathname === '/about';
  const exclusions = preferences?.exclusionLocalDate === localDateAt(timezone, now) ? preferences : undefined;
  const hasExclusions = Boolean(exclusions?.excludedDishIds.length || exclusions?.excludedStallIds.length);

  useEffect(() => {
    const timer = window.setTimeout(() => { void import('./ResultSheet'); }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const interval = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', update); };
  }, [pathname]);

  useEffect(() => {
    if (routeCanteenId && catalog.catalogSource === 'network' && !catalog.offerings.some(offering => offering.canteenId === routeCanteenId)) {
      void navigate({ pathname, hash }, { replace: true });
    }
  }, [routeCanteenId, catalog.catalogSource, catalog.offerings, navigate, pathname, hash]);

  const canteens = [...new Map(currentOfferings.map(offering => [offering.canteenId, offering.canteenName])).entries()];
  const displayed = currentOfferings.filter(offering => (!canteenId || offering.canteenId === canteenId) && `${offering.dishName} ${offering.stallName}`.toLowerCase().includes(search.trim().toLowerCase()));
  const catalogState = { catalogLoading: catalog.catalogLoading, catalogError: catalog.catalogError, catalogCount: currentOfferings.length, catalogSource: catalog.catalogSource, online: catalog.online };

  function draw() { const at = new Date(); setActionError(null); setNow(at); decision.draw(at); }
  function openDetail(offering: Offering) { navigate(`/offerings/${encodeURIComponent(offering.id)}`, { state: { snapshot: toOfferingSnapshot(offering) } }); }
  async function changeCampus(next: string) {
    if (!preferences || next === campusId || !await updatePreferences({ ...preferences, campusId: next })) return;
    setCanteenId(''); decision.setDecideCanteenId('');
    if (routeCanteenId) void navigate({ pathname, hash }, { replace: true });
  }

  return <AppShell campuses={bootstrap?.campuses ?? []} campusId={campusId} onCampusChange={next => void changeCampus(next)}>
    {!utilityPage && loading && !bootstrap && <p role="status">正在加载校区…</p>}
    {!utilityPage && error && !bootstrap && <StatusSlot error={null} catalogError={error} catalogSource="none" cachedAt={null} onRetry={reload}/>}
    {bootstrap && <>
      <StatusSlot error={pathname === '/' && !decision.sheetOpen && actionError ? actionError : storageError || (menuPage ? catalog.storageError : '')}
        catalogError={menuPage ? catalog.catalogError : null} catalogSource={menuPage ? catalog.catalogSource : 'none'} cachedAt={catalog.cachedAt} onRetry={catalog.reload}/>
      {menuPage && <CampusAnnouncement campusId={campusId}/>}
    </>}
    {utilityPage ? <Suspense fallback={<p role="status">正在加载…</p>}>{pathname === '/about' ? <AboutPage/> : <SettingsPage
      canManage={Boolean(bootstrap)}
      schoolId={schoolId}
      timezone={timezone}
      cachedAt={catalog.cachedAt}
      catalogLoading={catalog.catalogLoading}
      onRefreshCatalog={catalog.reload}
      onHistoryImported={history.retryHistory}
      onClearHistory={async () => { await history.clearHistory(); decision.clearAcceptance(); }}
      onResetPreferences={async () => { if (!await resetPreferences()) throw new Error('Preferences not saved'); setCanteenId(''); decision.setDecideCanteenId(''); notify('用餐偏好已重置。'); }}/>}</Suspense>
      : bootstrap && <Suspense fallback={<p role="status">正在加载…</p>}><Routes>
        <Route path="/" element={<>
          <DecideScreen {...catalogState} canteens={canteens} canteenId={decision.decideCanteenId} onCanteenChange={decision.setDecideCanteenId} candidateCount={decision.candidatesCount} saving={decision.saving} acceptance={decision.acceptance} hasExclusions={hasExclusions} onDraw={draw} onRecordMeal={() => void decision.recordMeal()}/>
          {preferences && <DailyExclusions offerings={currentOfferings} preferences={preferences} timezone={timezone} onChange={updatePreferences}/>}
        </>}/>
        <Route path="/explore" element={<ExploreScreen {...catalogState} campus={bootstrap.campuses.find(campus => campus.id === campusId)} canteens={canteens} canteenId={canteenId} onCanteenChange={setCanteenId} search={search} onSearchChange={setSearch} offerings={displayed} onBrowseAll={() => { setCanteenId(''); setSearch(''); }} onChooseFromCanteen={() => navigate(exploreDecisionPath(canteenId))}/>}/>
        <Route path="/history" element={<HistoryScreen history={history.history} schoolId={bootstrap.school.id} campuses={bootstrap.campuses} campusId={campusId} timezone={timezone} loading={history.historyLoading} readError={history.historyError} onRetry={history.retryHistory} onSave={history.saveManualMeal} onDelete={history.deleteMeal}/>}/>
        <Route path="/offerings/:offeringId" element={<OfferingDetailRoute timezone={timezone} now={now} onRecord={setManualOffering}/>}/>
        <Route path="*" element={<section className="empty-state"><h1>页面不存在</h1><Link to="/" className="primary-button">回到首页</Link></section>}/>
      </Routes></Suspense>}
    {manualOffering && bootstrap && <ManualMealDialog schoolId={bootstrap.school.id} campuses={bootstrap.campuses} timezone={timezone} initialCampusId={manualOffering.campusId} initialOffering={manualOffering} onClose={() => setManualOffering(null)} onSubmit={history.saveManualMeal}/>}
    <Suspense fallback={null}>{decision.sheetOpen && decision.result && decision.shownResult && <ResultSheet result={decision.result} shownResult={decision.shownResult} rolling={decision.rolling} error={actionError} online={catalog.online} catalogSource={catalog.catalogSource} acceptance={decision.acceptance} saving={decision.saving} announcement={decision.announcement} candidatesCount={decision.candidatesCount} onClose={decision.closeSheet} onRecord={() => void decision.recordMeal()} onAccept={() => void decision.accept()} onDraw={draw} onExclude={(kind, offering) => void decision.exclude(kind, offering)} onOpenDetail={openDetail}/>}</Suspense>
  </AppShell>;
}

function OfferingDetailRoute({ timezone, now, onRecord }: { timezone: string; now: Date; onRecord: (offering: OfferingSnapshot) => void }) {
  const { offeringId = '' } = useParams();
  const state = useLocation().state as { snapshot?: OfferingSnapshot; history?: boolean } | null;
  const fallback = state?.snapshot?.id === offeringId ? state.snapshot : undefined;
  return <OfferingDetailPage key={offeringId} offeringId={offeringId} fallback={fallback} fromHistory={Boolean(state?.history && fallback)} timezone={timezone} now={now} onRecord={onRecord}/>;
}

function CampusAnnouncement({ campusId }: { campusId: string }) {
  const [active, setActive] = useState<{ campusId: string; announcement: Announcement } | null>(null);
  const [dismissed, setDismissed] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetchAnnouncements(campusId, controller.signal).then(announcement => {
      if (!controller.signal.aborted) setActive(announcement ? { campusId, announcement } : null);
    });
    return () => controller.abort();
  }, [campusId]);
  if (!active || active.campusId !== campusId) return null;
  const { announcement } = active;
  const storageKey = `eat:announcement-dismissed:${announcement.id}`;
  const revision = String(announcement.revision);
  const dismissal = `${storageKey}:${revision}`;
  if (announcement.dismissible) {
    if (dismissed === dismissal) return null;
    try { if (localStorage.getItem(storageKey) === revision) return null; } catch {}
  }
  const ctaPath = announcement.ctaPath && announcementCtaPath.test(announcement.ctaPath) ? announcement.ctaPath : null;
  return <details className="student-announcement" key={announcement.id}>
    <summary><span>{announcement.title}</span><ChevronDown size={18} aria-hidden="true"/></summary>
    <p>{announcement.message}</p>
    {ctaPath && announcement.ctaLabel && <Link className="text-button" to={ctaPath}>{announcement.ctaLabel}</Link>}
    {announcement.dismissible && <button type="button" className="announcement-dismiss" aria-label="关闭公告" onClick={event => {
      try { localStorage.setItem(storageKey, revision); } catch {}
      event.currentTarget.closest('main')?.focus({ preventScroll: true });
      setDismissed(dismissal);
    }}><X size={18} aria-hidden="true"/></button>}
  </details>;
}
