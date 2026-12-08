import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Clock3, Heart, MapPin, Star } from 'lucide-react';
import type { Offering } from '@eat/contracts';
import { availabilityAt } from '@eat/decision-engine';
import type { OfferingSnapshot } from './offline/storage';
import { fetchMyOfferingSummary, fetchOfferingDetail, type MyOfferingSummary, type OfferingDetail } from './api';
import { formatOfferingPrice } from './display-semantics';
import { formatMealMoment } from './school-time';
import { ContributionForm } from './ContributionForms';
import { ApiError, errorMessage } from './api-client';

type Props={offeringId:string;authenticated:boolean;timezone:string;now:Date;favorite:boolean;favoriteBusy:boolean;refreshKey:number;catalogRefresh:number;fallback?:OfferingSnapshot;onFavorite:(offering:Offering)=>void;onRate:(offering:Offering)=>void;onRecord:(offering:Offering)=>void};
export function OfferingDetailPage({offeringId,authenticated,timezone,now,favorite,favoriteBusy,refreshKey,catalogRefresh,fallback,onFavorite,onRate,onRecord}:Props){
  const [detail,setDetail]=useState<OfferingDetail|null>(null);
  const [personal,setPersonal]=useState<MyOfferingSummary|null>(null);
  const [personalError,setPersonalError]=useState(false);
  const [personalRetry,setPersonalRetry]=useState(0);
  const [detailRetry,setDetailRetry]=useState(0);
  const [failedPhotos,setFailedPhotos]=useState<Set<string>>(()=>new Set());
  const [error,setError]=useState('');
  const [canRetry,setCanRetry]=useState(false);
  const [notFound,setNotFound]=useState(false);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true); setDetail(null); setError(''); setCanRetry(false); setNotFound(false); setFailedPhotos(new Set());
    void fetchOfferingDetail(offeringId,controller.signal).then(value=>{
      if(!controller.signal.aborted)setDetail(value);
    }).catch(failure=>{
      if(controller.signal.aborted)return;
      const missing=failure instanceof ApiError&&failure.status===404;
      setNotFound(missing);
      setError(missing?`菜单刚刚更新，这个菜品已不可用。${fallback?'以下保留历史快照。':''}`:`${errorMessage(failure,'菜品信息暂时无法加载')}${fallback?'，以下显示已保存的信息。':''}`);
      setCanRetry(!(failure instanceof ApiError)||failure.status===429||failure.status>=500);
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[offeringId,fallback,detailRetry,refreshKey,catalogRefresh]);
  useEffect(()=>{
    const controller=new AbortController();
    setPersonal(null); setPersonalError(false);
    if(authenticated)void fetchMyOfferingSummary(offeringId,controller.signal).then(value=>{
      if(!controller.signal.aborted)setPersonal(value);
    }).catch(()=>{if(!controller.signal.aborted)setPersonalError(true);});
    return()=>controller.abort();
  },[offeringId,authenticated,personalRetry,refreshKey]);
  const offering=detail?.offering??fallback;
  const availability=detail ? availabilityAt(detail.offering.schedules ?? [],detail.offering.exceptions ?? [],timezone,now,detail.offering.enabled) : 'unknown';
  const unavailable=!detail;
  const offeringPhotos=detail?.media.offering.filter(item=>!failedPhotos.has(item.id))??[];const dishPhotos=detail?.media.dish.filter(item=>!failedPhotos.has(item.id))??[];const stallPhotos=detail?.media.stall.filter(item=>!failedPhotos.has(item.id))??[];
  const primaryPhoto=offeringPhotos.find(item=>item.cover)??offeringPhotos[0]??dishPhotos.find(item=>item.cover)??dishPhotos[0];
  if(loading&&!offering)return <div className="loading-state" role="status">正在加载菜品详情…</div>;
  if(!offering)return <section className="empty-state"><h1>暂时无法打开菜品</h1><p>{error||'请返回菜单重试。'}</p>{canRetry&&<button className="secondary-button" onClick={()=>setDetailRetry(value=>value+1)}>重试</button>}<Link className="primary-button" to="/explore">返回菜单</Link></section>;
  return <article className="offering-detail" aria-labelledby="offering-detail-title">
    <Link className="text-button detail-back" to="/explore">返回菜单</Link>
    {error&&<div className="error-banner" role="alert"><span>{error}</span>{canRetry&&<button className="text-button" onClick={()=>setDetailRetry(value=>value+1)}>重试</button>}</div>}
    <div className={`detail-hero${primaryPhoto?' has-photo':''}`}>{primaryPhoto&&<img className="detail-photo" src={primaryPhoto.url} alt={primaryPhoto.altText||offering.dishName} width={primaryPhoto.width} height={primaryPhoto.height} fetchPriority="high" onError={()=>setFailedPhotos(current=>new Set(current).add(primaryPhoto.id))}/>}<div>{(notFound||unavailable&&!loading)&&<p className="eyebrow">{notFound?'历史菜品':'已保存的信息'}</p>}<h1 id="offering-detail-title">{offering.dishName}</h1><p className="detail-stall">{offering.stallName}</p><p className="detail-location"><MapPin size={17} aria-hidden="true"/>{offering.campusName} · {offering.canteenName} · {offering.floorLabel}</p><strong className="detail-price">{formatOfferingPrice(offering)}</strong><p className="detail-availability">{notFound?'已下架或暂不可用':unavailable?loading?'正在确认供应状态…':'最新供应状态未确认':availability==='available'?'当前在供应时段内':availability==='unavailable'?'当前不在供应时段':'供应时段待确认'}</p></div></div>
    {!!stallPhotos.length&&<section className="detail-wayfinding" aria-labelledby="wayfinding-title"><h2 id="wayfinding-title">窗口照片</h2><div className="wayfinding-photos">{stallPhotos.map(photo=><img key={photo.id} src={photo.thumbnailUrl} alt={photo.altText||`${offering.stallName}窗口`} width={photo.width} height={photo.height} loading="lazy" onError={()=>setFailedPhotos(current=>new Set(current).add(photo.id))}/>)}</div></section>}
    {detail&&<section className="detail-ratings" aria-labelledby="detail-rating-title"><h2 id="detail-rating-title">大家的评分</h2>{detail.ratingSummary.count?<><p className="detail-rating-average"><Star size={20} fill="currentColor" aria-hidden="true"/><strong>{detail.ratingSummary.average?.toFixed(1)}</strong><span>{detail.ratingSummary.count} 个评分</span></p><ol className="rating-distribution">{[5,4,3,2,1].map(score=><li key={score}><span>{score} 星</span><span className="rating-meter"><span style={{width:`${detail.ratingSummary.count?detail.ratingSummary.distribution[String(score) as keyof typeof detail.ratingSummary.distribution]/detail.ratingSummary.count*100:0}%`}}/></span><span>{detail.ratingSummary.distribution[String(score) as keyof typeof detail.ratingSummary.distribution]}</span></li>)}</ol></>:<p className="quiet-note">暂无评分</p>}</section>}
    {!!detail?.mealsLast30Days&&<p className="detail-recent-meals">近30天有 {detail.mealsLast30Days} 次用餐记录</p>}
    {authenticated&&<section className="detail-personal" aria-labelledby="detail-personal-title"><h2 id="detail-personal-title">你的记录</h2>{personal?<><p>我吃过 {personal.mealCount} 次</p>{personal.lastMealAt&&<p><Clock3 size={16} aria-hidden="true"/>最近一次：{formatMealMoment(personal.lastMealAt, timezone)}</p>}{personal.rating?.status==='active'&&<p>我的评分：{personal.rating.score} 星</p>}</>:<p role="status">{personalError?'个人记录暂时无法加载。':'正在加载个人记录…'}{personalError&&<button className="text-button" onClick={()=>setPersonalRetry(value=>value+1)}>重试</button>}</p>}</section>}
    {authenticated&&detail&&!unavailable&&<div className="detail-contributions"><details><summary>补充 / 纠正菜品信息</summary><ContributionForm kind="offering_correction" offeringId={offering.id}/></details><details><summary>补充窗口位置或照片</summary><ContributionForm kind="stall_wayfinding" stallId={offering.stallId} withPhoto/></details></div>}
    <div className="detail-actions">{detail&&<button className="primary-button" onClick={()=>onRecord(detail.offering)}>记录这餐</button>}<Link className="secondary-button" to="/">帮我选一餐</Link><button className="secondary-button" aria-pressed={favorite} disabled={favoriteBusy||unavailable} onClick={()=>detail&&onFavorite(detail.offering)}><Heart size={18} fill={favorite?'currentColor':'none'} aria-hidden="true"/>{favorite?'取消收藏':'收藏'}</button>{authenticated&&detail&&<button className="text-button" onClick={()=>onRate(detail.offering)}>{personal?.rating?.status==='active'?'修改我的评分':'给这道菜评分'}</button>}</div>
  </article>;
}
