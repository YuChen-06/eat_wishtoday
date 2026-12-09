import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { createApp } from './app.js';

describe('admin operations API',()=>{
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??process.env.DATABASE_URL});
 const schoolId=randomUUID(),userId=randomUUID(),campusId=randomUUID(),canteenId=randomUUID(),floorId=randomUUID(),stallNorth=randomUUID(),stallSouth=randomUUID(),dishAlpha=randomUUID(),dishZebra=randomUUID(),dishNoPrice=randomUUID(),dishAggregate=randomUUID(),offeringAlpha=randomUUID(),offeringZebra=randomUUID(),offeringNoPrice=randomUUID(),offeringAggregate=randomUUID();
 let app:ReturnType<typeof createApp>;
 let mediaDirectory='';
 beforeAll(async()=>{
  mediaDirectory=await mkdtemp(path.join(tmpdir(),'eat-ops-media-test-'));process.env.MEDIA_LOCAL_DIR=mediaDirectory;
  await pool.query("INSERT INTO schools(id,code,name,timezone) VALUES($1,$2,'Operations test','Asia/Shanghai')",[schoolId,schoolId]);
  await pool.query("INSERT INTO users(id,school_id,nickname) VALUES($1,$2,'Operator')",[userId,schoolId]);
  await pool.query("INSERT INTO campuses(id,school_id,slug,name) VALUES($1,$2,'main','Main')",[campusId,schoolId]);
  await pool.query("INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,'main','Main Canteen')",[canteenId,schoolId,campusId]);
  await pool.query("INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,'1F')",[floorId,schoolId,canteenId]);
  await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,'north','Window North'),($4,$2,$3,'south','Window South')",[stallNorth,schoolId,floorId,stallSouth]);
  await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Alpha Noodles'),($3,$2,'Zebra Rice'),($4,$2,'No Price'),($5,$2,'Aggregate Dish')",[dishAlpha,schoolId,dishZebra,dishNoPrice,dishAggregate]);
  await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4),($5,$2,$6,$7),($8,$2,$9,$4),($10,$2,$11,$4)",[offeringAlpha,schoolId,dishAlpha,stallNorth,offeringZebra,dishZebra,stallSouth,offeringNoPrice,dishNoPrice,offeringAggregate,dishAggregate]);
  await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,12.00,'CNY',now()-interval '2 hours'),($2,5.00,'CNY',now()-interval '1 hour'),($3,7.00,'CNY',now()-interval '3 hours')",[offeringAlpha,offeringZebra,offeringAggregate]);
  app=createApp({pool,schoolId,resolvePrincipal:()=>({id:userId,schoolId})});await app.ready();
 });
 afterAll(async()=>{
  await app?.close();
  await pool.query('DELETE FROM submissions WHERE school_id=$1',[schoolId]);await pool.query('DELETE FROM announcements WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);
  await pool.query('DELETE FROM admin_audit_events WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM price_history WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM availability_exceptions WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM offering_schedules WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM offerings WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM dishes WHERE school_id=$1',[schoolId]);
  for(const table of ['stalls','floors','canteens','campuses'])await pool.query(`DELETE FROM ${table} WHERE school_id=$1`,[schoolId]);
  await pool.query('DELETE FROM users WHERE id=$1',[userId]);await pool.query('DELETE FROM schools WHERE id=$1',[schoolId]);await pool.end();await rm(mediaDirectory,{recursive:true,force:true});delete process.env.MEDIA_LOCAL_DIR;
 });
 async function grant(scope:string='school',id:string|null=null){
  await pool.query(`INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind,campus_id,canteen_id,stall_id) SELECT $1,id,$2,$3,$4,$5,$6 FROM roles WHERE code='catalog_manager'`,[userId,schoolId,scope,scope==='campus'?id:null,scope==='canteen'?id:null,scope==='stall'?id:null]);
 }
 async function resetGrant(scope:string='school',id:string|null=null){await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant(scope,id);}
 async function collect(url:string){
  const ids:string[]=[];let cursor:string|null=null;
  do{
   const page=await app.inject({url:`${url}${url.includes('?')?'&':'?'}limit=1${cursor?`&cursor=${cursor}`:''}`});
   expect(page.statusCode,page.body).toBe(200);const body=page.json();expect(body.items.length).toBeLessThanOrEqual(1);ids.push(...body.items.map((row:any)=>row.id));cursor=body.nextCursor;
  }while(cursor);
  return ids;
 }

 it('sorts catalog resources with sort-scoped keyset cursors and includes offering context',async()=>{
  await resetGrant();
  const sortA=randomUUID(),sortB=randomUUID(),sortC=randomUUID();
  await pool.query("INSERT INTO campuses(id,school_id,slug,name,sort_order) VALUES($1,$4,'sort-aa','sort-aa',11),($2,$4,'sort-bb','sort-bb',12),($3,$4,'sort-cc','sort-cc',13)",[sortA,sortB,sortC,schoolId]);
  const ascending=await collect('/api/v1/admin/catalog/campuses?sort=sortOrder');
  expect(ascending.indexOf(sortA)).toBeLessThan(ascending.indexOf(sortB));expect(ascending.indexOf(sortB)).toBeLessThan(ascending.indexOf(sortC));
  const descending=await collect('/api/v1/admin/catalog/campuses?sort=-sortOrder');
  expect(descending.indexOf(sortC)).toBeLessThan(descending.indexOf(sortB));expect(descending.indexOf(sortB)).toBeLessThan(descending.indexOf(sortA));
  const names=await collect('/api/v1/admin/catalog/campuses?sort=name');
  expect(names.indexOf(sortA)).toBeLessThan(names.indexOf(sortB));expect(names.indexOf(sortB)).toBeLessThan(names.indexOf(sortC));
  const first=await app.inject({url:'/api/v1/admin/catalog/campuses?sort=name&limit=1'});
  expect(first.json().nextCursor).toBeTruthy();
  const crossSort=await app.inject({url:`/api/v1/admin/catalog/campuses?sort=sortOrder&cursor=${first.json().nextCursor}`});
  expect(crossSort.statusCode).toBe(400);expect(crossSort.json().code).toBe('invalid_cursor');
  expect((await app.inject({url:'/api/v1/admin/catalog/campuses?sort=slug'})).json().code).toBe('invalid_filter');
  expect((await app.inject({url:'/api/v1/admin/catalog/floors?sort=name'})).statusCode).toBe(422);
  expect((await app.inject({url:'/api/v1/admin/catalog/floors?sort=label'})).statusCode).toBe(200);
  expect((await app.inject({url:'/api/v1/admin/catalog/offerings?sort=canteenName'})).statusCode).toBe(422);
  const offerings=await app.inject({url:'/api/v1/admin/catalog/offerings'});
  expect(offerings.statusCode,offerings.body).toBe(200);
  const byId=new Map(offerings.json().items.map((row:any)=>[row.id,row]));
  expect(byId.get(offeringZebra)).toMatchObject({dishName:'Zebra Rice',stallName:'Window South',canteenName:'Main Canteen',campusId,currentPrice:'5.00'});
  expect(byId.get(offeringAlpha)).toMatchObject({dishName:'Alpha Noodles',stallName:'Window North',currentPrice:'12.00'});
  expect(byId.get(offeringNoPrice)).toMatchObject({currentPrice:null});
  const byDish=await collect('/api/v1/admin/catalog/offerings?sort=dishName');
  expect(byDish.indexOf(offeringAlpha)).toBeLessThan(byDish.indexOf(offeringZebra));
  const byPrice=await collect('/api/v1/admin/catalog/offerings?sort=price');
  expect(byPrice.indexOf(offeringZebra)).toBeLessThan(byPrice.indexOf(offeringAggregate));expect(byPrice.indexOf(offeringAggregate)).toBeLessThan(byPrice.indexOf(offeringAlpha));expect(byPrice.indexOf(offeringAlpha)).toBeLessThan(byPrice.indexOf(offeringNoPrice));
  const dishSearch=await app.inject({url:'/api/v1/admin/catalog/offerings?q=Zebra'});
  expect(dishSearch.json().items.map((row:any)=>row.id)).toContain(offeringZebra);
  const stallSearch=await app.inject({url:'/api/v1/admin/catalog/offerings?q=Window%20South'});
  expect(stallSearch.json().items.map((row:any)=>row.id)).toContain(offeringZebra);
  const idSearch=await app.inject({url:`/api/v1/admin/catalog/offerings?q=${offeringZebra}`});
  expect(idSearch.json().items.map((row:any)=>row.id)).toContain(offeringZebra);
 });

 it('bulk edits catalog rows in one revision-guarded transaction with stale ids',async()=>{
  await resetGrant();
  const first=await app.inject({method:'POST',url:'/api/v1/admin/catalog/dishes',payload:{name:'Bulk One'}});
  const second=await app.inject({method:'POST',url:'/api/v1/admin/catalog/dishes',payload:{name:'Bulk Two'}});
  expect(first.statusCode,first.body).toBe(201);expect(second.statusCode,second.body).toBe(201);
  const revisionBefore=Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision);
  const bulk=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:first.json().id,revision:1,changes:{enabled:false}},{id:second.json().id,revision:1,changes:{archived:true}}]}});
  expect(bulk.statusCode,bulk.body).toBe(200);
  expect(bulk.json().items).toHaveLength(2);
  expect(bulk.json().items.map((row:any)=>row.id)).toEqual([first.json().id,second.json().id]);
  expect(bulk.json().items[0]).toMatchObject({id:first.json().id,revision:2,enabled:false});
  expect(bulk.json().items[1]).toMatchObject({id:second.json().id,revision:2});expect(bulk.json().items[1].archivedAt).toBeTruthy();
  expect(Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision)).toBe(revisionBefore+1);
  const audits=await pool.query("SELECT action FROM admin_audit_events WHERE school_id=$1 AND resource_id=ANY($2::uuid[]) AND action IN ('archive','disable') ORDER BY action",[schoolId,[first.json().id,second.json().id]]);
  expect(audits.rows.map(row=>row.action)).toEqual(['archive','disable']);
  const stale=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:first.json().id,revision:1,changes:{enabled:true}},{id:second.json().id,revision:1,changes:{enabled:true}}]}});
  expect(stale.statusCode).toBe(412);expect(stale.json().code).toBe('revision_mismatch');expect(stale.json().staleIds).toEqual([first.json().id,second.json().id]);
  const mixed=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:first.json().id,revision:2,changes:{enabled:true}},{id:second.json().id,revision:1,changes:{enabled:true}}]}});
  expect(mixed.statusCode).toBe(412);expect(mixed.json().staleIds).toEqual([second.json().id]);
  const untouched=(await pool.query('SELECT enabled,revision FROM dishes WHERE id=$1',[first.json().id])).rows[0];
  expect(untouched).toMatchObject({enabled:false,revision:2});
  await resetGrant('stall',stallNorth);
  const forbidden=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:first.json().id,revision:2,changes:{enabled:true}}]}});
  expect(forbidden.statusCode).toBe(403);
  await resetGrant();
  const duplicate=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:first.json().id,revision:2,changes:{enabled:true}},{id:first.json().id,revision:2,changes:{enabled:false}}]}});
  expect(duplicate.statusCode).toBe(422);
  const tooMany=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:Array.from({length:101},()=>({id:randomUUID(),revision:1,changes:{enabled:true}}))}});
  expect(tooMany.statusCode).toBe(422);
  const unknownResource=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/unknown',payload:{items:[{id:first.json().id,revision:2,changes:{enabled:true}}]}});
  expect(unknownResource.statusCode).toBe(404);expect(unknownResource.json().code).toBe('catalog_resource_not_found');
  const missing=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/dishes',payload:{items:[{id:randomUUID(),revision:1,changes:{enabled:true}}]}});
  expect(missing.statusCode).toBe(404);
  expect(Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision)).toBe(revisionBefore+1);
 });

 it('returns no current price after switching a fixed offering to variable',async()=>{
  await resetGrant();
  const changed=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${offeringAlpha}`,headers:{'if-match':'"1"'},payload:{pricingMode:'variable'}});
  expect(changed.statusCode,changed.body).toBe(200);
  expect(changed.json()).toMatchObject({id:offeringAlpha,pricingMode:'variable',revision:2,currentPrice:null});
  const closed=(await pool.query('SELECT valid_until FROM price_history WHERE offering_id=$1',[offeringAlpha])).rows[0];
  expect(closed.valid_until).toBeTruthy();
  const listed=await app.inject({url:`/api/v1/admin/catalog/offerings?dishId=${dishAlpha}`});
  expect(listed.json().items.find((row:any)=>row.id===offeringAlpha)).toMatchObject({pricingMode:'variable',currentPrice:null});
 });

 it('returns the first availability pages for prices, schedules and exceptions',async()=>{
  await resetGrant();
  await pool.query('DELETE FROM price_history WHERE offering_id=$1',[offeringAggregate]);
  await pool.query(`INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) SELECT $1,(7.00+g*0.01)::numeric(12,2),'CNY',now()-make_interval(mins=>g+1),now()-make_interval(mins=>g)-interval '1 second' FROM generate_series(0,50) g`,[offeringAggregate]);
  await pool.query("INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight) VALUES($1,1,600,660,false)",[offeringAggregate]);
  await pool.query("INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES($1,current_date,700,800,'closed')",[offeringAggregate]);
  const availability=await app.inject({url:`/api/v1/admin/offerings/${offeringAggregate}/availability`});
  expect(availability.statusCode,availability.body).toBe(200);
  const body=availability.json();
  expect(body.prices.items).toHaveLength(50);expect(body.prices.nextCursor).toBeTruthy();expect(body.prices.items[0]).toMatchObject({offeringId:offeringAggregate,currency:'CNY'});
  expect(body.schedules.items).toEqual([expect.objectContaining({weekday:1,startMinute:600,endMinute:660,effectiveFrom:null,effectiveUntil:null})]);
  expect(body.exceptions.items).toEqual([expect.objectContaining({startMinute:700,endMinute:800,kind:'closed'})]);
  expect(body.schedules.nextCursor).toBeNull();expect(body.exceptions.nextCursor).toBeNull();
  const nextPage=await app.inject({url:`/api/v1/admin/offerings/${offeringAggregate}/prices?limit=50&cursor=${encodeURIComponent(body.prices.nextCursor)}`});
  expect(nextPage.statusCode,nextPage.body).toBe(200);expect(nextPage.json().items).toHaveLength(1);expect(nextPage.json().nextCursor).toBeNull();
  await resetGrant('stall',stallSouth);
  expect((await app.inject({url:`/api/v1/admin/offerings/${offeringAggregate}/availability`})).statusCode).toBe(403);
  await resetGrant();
  expect((await app.inject({url:`/api/v1/admin/offerings/${randomUUID()}/availability`})).statusCode).toBe(404);
 });

 it('pages admin submissions by created_at keyset with filter-scoped cursors',async()=>{
  await resetGrant();
  const ids=[randomUUID(),randomUUID(),randomUUID()];
  for(const [index,id] of ids.entries())await pool.query("INSERT INTO submissions(id,school_id,submitter_id,idempotency_key,request_digest,kind,message,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'product_feedback',$6,now()-make_interval(mins=>$7),now()-make_interval(mins=>$7))",[id,schoolId,userId,`ops-submission-${index}-0000`,'a'.repeat(64),`反馈 ${index}`,index]);
  const firstPage=await app.inject({url:'/api/v1/admin/submissions?kind=product_feedback&limit=2'});
  expect(firstPage.statusCode,firstPage.body).toBe(200);expect(firstPage.json().items).toHaveLength(2);expect(firstPage.json().nextCursor).toBeTruthy();
  const secondPage=await app.inject({url:`/api/v1/admin/submissions?kind=product_feedback&limit=2&cursor=${encodeURIComponent(firstPage.json().nextCursor)}`});
  expect(secondPage.statusCode,secondPage.body).toBe(200);expect(secondPage.json().items).toHaveLength(1);expect(secondPage.json().nextCursor).toBeNull();
  const seen=[...firstPage.json().items,...secondPage.json().items].map((row:any)=>row.id);
  expect(new Set(seen).size).toBe(3);
  expect(Date.parse(firstPage.json().items[0].createdAt)).toBeGreaterThanOrEqual(Date.parse(firstPage.json().items[1].createdAt));
  const crossFilter=await app.inject({url:`/api/v1/admin/submissions?kind=stall_wayfinding&cursor=${encodeURIComponent(firstPage.json().nextCursor)}`});
  expect(crossFilter.statusCode).toBe(400);expect(crossFilter.json().code).toBe('invalid_cursor');
  expect((await app.inject({url:'/api/v1/admin/submissions?cursor=not-a-cursor'})).json().code).toBe('invalid_cursor');
  const accepted=await app.inject({url:'/api/v1/admin/submissions?status=accepted'});
  expect(accepted.json().items).toEqual([]);expect(accepted.json().nextCursor).toBeNull();
 });

 it('archives announcements and excludes them from public and default admin lists',async()=>{
  await resetGrant();
  const create=async(title:string,campus:string|null=campusId)=>{const result=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:campus,title,message:'公告内容',enabled:true,startsAt:null,endsAt:null,ctaLabel:null,ctaPath:null}});expect(result.statusCode,result.body).toBe(201);return result;};
  const first=await create('第一条公告');
  expect(first.json().archivedAt).toBeNull();
  const activeBefore=await app.inject({url:`/api/v1/announcements?campusId=${campusId}`});
  expect(activeBefore.json()).toMatchObject({id:first.json().id});
  const noIfMatch=await app.inject({method:'POST',url:`/api/v1/admin/announcements/${first.json().id}/archive`});
  expect(noIfMatch.statusCode).toBe(428);
  expect((await app.inject({method:'POST',url:`/api/v1/admin/announcements/${first.json().id}/archive`,headers:{'if-match':'"99"'}})).statusCode).toBe(412);
  const archived=await app.inject({method:'POST',url:`/api/v1/admin/announcements/${first.json().id}/archive`,headers:{'if-match':first.headers.etag}});
  expect(archived.statusCode,archived.body).toBe(200);expect(archived.headers.etag).toBe('"2"');expect(archived.json()).toMatchObject({id:first.json().id,enabled:false,revision:2});expect(archived.json().archivedAt).toBeTruthy();
  expect((await app.inject({url:`/api/v1/announcements?campusId=${campusId}`})).json()).toBeNull();
  const defaultList=await app.inject({url:'/api/v1/admin/announcements'});
  expect(defaultList.json().items.map((row:any)=>row.id)).not.toContain(first.json().id);
  const archivedList=await app.inject({url:'/api/v1/admin/announcements?archived=true'});
  expect(archivedList.json().items.map((row:any)=>row.id)).toContain(first.json().id);
  expect(archivedList.json().items.every((row:any)=>row.archivedAt)).toBe(true);
  const second=await create('第二条公告');const third=await create('第三条公告');
  const paged=await app.inject({url:'/api/v1/admin/announcements?limit=1'});
  expect(paged.json().nextCursor).toBeTruthy();
  const crossArchived=await app.inject({url:`/api/v1/admin/announcements?archived=true&cursor=${encodeURIComponent(paged.json().nextCursor)}`});
  expect(crossArchived.statusCode).toBe(400);expect(crossArchived.json().code).toBe('invalid_cursor');
  expect((await app.inject({url:'/api/v1/admin/announcements?archived=maybe'})).statusCode).toBe(422);
  const secondArchived=await app.inject({method:'POST',url:`/api/v1/admin/announcements/${second.json().id}/archive`,headers:{'if-match':second.headers.etag}});
  expect(secondArchived.statusCode,secondArchived.body).toBe(200);
  const archivedFirstPage=await app.inject({url:'/api/v1/admin/announcements?archived=true&limit=1'});
  expect(archivedFirstPage.json().items).toHaveLength(1);expect(archivedFirstPage.json().nextCursor).toBeTruthy();
  const archivedSecondPage=await app.inject({url:`/api/v1/admin/announcements?archived=true&limit=1&cursor=${encodeURIComponent(archivedFirstPage.json().nextCursor)}`});
  expect(archivedSecondPage.json().items).toHaveLength(1);expect(archivedSecondPage.json().nextCursor).toBeNull();
  expect(new Set([...archivedFirstPage.json().items,...archivedSecondPage.json().items].map((row:any)=>row.id)).size).toBe(2);
  expect((await app.inject({method:'POST',url:`/api/v1/admin/announcements/${randomUUID()}/archive`,headers:{'if-match':'"1"'}})).statusCode).toBe(404);
  const otherCampus=randomUUID();
  await pool.query("INSERT INTO campuses(id,school_id,slug,name) VALUES($1,$2,'other','Other campus')",[otherCampus,schoolId]);
  await resetGrant('campus',otherCampus);
  expect((await app.inject({method:'POST',url:`/api/v1/admin/announcements/${third.json().id}/archive`,headers:{'if-match':third.headers.etag}})).statusCode).toBe(403);
  await resetGrant();
  const remaining=await app.inject({url:'/api/v1/admin/announcements'});
  expect(remaining.json().items.map((row:any)=>row.id)).toContain(third.json().id);expect(remaining.json().items.map((row:any)=>row.id)).not.toContain(second.json().id);
  const thirdArchived=await app.inject({method:'POST',url:`/api/v1/admin/announcements/${third.json().id}/archive`,headers:{'if-match':third.headers.etag}});
  expect(thirdArchived.statusCode,thirdArchived.body).toBe(200);expect(thirdArchived.headers.etag).toBe('"2"');
  expect((await app.inject({method:'POST',url:`/api/v1/admin/announcements/${third.json().id}/restore`})).statusCode).toBe(428);
  expect((await app.inject({method:'POST',url:`/api/v1/admin/announcements/${third.json().id}/restore`,headers:{'if-match':'"9"'}})).statusCode).toBe(412);
  const restored=await app.inject({method:'POST',url:`/api/v1/admin/announcements/${third.json().id}/restore`,headers:{'if-match':thirdArchived.headers.etag}});
  expect(restored.statusCode,restored.body).toBe(200);expect(restored.headers.etag).toBe('"3"');expect(restored.json()).toMatchObject({id:third.json().id,enabled:false,revision:3,archivedAt:null});
  const afterRestore=await app.inject({url:'/api/v1/admin/announcements'});
  expect(afterRestore.json().items.map((row:any)=>row.id)).toContain(third.json().id);
  expect((await app.inject({url:'/api/v1/admin/announcements?archived=true'})).json().items.map((row:any)=>row.id)).not.toContain(third.json().id);
  expect((await app.inject({url:'/api/v1/announcements'})).json()).toBeNull();
  expect((await pool.query("SELECT action FROM admin_audit_events WHERE school_id=$1 AND resource_id=$2 AND action='restore'",[schoolId,third.json().id])).rowCount).toBe(1);
 });

 it('preserves microsecond timestamp cursor boundaries',async()=>{
  await resetGrant();
  const microOld=randomUUID(),microNew=randomUUID();
  for(const [id,at,key] of [[microOld,'2020-01-01T00:00:00.123456Z','micro-old-0000'],[microNew,'2020-01-01T00:00:00.123999Z','micro-new-0000']] as const)await pool.query("INSERT INTO submissions(id,school_id,submitter_id,idempotency_key,request_digest,kind,message,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'product_feedback','微秒游标',$6::timestamptz,$6::timestamptz)",[id,schoolId,userId,key,'b'.repeat(64),at]);
  const submissionFirst=await app.inject({url:'/api/v1/admin/submissions?kind=product_feedback&limit=4'});
  expect(submissionFirst.statusCode,submissionFirst.body).toBe(200);expect(submissionFirst.json().items).toHaveLength(4);expect(submissionFirst.json().items.every((row:any)=>!('cursorAt' in row))).toBe(true);
  const submissionSecond=await app.inject({url:`/api/v1/admin/submissions?kind=product_feedback&limit=4&cursor=${encodeURIComponent(submissionFirst.json().nextCursor)}`});
  expect(submissionSecond.statusCode,submissionSecond.body).toBe(200);expect(submissionSecond.json().items.map((row:any)=>row.id)).toEqual([microOld]);
  expect(submissionSecond.json().nextCursor).toBeNull();
  const create=async(title:string)=>{const result=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:null,title,message:'公告内容',enabled:true,startsAt:null,endsAt:null,ctaLabel:null,ctaPath:null}});expect(result.statusCode,result.body).toBe(201);return result.json().id;};
  const announcementOld=await create('微秒旧公告'),announcementNew=await create('微秒新公告');
  await pool.query("UPDATE announcements SET updated_at=$2::timestamptz WHERE id=$1",[announcementOld,'2030-01-01T00:00:00.123456Z']);
  await pool.query("UPDATE announcements SET updated_at=$2::timestamptz WHERE id=$1",[announcementNew,'2030-01-01T00:00:00.123999Z']);
  const announcementFirst=await app.inject({url:'/api/v1/admin/announcements?limit=1'});
  expect(announcementFirst.json().items.map((row:any)=>row.id)).toEqual([announcementNew]);
  const announcementSecond=await app.inject({url:`/api/v1/admin/announcements?limit=1&cursor=${encodeURIComponent(announcementFirst.json().nextCursor)}`});
  expect(announcementSecond.statusCode,announcementSecond.body).toBe(200);expect(announcementSecond.json().items.map((row:any)=>row.id)).toEqual([announcementOld]);
  const microDish=randomUUID(),microOffering=randomUUID();
  await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Micro Dish')",[microDish,schoolId]);
  await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)",[microOffering,schoolId,microDish,stallNorth]);
  await pool.query(`INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) SELECT $1,(1+g)::numeric,'CNY',timestamptz '2020-01-02 00:00:00+00'+make_interval(secs=>g),timestamptz '2020-01-02 00:00:01+00'+make_interval(secs=>g) FROM generate_series(0,48) g`,[microOffering]);
  await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) VALUES($1,100,'CNY','2020-01-01T00:00:00.123456Z','2020-01-01T00:00:00.123999Z'),($1,101,'CNY','2020-01-01T00:00:00.123999Z','2020-01-01T00:00:00.124000Z')",[microOffering]);
  const priceFirst=await app.inject({url:`/api/v1/admin/offerings/${microOffering}/prices?limit=50`});
  expect(priceFirst.statusCode,priceFirst.body).toBe(200);expect(priceFirst.json().items).toHaveLength(50);expect(priceFirst.json().nextCursor).toBeTruthy();expect(priceFirst.json().items.every((row:any)=>!('cursorAt' in row))).toBe(true);
  const priceSecond=await app.inject({url:`/api/v1/admin/offerings/${microOffering}/prices?limit=50&cursor=${encodeURIComponent(priceFirst.json().nextCursor)}`});
  expect(priceSecond.statusCode,priceSecond.body).toBe(200);expect(priceSecond.json().items.map((row:any)=>row.amount)).toEqual(['100.00']);expect(priceSecond.json().nextCursor).toBeNull();
  const aggregate=await app.inject({url:`/api/v1/admin/offerings/${microOffering}/availability`});
  expect(aggregate.statusCode,aggregate.body).toBe(200);expect(aggregate.json().prices.items).toHaveLength(50);expect(aggregate.json().prices.nextCursor).toBeTruthy();
  const aggregateSecond=await app.inject({url:`/api/v1/admin/offerings/${microOffering}/prices?limit=50&cursor=${encodeURIComponent(aggregate.json().prices.nextCursor)}`});
  expect(aggregateSecond.statusCode,aggregateSecond.body).toBe(200);expect(aggregateSecond.json().items.map((row:any)=>row.amount)).toEqual(['100.00']);
 });

 it('paginates audit events by exact timestamp and descending UUID',async()=>{
  await resetGrant('stall',stallNorth);
  const newestHigh='00000000-0000-4000-8000-000000000002';
  const newestLow='00000000-0000-4000-8000-000000000001';
  const older='00000000-0000-4000-8000-000000000003';
  const latestAt='2030-01-01T16:00:00.123999Z',olderAt='2030-01-01T16:00:00.123456Z';
  await pool.query(`INSERT INTO admin_audit_events(id,school_id,actor_user_id,action,resource_type,resource_id,campus_id,canteen_id,stall_id,request_id,occurred_at)
    SELECT event.id,$1,$2,'update','offering',$3,$4,$5,event.stall_id,'audit-cursor-test',event.occurred_at
    FROM unnest($6::uuid[],$7::uuid[],$8::timestamptz[]) AS event(id,stall_id,occurred_at)`,
  [schoolId,userId,offeringAlpha,campusId,canteenId,[older,newestLow,newestHigh,randomUUID()],[stallNorth,stallNorth,stallNorth,stallSouth],[olderAt,latestAt,latestAt,latestAt]]);
  const url=`/api/v1/admin/audit?actorId=${userId}&resourceType=offering&action=update&fromDate=2030-01-02&toDate=2030-01-02&limit=1`;
  let cursor:string|null=null;
  for(const id of [newestHigh,newestLow,older]){
   const page=await app.inject({url:cursor?`${url}&cursor=${encodeURIComponent(cursor)}`:url});
   expect(page.statusCode,page.body).toBe(200);
   const body=page.json();
   expect(body.items.map((row:any)=>row.id)).toEqual([id]);
   expect(body.items[0].occurredAt).toBe('2030-01-01T16:00:00.123Z');
   expect(body.items[0]).not.toHaveProperty('cursorAt');
   cursor=body.nextCursor;
   if(id!==older)expect(cursor).toBeTruthy();
  }
  expect(cursor).toBeNull();
 });

 it('documents the new admin routes and ETags',async()=>{
  const openApi=await app.inject({url:'/openapi.json'});expect(openApi.statusCode).toBe(200);
  const paths=openApi.json().paths;
  expect(paths['/api/v1/admin/catalog/{resource}'].get.parameters.some((parameter:any)=>parameter.name==='sort')).toBe(true);
  expect(paths['/api/v1/admin/catalog/{resource}'].patch).toBeTruthy();
  expect(paths['/api/v1/admin/offerings/{offeringId}/availability'].get).toBeTruthy();
  expect(paths['/api/v1/admin/submissions'].get).toBeTruthy();
  expect(paths['/api/v1/admin/announcements/{id}/archive'].post.responses['200'].headers.ETag).toBeTruthy();
  expect(paths['/api/v1/admin/announcements/{id}/restore'].post.responses['200'].headers.ETag).toBeTruthy();
 });
});
