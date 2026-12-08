import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { MapPin } from 'lucide-react';
import { availabilityAt } from '@eat/decision-engine';
import { fetchOfferingDetail, type OfferingDetail } from './api';
import { ApiError } from './api-client';
import { formatOfferingPrice } from './display-semantics';
import { toOfferingSnapshot, type OfferingSnapshot } from './offline/storage';

export function OfferingDetailPage({ offeringId, timezone, now, fallback, fromHistory, onRecord }: {
  offeringId: string; timezone: string; now: Date; fallback?: OfferingSnapshot; fromHistory: boolean; onRecord: (offering: OfferingSnapshot) => void;
}) {
  const [detail, setDetail] = useState<OfferingDetail | null>(null);
  const [retry, setRetry] = useState(0);
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true); setDetail(null); setError(''); setNotFound(false); setFailedPhotos(new Set());
    void fetchOfferingDetail(offeringId, signal).then(value => { if (!signal.aborted) setDetail(value); })
      .catch(failure => {
        if (signal.aborted) return;
        const missing = failure instanceof ApiError && failure.status === 404;
        setNotFound(missing);
        setError(missing ? '这个菜品已下架或暂不可用。' : '菜品详情暂时无法加载。');
      }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offeringId, retry]);

  const offering = (fromHistory ? fallback : undefined) ?? detail?.offering ?? fallback;
  const availability = detail ? availabilityAt(detail.offering.schedules ?? [], detail.offering.exceptions ?? [], timezone, now, detail.offering.enabled) : 'unknown';
  const offeringPhotos = detail?.media.offering.filter(item => !failedPhotos.has(item.id)) ?? [];
  const dishPhotos = detail?.media.dish.filter(item => !failedPhotos.has(item.id)) ?? [];
  const stallPhotos = detail?.media.stall.filter(item => !failedPhotos.has(item.id)) ?? [];
  const primaryPhoto = offeringPhotos.find(item => item.cover) ?? offeringPhotos[0] ?? dishPhotos.find(item => item.cover) ?? dishPhotos[0];
  const back = <Link className="text-button detail-back" to={fromHistory ? '/history' : '/explore'}>{fromHistory ? '返回历史' : '返回菜单'}</Link>;
  const status = error && <div className="error-banner" role="alert"><span>{error}</span>{!notFound && <button className="text-button" onClick={() => setRetry(value => value + 1)}>重试</button>}</div>;
  if (loading && !offering) return <p role="status">正在加载菜品详情…</p>;
  if (!offering) return <section className="empty-state"><h1>暂时无法打开菜品</h1>{status}{back}</section>;
  return <article className="offering-detail" aria-labelledby="offering-detail-title">
    {back}{status}
    <div className={`detail-hero${primaryPhoto ? ' has-photo' : ''}`}>
      {primaryPhoto && <img className="detail-photo" src={primaryPhoto.url} alt={primaryPhoto.altText || offering.dishName} width={primaryPhoto.width} height={primaryPhoto.height} fetchPriority="high" onError={() => setFailedPhotos(current => new Set(current).add(primaryPhoto.id))}/>}
      <div>
        {(fromHistory || !detail && !loading) && <p className="eyebrow">{fromHistory ? '用餐时的记录' : '已保存的信息'}</p>}
        <h1 id="offering-detail-title">{offering.dishName}</h1>
        <p className="detail-stall">{offering.stallName}</p>
        <p className="detail-location"><MapPin size={17} aria-hidden="true"/>{offering.campusName} · {offering.canteenName} · {offering.floorLabel}</p>
        <strong className="detail-price">{formatOfferingPrice(offering)}</strong>
        <p className="detail-availability">{notFound ? '已下架或暂不可用' : loading ? '正在确认供应状态…' : availability === 'available' ? '当前在供应时段内' : availability === 'unavailable' ? '当前不在供应时段' : '供应时段待确认'}</p>
      </div>
    </div>
    {!!stallPhotos.length && <section className="detail-wayfinding" aria-labelledby="wayfinding-title"><h2 id="wayfinding-title">窗口照片</h2><div className="wayfinding-photos">{stallPhotos.map(photo => <img key={photo.id} src={photo.thumbnailUrl} alt={photo.altText || `${offering.stallName}窗口`} width={photo.width} height={photo.height} loading="lazy" onError={() => setFailedPhotos(current => new Set(current).add(photo.id))}/>)}</div></section>}
    {(!fromHistory || detail) && <div className="detail-actions"><button className="primary-button" onClick={() => onRecord(detail ? toOfferingSnapshot(detail.offering) : offering)}>记录这餐</button></div>}
  </article>;
}
