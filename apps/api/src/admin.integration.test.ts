import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { localDateAt } from '@eat/decision-engine';
import { createApp } from './app.js';

function shiftDate(value:string,days:number){const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
function localInstant(timezone:string,date:string,hour:number,minute:number){
 const target=Date.parse(`${date}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00Z`);let guess=target;
 const format=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 for(let pass=0;pass<3;pass++){const parts=Object.fromEntries(format.formatToParts(new Date(guess)).map(part=>[part.type,part.value]));const actual=Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);guess+=target-actual;}
 return new Date(guess).toISOString();
}

describe('application-owned catalog grants',()=>{
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??process.env.DATABASE_URL});
 const schoolId=randomUUID(),foreignSchoolId=randomUUID(),userId=randomUUID(),otherUserId=randomUUID(),campusId=randomUUID(),canteenId=randomUUID(),floorId=randomUUID(),stallId=randomUUID(),otherStallId=randomUUID(),foreignStallId=randomUUID(),foreignCampusId=randomUUID(),foreignCanteenId=randomUUID(),foreignFloorId=randomUUID(),dishId=randomUUID(),newDishId=randomUUID(),otherDishId=randomUUID(),offeringId=randomUUID(),otherOfferingId=randomUUID();
 let app:ReturnType<typeof createApp>;
 let mediaDirectory='';
 beforeAll(async()=>{
  mediaDirectory=await mkdtemp(path.join(tmpdir(),'eat-media-test-'));process.env.MEDIA_LOCAL_DIR=mediaDirectory;
  await pool.query("INSERT INTO schools(id,code,name,timezone) VALUES($1,$2,'Admin test','Asia/Shanghai')",[schoolId,schoolId]);
  await pool.query("INSERT INTO schools(id,code,name,timezone) VALUES($1,$2,'Foreign test','Asia/Shanghai')",[foreignSchoolId,foreignSchoolId]);
  await pool.query("INSERT INTO users(id,school_id,nickname) VALUES($1,$2,'Editor')",[userId,schoolId]);
  await pool.query("INSERT INTO users(id,school_id,nickname) VALUES($1,$2,'Other user')",[otherUserId,schoolId]);
  await pool.query("INSERT INTO campuses(id,school_id,slug,name) VALUES($1,$2,'main','Main')",[campusId,schoolId]);
  await pool.query("INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,'main','Main')",[canteenId,schoolId,campusId]);
  await pool.query("INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,'1F')",[floorId,schoolId,canteenId]);
  await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,'one','One'),($4,$2,$3,'two','Two')",[stallId,schoolId,floorId,otherStallId]);
  await pool.query("INSERT INTO campuses(id,school_id,slug,name) VALUES($1,$2,'foreign','Foreign campus')",[foreignCampusId,foreignSchoolId]);await pool.query("INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,'foreign','Foreign canteen')",[foreignCanteenId,foreignSchoolId,foreignCampusId]);await pool.query("INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,'1F')",[foreignFloorId,foreignSchoolId,foreignCanteenId]);await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,'foreign','Foreign stall')",[foreignStallId,foreignSchoolId,foreignFloorId]);
  await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Dish')",[dishId,schoolId]);
  await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Second Dish')",[newDishId,schoolId]);
  await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Other Dish')",[otherDishId,schoolId]);
  await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)",[offeringId,schoolId,dishId,stallId]);
  await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)",[otherOfferingId,schoolId,otherDishId,otherStallId]);
  app=createApp({pool,schoolId,resolvePrincipal:()=>({id:userId,schoolId})});await app.ready();
 });
 afterAll(async()=>{
  await app?.close();
  await pool.query('DELETE FROM submissions WHERE school_id=$1',[schoolId]);await pool.query('DELETE FROM announcements WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);
  await pool.query('DELETE FROM admin_audit_events WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM dish_media WHERE school_id=$1',[schoolId]);await pool.query('DELETE FROM stall_media WHERE school_id=$1',[schoolId]);await pool.query('DELETE FROM offering_media WHERE school_id=$1',[schoolId]);await pool.query('DELETE FROM media WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM price_history WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM availability_exceptions WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM offering_schedules WHERE offering_id IN (SELECT id FROM offerings WHERE school_id=$1)',[schoolId]);
  await pool.query('DELETE FROM offerings WHERE school_id=$1',[schoolId]);
  await pool.query('DELETE FROM dishes WHERE school_id=$1',[schoolId]);
  for(const table of ['stalls','floors','canteens','campuses'])for(const id of [schoolId,foreignSchoolId])await pool.query(`DELETE FROM ${table} WHERE school_id=$1`,[id]);
  await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[userId,otherUserId]]);await pool.query('DELETE FROM schools WHERE id=ANY($1::uuid[])',[[schoolId,foreignSchoolId]]);await pool.end();await rm(mediaDirectory,{recursive:true,force:true});delete process.env.MEDIA_LOCAL_DIR;
 });
 async function grant(scope:string='school',id:string|null=null){
  await pool.query(`INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind,campus_id,canteen_id,stall_id) SELECT $1,id,$2,$3,$4,$5,$6 FROM roles WHERE code='catalog_manager'`,[userId,schoolId,scope,scope==='campus'?id:null,scope==='canteen'?id:null,scope==='stall'?id:null]);
 }
 function multipart(bytes:Buffer,type:string){const boundary='eat-media-test-boundary';return {payload:Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.png"\r\nContent-Type: ${type}\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)]),headers:{'content-type':`multipart/form-data; boundary=${boundary}`}};}
 function csvUpload(text:string){const boundary='eat-catalog-csv-boundary';return {payload:Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="catalog.csv"\r\nContent-Type: text/csv\r\n\r\n`),Buffer.from(text),Buffer.from(`\r\n--${boundary}--\r\n`)]),headers:{'content-type':`multipart/form-data; boundary=${boundary}`}};}
 it('returns 401, then 403 without grant; scopes writes to actual resource ancestry',async()=>{
  const denied=createApp({pool,schoolId});await denied.ready();
  const unauthenticated=await denied.inject({method:'GET',url:'/api/v1/admin/catalog/campuses'});
  expect(unauthenticated.statusCode).toBe(401);expect(unauthenticated.headers['content-type']).toContain('application/problem+json');await denied.close();
  const forbidden=await app.inject({method:'GET',url:'/api/v1/admin/catalog/campuses'});
  expect(forbidden.statusCode).toBe(403);expect(forbidden.json()).toMatchObject({status:403,code:'forbidden'});
  expect((await app.inject({url:'/api/v1/admin/data-quality'})).statusCode).toBe(403);
  expect((await app.inject({url:'/api/v1/admin/audit'})).statusCode).toBe(403);
  await grant('stall',stallId);
  const list=await app.inject({method:'GET',url:'/api/v1/admin/catalog/offerings'});
  expect(list.statusCode).toBe(200);expect(list.json().items.map((row:any)=>row.id)).toEqual([offeringId]);
  const searched=await app.inject({method:'GET',url:`/api/v1/admin/catalog/offerings?q=${offeringId}&enabled=true&archived=false`});
  expect(searched.json().items.map((row:any)=>row.id)).toEqual([offeringId]);
  const cross=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/stalls/${otherStallId}`,headers:{'if-match':'"1"'},payload:{enabled:false}});
  expect(cross.statusCode).toBe(403);
  const create=await app.inject({method:'POST',url:'/api/v1/admin/catalog/offerings',payload:{dishId:newDishId,stallId,enabled:false}});
  expect(create.statusCode).toBe(201);expect(create.json().enabled).toBe(false);
  const created=create.json();
  const missing=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${created.id}`,payload:{enabled:true}});
  expect(missing.statusCode).toBe(428);expect(missing.headers['content-type']).toContain('application/problem+json');
  const enabled=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${created.id}`,headers:{'if-match':create.headers.etag},payload:{enabled:true}});
  expect(enabled.statusCode).toBe(200);expect(enabled.json().enabled).toBe(true);expect(enabled.headers.etag).toBe('"2"');
  const publicCatalog=await app.inject({method:'GET',url:`/api/v1/offerings?stallId=${stallId}`});
  expect(publicCatalog.statusCode).toBe(200);expect(publicCatalog.json().items.some((item:any)=>item.id===created.id)).toBe(true);
  const updated=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${created.id}`,headers:{'if-match':enabled.headers.etag},payload:{archived:true}});
  expect(updated.statusCode).toBe(200);expect(updated.json().archivedAt).toBeTruthy();expect(updated.headers.etag).toBe('"3"');
  const audit=await app.inject({url:`/api/v1/admin/audit?resourceType=offering&limit=20`});
  expect(audit.statusCode,audit.body).toBe(200);
  const changes=audit.json().items.filter((event:any)=>event.resourceId===created.id);
  expect(changes.map((event:any)=>event.action).sort()).toEqual(['archive','create','enable']);
  expect(changes.every((event:any)=>event.metadata.changedFields?.every((field:string)=>!['password','token','secret'].includes(field))!==false)).toBe(true);
  const quality=await app.inject({url:'/api/v1/admin/data-quality?limit=100'});
  expect(quality.statusCode,quality.body).toBe(200);
  const qualityFirstPage=await app.inject({url:'/api/v1/admin/data-quality?limit=1'});
  expect(qualityFirstPage.json().items).toHaveLength(1);
  expect(qualityFirstPage.json().counts.offering_no_image).toBeGreaterThan(0);
  expect(quality.json().items).toEqual(expect.arrayContaining([expect.objectContaining({rule:'stall_no_wayfinding',resourceId:stallId}),expect.objectContaining({rule:'offering_no_current_price',resourceId:offeringId})]));
  expect(quality.json().items.some((issue:any)=>issue.rule.includes('schedule'))).toBe(false);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',otherStallId);
  const outOfScope=await app.inject({url:'/api/v1/admin/audit?resourceType=offering&limit=100'});
  expect(outOfScope.statusCode).toBe(200);expect(outOfScope.json().items.some((event:any)=>event.resourceId===created.id)).toBe(false);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const failed=(await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${created.id}`,headers:{'if-match':'"3"'},payload:{name:'not allowed'}}));
  expect(failed.statusCode).toBe(422);
  expect((await pool.query('SELECT count(*)::int AS count FROM admin_audit_events WHERE school_id=$1 AND resource_id=$2',[schoolId,created.id])).rows[0].count).toBe(3);
  expect((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision).toBe(4);
 });
 it('enforces school scope and rejects cross-school parent identities',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  await pool.query(`CREATE FUNCTION fail_test_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.metadata->>'label'='审计失败测试' THEN RAISE EXCEPTION 'forced audit failure'; END IF; RETURN NEW; END $$`);
  await pool.query('CREATE TRIGGER fail_test_admin_audit BEFORE INSERT ON admin_audit_events FOR EACH ROW EXECUTE FUNCTION fail_test_admin_audit()');
  const auditFailure=await app.inject({method:'POST',url:'/api/v1/admin/catalog/campuses',payload:{slug:'audit-failure',name:'审计失败测试'}});
  expect(auditFailure.statusCode).toBe(500);
  expect((await pool.query("SELECT 1 FROM campuses WHERE school_id=$1 AND slug='audit-failure'",[schoolId])).rowCount).toBe(0);
  await pool.query('DROP TRIGGER fail_test_admin_audit ON admin_audit_events');await pool.query('DROP FUNCTION fail_test_admin_audit()');
  const campus=(await app.inject({method:'POST',url:'/api/v1/admin/catalog/campuses',payload:{slug:'new',name:'New'}}));
  expect(campus.statusCode).toBe(201);
  const wrong=await app.inject({method:'POST',url:'/api/v1/admin/catalog/canteens',payload:{campusId:randomUUID(),slug:'bad',name:'Bad'}});
  expect(wrong.statusCode, wrong.body).toBe(404);
  const unknownResource=await app.inject({method:'GET',url:'/api/v1/admin/catalog/toString'});
  expect(unknownResource.statusCode).toBe(404);expect(unknownResource.json()).toMatchObject({status:404,code:'catalog_resource_not_found'});
  const invalidBody=await app.inject({method:'POST',url:'/api/v1/admin/catalog/dishes',payload:{name:{bad:true}}});
  expect(invalidBody.statusCode).toBe(422);expect(invalidBody.headers['content-type']).toContain('application/problem+json');
  const literal=await app.inject({method:'POST',url:'/api/v1/admin/catalog/dishes',payload:{name:'Before edit'}});
  const literalEdit=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/dishes/${literal.json().id}`,headers:{'if-match':literal.headers.etag},payload:{name:'NOW()'}});
  expect(literal.statusCode).toBe(201);expect(literalEdit.statusCode).toBe(200);expect(literalEdit.json().name).toBe('NOW()');
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);
  const bulkIds=Array.from({length:501},()=>randomUUID());
  const bulkSlugs=bulkIds.map((_,index)=>`bulk-${index}`);
  const bulkNames=bulkIds.map((_,index)=>`A-${String(index).padStart(4,'0')}`);
  await pool.query('INSERT INTO stalls(id,school_id,floor_id,slug,name) SELECT id,$2,$3,slug,name FROM unnest($1::uuid[],$4::text[],$5::text[]) AS rows(id,slug,name)',[bulkIds,schoolId,floorId,bulkSlugs,bulkNames]);
  const lateStall=randomUUID();
  await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name,sort_order) VALUES($1,$2,$3,'late','Zulu scope target',1)",[lateStall,schoolId,floorId]);
  await grant('stall',lateStall);
  const scopedRows=await app.inject({method:'GET',url:'/api/v1/admin/catalog/stalls'});
  expect(scopedRows.json().items.map((row:any)=>row.id)).toEqual([lateStall]);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const all:string[]=[];let cursor:string|null=null;
  do{
   const page=await app.inject({method:'GET',url:`/api/v1/admin/catalog/stalls?limit=100${cursor?`&cursor=${cursor}`:''}`});
   expect(page.statusCode,page.body).toBe(200);all.push(...page.json().items.map((row:any)=>row.id));cursor=page.json().nextCursor;
  }while(cursor);
  expect(all).toHaveLength(504);expect(new Set(all).size).toBe(all.length);
  const first=await app.inject({method:'GET',url:'/api/v1/admin/catalog/stalls?limit=1&q=A-'});
  expect(first.json().nextCursor).toBeTruthy();
  const changedFilter=await app.inject({method:'GET',url:`/api/v1/admin/catalog/stalls?limit=1&q=Zulu&cursor=${first.json().nextCursor}`});
  expect(changedFilter.statusCode).toBe(400);expect(changedFilter.headers['content-type']).toContain('application/problem+json');expect(changedFilter.json().code).toBe('invalid_cursor');
  const malformed=await app.inject({method:'GET',url:'/api/v1/admin/catalog/stalls?cursor=not-a-cursor'});
  expect(malformed.statusCode).toBe(400);expect(malformed.headers['content-type']).toContain('application/problem+json');expect(malformed.json().code).toBe('invalid_cursor');
 });
 it('stores configurable campus profile fields and rejects malformed lists',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const created=await app.inject({method:'POST',url:'/api/v1/admin/catalog/campuses',payload:{slug:'profile',name:'资料校区',address:'郑州市金水区农业路63号',overview:'百年老校区',colleges:['理学院','园艺学院'],majors:['软件工程'],guidance:['大一在此']}});
  expect(created.statusCode,created.body).toBe(201);
  expect(created.json()).toMatchObject({address:'郑州市金水区农业路63号',overview:'百年老校区',colleges:['理学院','园艺学院'],majors:['软件工程'],guidance:['大一在此']});
  const edited=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/campuses/${created.json().id}`,headers:{'if-match':created.headers.etag},payload:{colleges:['食品科学技术学院']}});
  expect(edited.statusCode,edited.body).toBe(200);expect(edited.json().colleges).toEqual(['食品科学技术学院']);
  const blank=await app.inject({method:'POST',url:'/api/v1/admin/catalog/campuses',payload:{slug:'blank-list',name:'空列表',colleges:['']}});
  expect(blank.statusCode).toBe(422);expect(['invalid_body','validation_error']).toContain(blank.json().code);
  const tooLong=await app.inject({method:'POST',url:'/api/v1/admin/catalog/campuses',payload:{slug:'long-overview',name:'长介绍',overview:'x'.repeat(501)}});
  expect(tooLong.statusCode).toBe(422);
  const bootstrap=await app.inject({url:'/api/v1/bootstrap'});
  expect(bootstrap.statusCode,bootstrap.body).toBe(200);
  expect(bootstrap.json().campuses.find((campus:any)=>campus.id===created.json().id)).toMatchObject({colleges:['食品科学技术学院'],guidance:['大一在此']});
 });
 it('validates, normalizes, scopes and serves typed media without deleting shared bytes',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);
  await grant('stall',stallId);
  const png=await sharp({create:{width:8,height:6,channels:3,background:'#f00'}}).png().toBuffer();
  const revision=async()=>Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision);
  let expectedRevision=await revision();
  const mismatch=await app.inject({method:'POST',url:`/api/v1/admin/catalog/stalls/${stallId}/media`,...multipart(png,'image/jpeg')});
  expect(mismatch.statusCode).toBe(415);
  const oversized=await app.inject({method:'POST',url:`/api/v1/admin/catalog/stalls/${stallId}/media`,...multipart(Buffer.alloc(8*1024*1024+1),'image/png')});
  expect(oversized.statusCode).toBe(413);
  const uploaded=await app.inject({method:'POST',url:`/api/v1/admin/catalog/stalls/${stallId}/media`,...multipart(png,'image/png')});
  expect(uploaded.statusCode,uploaded.body).toBe(201);expect(uploaded.json()).toMatchObject({width:8,height:6,cover:true});
  expect(await revision()).toBe(++expectedRevision);
  const id=uploaded.json().id;
  const metadata=await pool.query('SELECT content_type,byte_size,width,height,checksum,created_by FROM media WHERE id=$1',[id]);expect(metadata.rows[0]).toMatchObject({content_type:'image/webp',width:8,height:6,created_by:userId});expect(metadata.rows[0].byte_size).toBeLessThanOrEqual(4*1024*1024);expect(metadata.rows[0].checksum).toMatch(/^[0-9a-f]{64}$/);
  const image=await app.inject({url:`/api/v1/media/${id}`});expect(image.statusCode).toBe(200);expect(image.headers['content-type']).toContain('image/webp');expect(image.headers['cache-control']).toBe('public, max-age=60');
  const thumbnail=await app.inject({url:`/api/v1/media/${id}?variant=thumb`});expect(thumbnail.statusCode).toBe(200);expect(thumbnail.headers.etag).toBeTruthy();
  const list=await app.inject({url:`/api/v1/admin/catalog/stalls/${stallId}/media`});expect(list.json().items).toHaveLength(1);
  const updated=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/stalls/${stallId}/media/${id}`,payload:{altText:'一号窗口入口',cover:true,sortOrder:0}});
  expect(updated.statusCode,updated.body).toBe(200);expect(updated.json().altText).toBe('一号窗口入口');
  expect(await revision()).toBe(++expectedRevision);
  const detail=await app.inject({url:`/api/v1/offerings/${offeringId}`});expect(detail.json().media.stall[0]).toMatchObject({id,altText:'一号窗口入口'});
  const cross=await app.inject({method:'POST',url:`/api/v1/admin/catalog/stalls/${otherStallId}/media`,...multipart(png,'image/png')});expect(cross.statusCode).toBe(403);
  expect((await app.inject({method:'DELETE',url:`/api/v1/admin/catalog/stalls/${stallId}/media/${id}`})).statusCode).toBe(204);
  expect(await revision()).toBe(++expectedRevision);
  expect((await app.inject({method:'DELETE',url:`/api/v1/admin/catalog/stalls/${stallId}/media/${id}`})).statusCode).toBe(204);
  expect(await revision()).toBe(expectedRevision);
  expect((await app.inject({url:`/api/v1/media/${id}`})).statusCode).toBe(404);
  expect((await pool.query('SELECT 1 FROM media WHERE id=$1',[id])).rowCount).toBe(1);
 });
 it('manages append-only price history and revision-guarded schedules and exceptions',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const priceUrl=`/api/v1/admin/offerings/${offeringId}/prices`;
  const initial=await app.inject({method:'POST',url:priceUrl,headers:{'if-match':'"1"'},payload:{amount:'8.50',currency:'CNY',validFrom:'2026-01-01T00:00:00Z'}});
  expect(initial.statusCode,initial.body).toBe(201);expect(initial.headers.etag).toBe('"2"');
  const next=await app.inject({method:'POST',url:priceUrl,headers:{'if-match':initial.headers.etag},payload:{amount:'9.00',currency:'CNY',validFrom:'2026-02-01T00:00:00Z'}});
  expect(next.statusCode,next.body).toBe(201);expect(next.headers.etag).toBe('"3"');
  const prices=await app.inject({url:priceUrl});expect(prices.statusCode).toBe(200);expect(prices.json().items).toHaveLength(2);
  expect(prices.json().items[1].validUntil).toBe('2026-02-01T00:00:00.000Z');
  const overlap=await app.inject({method:'POST',url:priceUrl,headers:{'if-match':next.headers.etag},payload:{amount:'7',currency:'CNY',validFrom:'2026-01-15T00:00:00Z',validUntil:'2026-01-20T00:00:00Z'}});
  expect(overlap.statusCode,overlap.body).toBe(409);expect(overlap.json().code).toBe('price_overlap');
  const scheduleUrl=`/api/v1/admin/offerings/${offeringId}/schedules`;
  const {rows:[school]}=await pool.query('SELECT timezone FROM schools WHERE id=$1',[schoolId]);const today=localDateAt(school.timezone,new Date());const effectiveDate=shiftDate(today,2);const oldDate=shiftDate(effectiveDate,-7);const weekday=new Date(`${effectiveDate}T00:00:00Z`).getUTCDay();
  const missing=await app.inject({method:'PUT',url:scheduleUrl,payload:{effectiveDate,schedules:[]}});expect(missing.statusCode).toBe(428);
  await pool.query('INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight) VALUES($1,$2,660,720,false)',[offeringId,weekday]);
  const elapsed=await app.inject({method:'PUT',url:scheduleUrl,headers:{'if-match':next.headers.etag},payload:{effectiveDate:today,schedules:[]}});expect(elapsed.statusCode).toBe(409);expect(elapsed.json().code).toBe('schedule_date_elapsed');
  const invalid=await app.inject({method:'PUT',url:scheduleUrl,headers:{'if-match':next.headers.etag},payload:{effectiveDate,schedules:[{weekday,startMinute:600,endMinute:660,overnight:true}]}});expect(invalid.statusCode).toBe(422);expect((await pool.query('SELECT effective_until FROM offering_schedules WHERE offering_id=$1',[offeringId])).rows[0].effective_until).toBeNull();
  const schedule=await app.inject({method:'PUT',url:scheduleUrl,headers:{'if-match':next.headers.etag},payload:{effectiveDate,schedules:[{weekday,startMinute:600,endMinute:660,overnight:false}]}});
  expect(schedule.statusCode,schedule.body).toBe(200);expect(schedule.headers.etag).toBe('"4"');expect(schedule.json()).toEqual([{id:expect.any(String),weekday,startMinute:600,endMinute:660,overnight:false,effectiveFrom:effectiveDate,effectiveUntil:null}]);
  const scheduleHistory=await app.inject({url:scheduleUrl});expect(scheduleHistory.statusCode).toBe(200);expect(scheduleHistory.json().items).toEqual(expect.arrayContaining([expect.objectContaining({weekday,effectiveFrom:null,effectiveUntil:effectiveDate,startMinute:660,endMinute:720})]));
  const pageOne=await app.inject({url:`${scheduleUrl}?limit=1`});const pageTwo=await app.inject({url:`${scheduleUrl}?limit=1&cursor=${pageOne.json().nextCursor}`});expect(pageOne.json().items).toHaveLength(1);expect(pageOne.json().nextCursor).toBeTruthy();expect(pageTwo.json().items).toHaveLength(1);expect(pageTwo.json().nextCursor).toBeNull();expect(pageOne.json().items[0].id).not.toBe(pageTwo.json().items[0].id);
  const before=await app.inject({url:`/api/v1/offerings?stallId=${stallId}&at=${encodeURIComponent(localInstant(school.timezone,oldDate,10,30))}`});expect(before.json().items.find((item:any)=>item.id===offeringId).availability).toBe('unavailable');
  const after=await app.inject({url:`/api/v1/offerings?stallId=${stallId}&at=${encodeURIComponent(localInstant(school.timezone,effectiveDate,10,30))}`});expect(after.json().items.find((item:any)=>item.id===offeringId).availability).toBe('available');
  const exceptionUrl=`/api/v1/admin/offerings/${offeringId}/exceptions`;
  const reversedException=await app.inject({method:'POST',url:exceptionUrl,headers:{'if-match':schedule.headers.etag},payload:{localDate:effectiveDate,startMinute:900,endMinute:600,kind:'closed'}});expect(reversedException.statusCode,reversedException.body).toBe(422);
  const exception=await app.inject({method:'POST',url:exceptionUrl,headers:{'if-match':schedule.headers.etag},payload:{localDate:effectiveDate,startMinute:600,endMinute:900,kind:'closed'}});
  expect(exception.statusCode,exception.body).toBe(201);expect(exception.headers.etag).toBe('"5"');
  const exceptions=await app.inject({url:exceptionUrl});expect(exceptions.statusCode).toBe(200);expect(exceptions.json().items[0]).toMatchObject({kind:'closed',localDate:effectiveDate});
  const publicCatalog=await app.inject({url:`/api/v1/offerings?stallId=${stallId}&at=${encodeURIComponent(localInstant(school.timezone,effectiveDate,10,30))}`});expect(publicCatalog.statusCode).toBe(200);expect(publicCatalog.json().items.find((item:any)=>item.id===offeringId).availability).toBe('unavailable');
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const crossScope=await app.inject({url:`/api/v1/admin/offerings/${otherOfferingId}/prices`});expect(crossScope.statusCode).toBe(403);
  const openApi=await app.inject({url:'/openapi.json'});expect(openApi.json().paths['/api/v1/admin/offerings/{offeringId}/prices'].post).toBeTruthy();
 });
 it('previews, commits and safely reimports Chinese catalog CSV',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const header='schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled';
  const contextRows=await pool.query(`SELECT st.id,ca.name AS campus,cn.name AS canteen,f.label AS floor,st.name AS stall FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE st.id=ANY($1::uuid[])`,[[stallId,otherStallId]]);
  const contexts=new Map(contextRows.rows.map((item:any)=>[item.id,[item.campus,item.canteen,item.floor,item.stall]]));
  const row=(key:string,name:string,price:string,mode='fixed',stall=stallId)=>{const [campus,canteen,floor,stallName]=contexts.get(stall) as string[];return `1,${campus},${canteen},${floor},${stallName},${stall},${key},"${name.replaceAll('"','""')}",${mode},${price},CNY,true`;};
  const csv=(...rows:string[])=>`${header}\n${rows.join('\n')}\n`;
  const text=csv(row('import-noodle','酸汤, 面\n小份','12.50'));
  const preview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  expect(preview.statusCode,preview.body).toBe(200);expect(preview.json()).toMatchObject({counts:{create:1,error:0},rows:[{row:2,dishName:'酸汤, 面\n小份'}]});
  expect((await pool.query("SELECT 1 FROM dishes WHERE school_id=$1 AND canonical_key='import-noodle'",[schoolId])).rowCount).toBe(0);
  const committed=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${preview.json().catalogRevision}"`,'x-import-digest':preview.json().digest}});
  expect(committed.statusCode,committed.body).toBe(200);expect(committed.json()).toMatchObject({created:1,updated:0,unchanged:0});
  const staleReplay=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${preview.json().catalogRevision}"`,'x-import-digest':preview.json().digest}});
  expect(staleReplay.statusCode,staleReplay.body).toBe(412);
  const offering=(await pool.query("SELECT o.id,o.enabled,p.amount FROM offerings o JOIN dishes d ON d.id=o.dish_id JOIN price_history p ON p.offering_id=o.id AND p.valid_until IS NULL WHERE o.school_id=$1 AND d.canonical_key='import-noodle'",[schoolId])).rows[0];
  expect(offering).toMatchObject({enabled:true,amount:'12.50'});
  const fileDigest=createHash('sha256').update(text).digest('hex');
  const audit=await pool.query("SELECT metadata FROM admin_audit_events WHERE school_id=$1 AND metadata->>'operation'='catalog_csv_import' AND metadata->>'digest'=$2",[schoolId,fileDigest]);expect(audit.rowCount).toBe(1);expect(audit.rows[0].metadata.previewDigest).toBe(preview.json().digest);expect(audit.rows[0].metadata).not.toHaveProperty('filename');
  const again=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  expect(again.json().counts).toMatchObject({unchanged:1,error:0});
  const retry=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${again.json().catalogRevision}"`,'x-import-digest':again.json().digest}});
  expect(retry.json()).toMatchObject({created:0,updated:0,unchanged:1});expect((await pool.query("SELECT count(*)::int AS count FROM admin_audit_events WHERE school_id=$1 AND metadata->>'operation'='catalog_csv_import' AND metadata->>'digest'=$2",[schoolId,fileDigest])).rows[0].count).toBe(1);
  const updateText=text.replace('12.50','13.25');
  const previousOfferingRevision=(await pool.query('SELECT revision FROM offerings WHERE id=$1',[offering.id])).rows[0].revision;
  const changed=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(updateText)});
  const priceUpdate=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(updateText),headers:{...csvUpload(updateText).headers,'if-match':`"${changed.json().catalogRevision}"`,'x-import-digest':changed.json().digest}});
  expect(priceUpdate.statusCode,priceUpdate.body).toBe(200);expect(priceUpdate.json().updated).toBe(1);
  const priceHistory=(await pool.query('SELECT amount,valid_from::text,valid_until::text FROM price_history WHERE offering_id=$1 ORDER BY valid_from',[offering.id])).rows;
  expect(priceHistory).toMatchObject([{amount:'12.50',valid_until:expect.any(String)},{amount:'13.25',valid_until:null}]);
  expect(priceHistory[0].valid_until).toBe(priceHistory[1].valid_from);
  const publicOfferings=await app.inject({url:`/api/v1/offerings?stallId=${stallId}`});
  expect(publicOfferings.json().items.find((item:any)=>item.id===offering.id)).toMatchObject({price:'13.25',currency:'CNY'});
  const stalePriceEditor=await app.inject({method:'POST',url:`/api/v1/admin/offerings/${offering.id}/prices`,headers:{'if-match':`"${previousOfferingRevision}"`},payload:{amount:'19.00',currency:'CNY',validFrom:new Date(Date.now()+60_000).toISOString()}});
  expect(stalePriceEditor.statusCode,stalePriceEditor.body).toBe(412);
  await pool.query("UPDATE price_history SET valid_until=now()+interval '1 day' WHERE offering_id=$1 AND valid_until IS NULL",[offering.id]);
  await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,15.00,'CNY',now()+interval '1 day')",[offering.id]);
  const futurePrice=csv(row('import-noodle','酸汤, 面\n小份','14.00'));
  const futurePreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(futurePrice)});
  expect(futurePreview.json().rows[0].errors).toContainEqual({field:'price',reason:'该供应项已有未来生效价格，请先调整价格计划'});
  await pool.query("INSERT INTO offerings(school_id,dish_id,stall_id) SELECT $1,id,$2 FROM dishes WHERE school_id=$1 AND canonical_key='import-noodle'",[schoolId,otherStallId]);
  const rename=csv(row('import-noodle','改名',''));
  const renamePreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(rename)});
  expect(renamePreview.json().rows[0].errors).toContainEqual({field:'dishName',reason:'菜品还关联导入范围外的窗口，需使用学校级授权统一修改'});
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('canteen',canteenId);
  const unrelatedRow=csv(row('import-noodle','改名',''),row('unrelated-dish','另一窗口的其他菜','8.00','fixed',otherStallId));
  const scopedRename=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(unrelatedRow)});
  expect(scopedRename.json().rows).toMatchObject([{action:'error',errors:[{field:'dishName'}]},{action:'create'}]);
  const allOfferings=csv(row('import-noodle','改名',''),row('import-noodle','改名','','fixed',otherStallId));
  const completeRename=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(allOfferings)});
  expect(completeRename.json().counts).toMatchObject({update:2,error:0,warning:1});
  expect(completeRename.json().rows[0].warnings).toEqual([]);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant();
  await pool.query("INSERT INTO dishes(school_id,name,canonical_key) VALUES($1,'待供应菜','import-pending')",[schoolId]);
  const secondOffering=csv(row('import-pending','待供应菜','13.25','fixed',otherStallId));
  const secondPreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(secondOffering)});
  expect(secondPreview.json().counts).toMatchObject({create:1,update:0,unchanged:0,error:0});
  const schoolRename=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(rename)});
  expect(schoolRename.json().rows[0].errors.some((error:{field:string})=>error.field==='dishName')).toBe(false);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const outOfScope=csv(row('out-of-scope','越权','8.00','fixed',otherStallId));
  expect((await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(outOfScope)})).json().rows[0].errors[0].reason).toContain('授权范围');
  const duplicate=csv(row('dup','重复','8.00'),row('dup','重复','8.00'));
  expect((await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(duplicate)})).json().counts.error).toBe(1);
  const concurrent=csv(row('import-race','并发导入','8.00'));
  const concurrentPreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(concurrent)});
  const commitConcurrent=()=>app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(concurrent),headers:{...csvUpload(concurrent).headers,'if-match':`"${concurrentPreview.json().catalogRevision}"`,'x-import-digest':concurrentPreview.json().digest}});
  const concurrentResults=await Promise.all([commitConcurrent(),commitConcurrent()]);
  expect(concurrentResults.filter(result=>result.statusCode===200)).toHaveLength(1);
  expect(concurrentResults.filter(result=>result.statusCode!==200).map(result=>result.statusCode)).toHaveLength(1);
  expect([409,412]).toContain(concurrentResults.find(result=>result.statusCode!==200)?.statusCode);
  expect((await pool.query("SELECT count(*)::int AS count FROM offerings o JOIN dishes d ON d.id=o.dish_id WHERE o.school_id=$1 AND d.canonical_key='import-race'",[schoolId])).rows[0].count).toBe(1);
  const tooMany=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(csv(...Array.from({length:501},(_,index)=>row(`bounded-${index}`,'菜单','8.00'))))});
  expect(tooMany.statusCode).toBe(413);expect(tooMany.json().code).toBe('import_too_many_rows');
  const tooLarge=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(`${header}\n${'x'.repeat(2*1024*1024)}\n`)});
  expect(tooLarge.statusCode).toBe(413);expect(tooLarge.json().code).toBe('import_file_too_large');
  const tooLong=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(csv(row('bounded','菜'.repeat(17000),'8.00')))});
  expect(tooLong.statusCode).toBe(422);expect(tooLong.json().code).toBe('import_csv_invalid');
  const exported=await app.inject({method:'GET',url:'/api/v1/admin/catalog-import/export'});
  expect(exported.statusCode).toBe(200);expect(exported.headers['content-type']).toContain('text/csv');expect(exported.body).toContain('import-noodle');
  await pool.query("UPDATE dishes SET name='=HYPERLINK(\"https://example.test\")' WHERE school_id=$1 AND canonical_key='import-noodle'",[schoolId]);
  const formulaExport=await app.inject({method:'GET',url:'/api/v1/admin/catalog-import/export'});
  expect(formulaExport.body).toContain("'=HYPERLINK");
 });
 it('preserves price plans and rejects a preview after a scheduled price takes effect',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant();
  const dish=(await pool.query("INSERT INTO dishes(school_id,name,canonical_key) VALUES($1,'例汤','timed-soup') RETURNING id",[schoolId])).rows[0];
  const offering=(await pool.query('INSERT INTO offerings(school_id,dish_id,stall_id) VALUES($1,$2,$3) RETURNING id',[schoolId,dish.id,stallId])).rows[0];
  const startsAt=(await pool.query("SELECT (now()+interval '1 second')::text AS value")).rows[0].value;
  await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) VALUES($1,10,'CNY',now()-interval '1 day',$2),($1,13,'CNY',$2,NULL)",[offering.id,startsAt]);
  const header='schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled';
  const text=`${header}\n1,Main,Main,1F,One,${stallId},timed-soup,例汤,fixed,10.00,CNY,true\n`;
  const variable=text.replace('fixed,10.00','variable,');
  const preview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  const variablePreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(variable)});
  expect(preview.json().counts).toMatchObject({unchanged:1,error:0});
  const commit=async(file:string,review:typeof preview)=>app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(file),headers:{...csvUpload(file).headers,'if-match':`"${review.json().catalogRevision}"`,'x-import-digest':review.json().digest}});
  expect((await commit(text.replace('10.00','10.0'),preview)).statusCode).toBe(409);
  expect((await commit(variable,variablePreview)).statusCode).toBe(422);
  await pool.query('SELECT pg_sleep_until($1)',[startsAt]);
  const stale=await commit(text,preview);
  expect(stale.statusCode,stale.body).toBe(409);
  expect(stale.json().code).toBe('import_preview_stale');
  expect((await pool.query('SELECT amount FROM price_history WHERE offering_id=$1 ORDER BY valid_from',[offering.id])).rows).toEqual([{amount:'10.00'},{amount:'13.00'}]);
  const freshVariable=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(variable)});
  expect((await commit(variable,freshVariable)).statusCode).toBe(200);
  expect((await pool.query('SELECT amount,valid_until IS NOT NULL AS closed FROM price_history WHERE offering_id=$1 ORDER BY valid_from',[offering.id])).rows).toEqual([{amount:'10.00',closed:true},{amount:'13.00',closed:true}]);
 });
 it('rejects a CSV that would add an invisible offering under a disabled dish',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant();
  const dish=(await pool.query("INSERT INTO dishes(school_id,name,canonical_key,enabled) VALUES($1,'已停用菜','inactive-import',false) RETURNING id",[schoolId])).rows[0];
  const text=`schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n1,Main,Main,1F,One,${stallId},inactive-import,已停用菜,fixed,10.00,CNY,true\n`;
  const preview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  const commit=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${preview.json().catalogRevision}"`,'x-import-digest':preview.json().digest}});
  expect(preview.json().rows).toMatchObject([{action:'error',errors:[{field:'dishKey'}]}]);
  expect(commit.statusCode,commit.body).toBe(422);
  expect((await pool.query('SELECT 1 FROM offerings WHERE dish_id=$1',[dish.id])).rowCount).toBe(0);
 });
 it('rolls back a multi-window import if a later audit write fails',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant();
  const text=`schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n1,Main,Main,1F,One,${stallId},audit-rollback-a,例菜甲,fixed,10.00,CNY,true\n1,Main,Main,1F,Two,${otherStallId},audit-rollback-b,例菜乙,fixed,13.00,CNY,true\n`;
  const preview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  expect(preview.json().counts).toMatchObject({create:2,error:0});
  const snapshot=async()=>(await pool.query(`SELECT catalog_revision,
    (SELECT count(*) FROM dishes WHERE school_id=$1) AS dishes,
    (SELECT count(*) FROM offerings WHERE school_id=$1) AS offerings,
    (SELECT count(*) FROM price_history JOIN offerings ON offerings.id=offering_id WHERE school_id=$1) AS prices,
    (SELECT count(*) FROM admin_audit_events WHERE school_id=$1) AS audit
    FROM schools WHERE id=$1`,[schoolId])).rows[0];
  const before=await snapshot();
  await pool.query(`ALTER TABLE admin_audit_events ADD CONSTRAINT reject_second_import_audit CHECK (stall_id IS DISTINCT FROM '${otherStallId}'::uuid) NOT VALID`);
  try{
   const commit=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${preview.json().catalogRevision}"`,'x-import-digest':preview.json().digest}});
   expect(commit.statusCode,commit.body).toBe(500);
   expect(await snapshot()).toEqual(before);
  }finally{
   await pool.query('ALTER TABLE admin_audit_events DROP CONSTRAINT reject_second_import_audit');
  }
 });
 it('serves the scoped canonical template and imports hierarchy-safe variable pricing',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const template=await app.inject({url:'/api/v1/admin/catalog-import/template'});
  expect(template.statusCode,template.body).toBe(200);expect(template.headers['content-disposition']).toContain('campus-menu-template.csv');expect(template.body.charCodeAt(0)).toBe(0xfeff);expect(template.body).toContain('campusName,canteenName,floorName,stallName,stallId');expect(template.body).toContain(stallId);
  const header='schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled';
  const text=`${header}\n1,Main,Main,1F,One,${stallId},,,fixed,,CNY,true\n1,Main,Main,1F,One,${stallId},self-service,自选餐,variable,,CNY,true\n`;
  const preview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
  expect(preview.statusCode,preview.body).toBe(200);expect(preview.json().rows).toHaveLength(1);expect(preview.json().rows[0]).toMatchObject({row:3,campusName:'Main',canteenName:'Main',floorName:'1F',stallName:'One',pricingMode:'variable',action:'create',warnings:[]});
  const partial=`${header}\n1,Main,Main,1F,One,${stallId},,,fixed,,CNY,true\n1,Main,Main,1F,One,${stallId},partial-key,,fixed,,CNY,true\n`;
  const partialPreview=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(partial)});
  expect(partialPreview.statusCode).toBe(200);expect(partialPreview.json().rows).toMatchObject([{row:3,action:'error',errors:[{field:'dishName'}]}]);
  const commit=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...csvUpload(text),headers:{...csvUpload(text).headers,'if-match':`"${preview.json().catalogRevision}"`,'x-import-digest':preview.json().digest}});
  expect(commit.statusCode,commit.body).toBe(200);
  const result=await pool.query("SELECT o.pricing_mode FROM offerings o JOIN dishes d ON d.id=o.dish_id WHERE o.school_id=$1 AND d.canonical_key='self-service'",[schoolId]);expect(result.rows[0].pricing_mode).toBe('variable');
  const issues=await app.inject({url:'/api/v1/admin/data-quality?limit=100'});expect(issues.json().items.some((row:any)=>row.rule==='offering_no_current_price'&&row.label.includes('自选餐'))).toBe(false);
  expect((await pool.query("SELECT 1 FROM admin_audit_events WHERE school_id=$1 AND metadata->>'operation'='catalog_csv_import' AND metadata->>'previewDigest'=$2",[schoolId,preview.json().digest])).rowCount).toBe(1);
 });
 it('rejects the removed legacy CSV headers and unknown canonical schema markers',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const legacy=`schemaVersion,stallId,dishKey,dishName,enabled,price,currency\n1,${stallId},legacy,旧格式,true,8.00,CNY\n`;
  const rejectedHeaders=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(legacy)});
  expect(rejectedHeaders.statusCode).toBe(422);expect(rejectedHeaders.json().code).toBe('import_headers_invalid');
  const unknown=`schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n2,Main,Main,1F,One,${stallId},future,未来菜,fixed,8.00,CNY,true\n`;
  const rejectedVersion=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(unknown)});
  expect(rejectedVersion.statusCode).toBe(422);expect(rejectedVersion.json().code).toBe('import_version_mismatch');
 });
 it('round-trips variable pricing notes and preserves or clears them according to the CSV header',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('stall',stallId);
  const note='¥1.48/50克';
  const header='schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled';
  const row=`1,Main,Main,1F,One,${stallId},priced-by-weight,麻辣烫`;
  const csv=(pricingMode:string,price:string,pricingNote?:string)=>`${header}${pricingNote===undefined?'':',pricingNote'}\n${row},${pricingMode},${price},CNY,true${pricingNote===undefined?'':`,${pricingNote}`}\n`;
  const preview=async(text:string)=>{
   const response=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/preview',...csvUpload(text)});
   expect(response.statusCode,response.body).toBe(200);return response.json();
  };
  const commit=async(text:string,staged:Awaited<ReturnType<typeof preview>>,status=200)=>{
   const upload=csvUpload(text);
   const response=await app.inject({method:'POST',url:'/api/v1/admin/catalog-import/commit',...upload,headers:{...upload.headers,'if-match':`"${staged.catalogRevision}"`,'x-import-digest':staged.digest}});
   expect(response.statusCode,response.body).toBe(status);return response.json();
  };
  expect((await preview(csv('fixed','8.50',note))).rows[0]).toMatchObject({action:'error',errors:[{field:'pricingNote'}]});
  expect((await preview(csv('variable','8.50',note))).rows[0]).toMatchObject({action:'error',errors:[{field:'price'}]});
  const text=csv('variable','',note);
  const staged=await preview(text);
  expect(staged.rows).toMatchObject([{action:'create',pricingNote:note,price:''}]);
  const created=await commit(text,staged);
  expect(created).toMatchObject({created:1,catalogRevision:staged.catalogRevision+1});
  await commit(text,staged,412);
  const repeated=await preview(text);
  const id=repeated.rows[0].offeringId;
  const getOffering=async()=>(await pool.query('SELECT revision,pricing_mode,pricing_note FROM offerings WHERE id=$1',[id])).rows[0];
  expect((await app.inject({url:`/api/v1/offerings/${id}`})).json().offering).toMatchObject({pricingMode:'variable',pricingNote:note,price:null});
  const exportResponse=await app.inject({url:'/api/v1/admin/catalog-import/export'});
  expect(exportResponse.body).toContain(`${header},pricingNote`);
  expect(exportResponse.body).toContain(`${row},variable,,CNY,true,${note}`);
  const auditBefore=(await pool.query("SELECT count(*) FROM admin_audit_events WHERE school_id=$1 AND resource_id=$2",[schoolId,id])).rows[0].count;
  const before=await getOffering();
  expect(await commit(text,repeated)).toMatchObject({unchanged:1,catalogRevision:created.catalogRevision});
  const oldText=csv('variable','').replace(',CNY,true\n',',CNY,1\n');
  const legacy=await preview(oldText);
  expect(legacy.rows).toMatchObject([{action:'unchanged',pricingNote:note}]);
  expect(await commit(oldText,legacy)).toMatchObject({unchanged:1,catalogRevision:created.catalogRevision});
  expect(await getOffering()).toEqual(before);
  expect((await pool.query("SELECT count(*) FROM admin_audit_events WHERE school_id=$1 AND resource_id=$2",[schoolId,id])).rows[0].count).toBe(auditBefore);
  const clearText=csv('variable','','');
  const clear=await preview(clearText);
  expect(clear.rows).toMatchObject([{action:'update',pricingNote:null}]);
  expect(await commit(clearText,clear)).toMatchObject({updated:1,catalogRevision:created.catalogRevision+1});
  expect(await getOffering()).toMatchObject({revision:before.revision+1,pricing_note:null});
  expect((await pool.query("SELECT metadata FROM admin_audit_events WHERE school_id=$1 AND metadata->>'previewDigest'=$2",[schoolId,clear.digest])).rows[0].metadata).toMatchObject({updated:1,pricingNotesChanged:1});
  await commit(text,await preview(text));
  const fixedText=csv('fixed','9.50');
  await commit(fixedText,await preview(fixedText));
  expect(await getOffering()).toMatchObject({pricing_mode:'fixed',pricing_note:null,revision:before.revision+3});
  expect((await app.inject({url:`/api/v1/offerings/${id}`})).json().offering).toMatchObject({pricingMode:'fixed',pricingNote:null,price:'9.50'});
 });
 it('preserves future prices in single and bulk edits and closes an unplanned active interval',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  await pool.query('DELETE FROM price_history WHERE offering_id=$1',[offeringId]);
  await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,10.00,'CNY',now()-interval '1 day')",[offeringId]);
  await pool.query("UPDATE price_history SET valid_until=now()+interval '1 day' WHERE offering_id=$1",[offeringId]);
  const scheduled = (await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,11.00,'CNY',now()+interval '1 day') RETURNING id",[offeringId])).rows[0];
  const revision=(await pool.query('SELECT revision FROM offerings WHERE id=$1',[offeringId])).rows[0].revision;
  const otherRevision=(await pool.query('SELECT revision FROM offerings WHERE id=$1',[otherOfferingId])).rows[0].revision;
  const snapshot = async () => (await pool.query(`SELECT catalog_revision,
    (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM offerings o WHERE id=ANY($2::uuid[])) AS offerings,
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM price_history p WHERE offering_id=ANY($2::uuid[])) AS prices,
    (SELECT count(*) FROM admin_audit_events WHERE school_id=$1) AS audit
    FROM schools WHERE id=$1`, [schoolId, [offeringId, otherOfferingId]])).rows[0];
  const before = await snapshot();
  const rejected = await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${offeringId}`,headers:{'if-match':`"${revision}"`},payload:{pricingMode:'variable'}});
  expect(rejected.statusCode,rejected.body).toBe(409);
  expect(rejected.json().code).toBe('future_price_exists');
  expect(await snapshot()).toEqual(before);
  const bulk = await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/offerings',payload:{items:[
    {id:otherOfferingId,revision:otherRevision,changes:{enabled:false}},
    {id:offeringId,revision,changes:{pricingMode:'variable'}},
  ]}});
  expect(bulk.statusCode,bulk.body).toBe(409);
  expect(bulk.json().code).toBe('future_price_exists');
  expect(await snapshot()).toEqual(before);
  await pool.query('DELETE FROM price_history WHERE id=$1',[scheduled.id]);
  const pricingNote='¥1.48/50克';
  const changed=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${offeringId}`,headers:{'if-match':`"${revision}"`},payload:{pricingMode:'variable',pricingNote}});
  expect(changed.statusCode,changed.body).toBe(200);expect(changed.json()).toMatchObject({pricingMode:'variable',pricingNote,currentPrice:null,revision:revision+1});
  const stale=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${offeringId}`,headers:{'if-match':`"${revision}"`},payload:{pricingMode:'fixed'}});
  expect(stale.statusCode).toBe(412);
  const history=(await pool.query('SELECT amount,valid_from,valid_until FROM price_history WHERE offering_id=$1',[offeringId])).rows;
  expect(history).toHaveLength(1);expect(history[0].amount).toBe('10.00');expect(history[0].valid_until).toBeTruthy();
  const historicalAt=new Date(Date.now()-60_000).toISOString();
  const publicItem=await app.inject({url:`/api/v1/offerings?stallId=${stallId}&at=${historicalAt}`});expect(publicItem.json().items.find((row:any)=>row.id===offeringId)).toMatchObject({pricingMode:'variable',pricingNote,price:null});
  const price=await app.inject({method:'POST',url:`/api/v1/admin/offerings/${offeringId}/prices`,headers:{'if-match':changed.headers.etag},payload:{amount:'12.00',currency:'CNY',validFrom:new Date().toISOString()}});expect(price.statusCode).toBe(422);
  const inconsistent=await app.inject({method:'PATCH',url:`/api/v1/admin/catalog/offerings/${offeringId}`,headers:{'if-match':changed.headers.etag},payload:{pricingMode:'fixed',pricingNote}});
  expect(inconsistent.statusCode,inconsistent.body).toBe(422);
  const fixed=await app.inject({method:'PATCH',url:'/api/v1/admin/catalog/offerings',payload:{items:[{id:offeringId,revision:revision+1,changes:{pricingMode:'fixed'}}]}});
  expect(fixed.statusCode,fixed.body).toBe(200);
  const offering=await app.inject({url:`/api/v1/admin/catalog/offerings?stallId=${stallId}`});
  expect(offering.json().items.find((item:any)=>item.id===offeringId)).toMatchObject({pricingMode:'fixed',pricingNote:null,currentPrice:null,revision:revision+2});
  const audit=await pool.query("SELECT metadata FROM admin_audit_events WHERE resource_id=$1 AND metadata->'changedFields' @> '[\"pricingNote\"]'",[offeringId]);
  expect(audit.rows.map(item=>item.metadata.changedFields)).toEqual([['pricingMode','pricingNote'],['pricingMode','pricingNote']]);
  await expect(pool.query('UPDATE offerings SET pricing_note=$2 WHERE id=$1',[offeringId,pricingNote])).rejects.toMatchObject({constraint:'offering_pricing_note_ck'});
 });

 it('keeps submissions private until scoped moderation and promotes wayfinding media atomically',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const feedback=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0001'},payload:{kind:'product_feedback',message:'建议增加晚间菜单'}});
  expect(feedback.statusCode,feedback.body).toBe(201);
  const retry=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0001'},payload:{kind:'product_feedback',message:'建议增加晚间菜单'}});
  expect(retry.statusCode).toBe(200);expect(retry.json().id).toBe(feedback.json().id);
  const keyConflict=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0001'},payload:{kind:'product_feedback',message:'不同内容'}});
  expect(keyConflict.statusCode).toBe(409);
  await pool.query(`INSERT INTO submissions(school_id,submitter_id,idempotency_key,request_digest,kind,message) VALUES($1,$2,'other-user-key','${'a'.repeat(64)}','product_feedback','他人反馈')`,[schoolId,otherUserId]);
  const own=(await app.inject({url:'/api/v1/me/submissions'})).json().items;expect(own.map((row:any)=>row.id)).toContain(feedback.json().id);expect(own).toHaveLength(1);
  const malformed=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0002'},payload:{kind:'offering_correction',stallId,offeringId,message:'价格不对'}});
  expect(malformed.statusCode).toBe(422);
  const blank=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-blank'},payload:{kind:'product_feedback',message:'   '}});
  expect(blank.statusCode,blank.body).toBe(422);expect(blank.json().code).toBe('invalid_submission_message');
  const crossSchool=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-cross'},payload:{kind:'stall_wayfinding',stallId:foreignStallId,message:'跨校区目标'}});expect(crossSchool.statusCode).toBe(404);
  const beforeRevision=Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision);
  const correction=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0003'},payload:{kind:'offering_correction',offeringId,message:'价格似乎有误'}});
  expect(correction.statusCode).toBe(201);expect(Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision)).toBe(beforeRevision);
  const wayfinding=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-test-0004'},payload:{kind:'stall_wayfinding',stallId,message:'窗口在楼梯右侧'}});
  for(let i=0;i<3;i++)await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':`feedback-extra-${i}-000`},payload:{kind:'product_feedback',message:`其他建议 ${i}`}});
  const limited=await app.inject({method:'POST',url:'/api/v1/me/submissions',headers:{'idempotency-key':'feedback-over-limit'},payload:{kind:'product_feedback',message:'超出频率限制'}});expect(limited.statusCode).toBe(429);expect(limited.headers['retry-after']).toBeTruthy();expect(limited.headers['content-type']).toContain('application/problem+json');
  const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#327a45'}}).png().toBuffer();const upload=await app.inject({method:'POST',url:`/api/v1/me/submissions/${wayfinding.json().id}/media`,...multipart(bytes,'image/png')});
  expect(upload.statusCode,upload.body).toBe(200);expect((await app.inject({url:`/api/v1/media/${upload.json().mediaId}`})).statusCode).toBe(404);expect((await app.inject({url:`/api/v1/admin/submissions/${wayfinding.json().id}/media?variant=thumb`})).statusCode).toBe(200);
  const queue=await app.inject({url:'/api/v1/admin/submissions?status=pending'});expect(queue.statusCode,queue.body).toBe(200);expect(queue.json().items).toEqual(expect.arrayContaining([expect.objectContaining({id:wayfinding.json().id,submitterLabel:'Editor'})]));
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);const denied=await app.inject({method:'POST',url:`/api/v1/admin/submissions/${wayfinding.json().id}/resolve`,payload:{status:'accepted'}});expect(denied.statusCode).toBe(403);
  await grant('school');const revisionBeforeAccept=Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision);await pool.query(`CREATE FUNCTION fail_submission_resolution_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.resource_type='submission' THEN RAISE EXCEPTION 'forced submission audit failure'; END IF; RETURN NEW; END $$`);await pool.query('CREATE TRIGGER fail_submission_resolution_audit BEFORE INSERT ON admin_audit_events FOR EACH ROW EXECUTE FUNCTION fail_submission_resolution_audit()');
  const failedAccept=await app.inject({method:'POST',url:`/api/v1/admin/submissions/${wayfinding.json().id}/resolve`,payload:{status:'accepted'}});expect(failedAccept.statusCode).toBe(500);expect((await pool.query('SELECT status FROM submissions WHERE id=$1',[wayfinding.json().id])).rows[0].status).toBe('pending');expect(Number((await pool.query('SELECT catalog_revision FROM schools WHERE id=$1',[schoolId])).rows[0].catalog_revision)).toBe(revisionBeforeAccept);expect((await pool.query('SELECT 1 FROM stall_media WHERE school_id=$1 AND media_id=$2',[schoolId,upload.json().mediaId])).rowCount).toBe(0);await pool.query('DROP TRIGGER fail_submission_resolution_audit ON admin_audit_events');await pool.query('DROP FUNCTION fail_submission_resolution_audit()');
  const accepted=await app.inject({method:'POST',url:`/api/v1/admin/submissions/${wayfinding.json().id}/resolve`,payload:{status:'accepted'}});expect(accepted.statusCode,accepted.body).toBe(200);expect(accepted.json().status).toBe('accepted');expect((await app.inject({url:`/api/v1/media/${upload.json().mediaId}`})).statusCode).toBe(200);
  const reject=await app.inject({method:'POST',url:`/api/v1/admin/submissions/${feedback.json().id}/resolve`,payload:{status:'rejected',reason:'已记录，谢谢'}});expect(reject.statusCode).toBe(200);expect(reject.json().resolutionReason).toBe('已记录，谢谢');
  expect((await pool.query('SELECT count(*)::int AS n FROM admin_audit_events WHERE school_id=$1 AND resource_type=\'submission\'',[schoolId])).rows[0].n).toBe(2);
 });

 it('scopes announcements, validates internal CTA, and respects active windows',async()=>{
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('school');
  const bad=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:null,title:'建议',message:'反馈',enabled:true,startsAt:null,endsAt:null,ctaLabel:'外链',ctaPath:'https://example.com'}});expect(bad.statusCode).toBe(422);
  const blankTitle=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:null,title:'   ',message:'反馈',enabled:true,startsAt:null,endsAt:null,ctaLabel:null,ctaPath:null}});expect(blankTitle.statusCode,blankTitle.body).toBe(422);
  const reversedWindow=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:null,title:'倒序',message:'反馈',enabled:true,startsAt:'2026-10-29T00:00:00.000Z',endsAt:'2026-10-28T00:00:00.000Z',ctaLabel:null,ctaPath:null}});expect(reversedWindow.statusCode,reversedWindow.body).toBe(422);
  const announcement={campusId,title:'今天吃什么',message:'查看当前供应',enabled:true,dismissible:false,startsAt:null,endsAt:null,ctaLabel:'看菜单',ctaPath:'/explore'};
  for(const ctaPath of ['/feedback','/account']){
   const retired=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{...announcement,ctaPath}});
   expect(retired.statusCode,retired.body).toBe(422);
  }
  const created=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:announcement});expect(created.statusCode,created.body).toBe(201);expect(created.headers.etag).toBe('"1"');expect(created.json().dismissible).toBe(false);
  const active=await app.inject({url:`/api/v1/announcements?campusId=${campusId}`});expect(active.statusCode).toBe(200);expect(active.json()).toMatchObject({id:created.json().id,ctaPath:'/explore',dismissible:false,revision:1});
  const otherCampus=await pool.query("INSERT INTO campuses(school_id,slug,name) VALUES($1,'second','Second') RETURNING id",[schoolId]);expect((await app.inject({url:`/api/v1/announcements?campusId=${otherCampus.rows[0].id}`})).json()).toBeNull();
  const legacyCreate=await app.inject({method:'POST',url:'/api/v1/admin/announcements',payload:{campusId:null,title:'旧客户端',message:'保留默认关闭能力',enabled:false,startsAt:null,endsAt:null,ctaLabel:null,ctaPath:null}});expect(legacyCreate.statusCode,legacyCreate.body).toBe(201);expect(legacyCreate.json().dismissible).toBe(true);
  const changed=await app.inject({method:'PUT',url:`/api/v1/admin/announcements/${created.json().id}`,headers:{'if-match':created.headers.etag},payload:{...created.json(),campusId,title:'更新后的建议',message:'请告诉我们想吃什么',dismissible:true}});expect(changed.statusCode,changed.body).toBe(200);expect(changed.headers.etag).toBe('"2"');expect(changed.json().dismissible).toBe(true);
  const stale=await app.inject({method:'PUT',url:`/api/v1/admin/announcements/${created.json().id}`,headers:{'if-match':'"1"'},payload:{...changed.json()}});expect(stale.statusCode).toBe(412);
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1',[userId]);await grant('campus',campusId);
  const globalUpdate=await app.inject({method:'PUT',url:`/api/v1/admin/announcements/${legacyCreate.json().id}`,headers:{'if-match':legacyCreate.headers.etag},payload:{...legacyCreate.json(),campusId,title:'校区管理员越权修改'}});
  expect(globalUpdate.statusCode).toBe(403);
  expect((await pool.query('SELECT campus_id,title FROM announcements WHERE id=$1',[legacyCreate.json().id])).rows[0]).toMatchObject({campus_id:null,title:'旧客户端'});
 });

 it('renames a canteen in place and requires a fresh CSV preview with the current name', async () => {
  await grant('school');
  async function create(resource: string, payload: Record<string, string>) {
   const response = await app.inject({ method: 'POST', url: `/api/v1/admin/catalog/${resource}`, payload });
   expect(response.statusCode, response.body).toBe(201);
   return response.json();
  }
  const campus = await create('campuses', { slug: 'longzihu', name: '龙子湖校区' });
  const canteen = await create('canteens', { campusId: campus.id, slug: 'canteen-one', name: '南校区一食堂' });
  const floor = await create('floors', { canteenId: canteen.id, label: '3层' });
  const stall = await create('stalls', { floorId: floor.id, slug: 'stall-four', name: '4号 示例窗口' });
  const historicalCsv = `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n1,龙子湖校区,南校区一食堂,3层,4号 示例窗口,${stall.id},rename-test-noodle,示例汤面,fixed,8.50,CNY,true\n`;
  async function preview(text: string) {
   const response = await app.inject({ method: 'POST', url: '/api/v1/admin/catalog-import/preview', ...csvUpload(text) });
   expect(response.statusCode, response.body).toBe(200);
   return response.json();
  }
  function commit(text: string, reviewed: { digest: string; catalogRevision: number }) {
   const upload = csvUpload(text);
   return app.inject({ method: 'POST', url: '/api/v1/admin/catalog-import/commit', ...upload, headers: { ...upload.headers, 'if-match': `"${reviewed.catalogRevision}"`, 'x-import-digest': reviewed.digest } });
  }
  expect((await commit(historicalCsv, await preview(historicalCsv))).statusCode).toBe(200);
  const reviewed = await preview(historicalCsv);
  expect(reviewed.counts).toMatchObject({ unchanged: 1, error: 0 });
  const publicUrl = `/api/v1/offerings?floorId=${floor.id}`;
  const before = (await app.inject({ url: publicUrl })).json();
  expect(before.items).toMatchObject([{ campusId: campus.id, canteenId: canteen.id, floorId: floor.id, stallId: stall.id, id: reviewed.rows[0].offeringId, canteenName: '南校区一食堂' }]);

  const name = '学生一食堂';
  const rename = await app.inject({ method: 'PATCH', url: `/api/v1/admin/catalog/canteens/${canteen.id}`, headers: { 'if-match': `"${canteen.revision}"` }, payload: { name } });
  expect(rename.statusCode, rename.body).toBe(200);
  expect(rename.headers.etag).toBe(`"${canteen.revision + 1}"`);
  expect(rename.json()).toMatchObject({ id: canteen.id, campusId: campus.id, slug: canteen.slug, name });
  const after = (await app.inject({ url: publicUrl })).json();
  expect(after.items).toEqual(before.items.map((item: object) => ({ ...item, canteenName: name })));
  expect(Number(after.catalogRevision)).toBe(Number(before.catalogRevision) + 1);
  const audit = await app.inject({ url: '/api/v1/admin/audit?resourceType=canteen&action=update' });
  expect(audit.statusCode, audit.body).toBe(200);
  expect(audit.json().items.filter((event: { resourceId: string }) => event.resourceId === canteen.id)).toMatchObject([{ actorId: userId, metadata: { label: name, changedFields: ['name'] } }]);

  expect(await commit(historicalCsv, reviewed)).toMatchObject({ statusCode: 412 });
  const staleNames = await preview(historicalCsv);
  expect(staleNames.counts.error).toBe(1);
  expect(staleNames.rows[0].errors).toContainEqual(expect.objectContaining({ field: 'stallId', reason: expect.stringContaining('不匹配') }));
  const refreshedCsv = historicalCsv.replace(',南校区一食堂,', ',学生一食堂,');
  const refreshed = await preview(refreshedCsv);
  expect(refreshed).toMatchObject({ counts: { unchanged: 1, create: 0, update: 0, error: 0 }, rows: [{ offeringId: before.items[0].id }] });
  expect((await commit(refreshedCsv, refreshed)).statusCode).toBe(200);
  expect((await app.inject({ url: publicUrl })).json()).toMatchObject({ catalogRevision: after.catalogRevision, items: after.items });
 });

 it.each(['stall', 'school'])('holds the %s grant until CSV publication commits', async scope => {
  await pool.query('DELETE FROM admin_grants WHERE user_id=$1', [userId]);
  await grant(scope, scope === 'stall' ? stallId : null);
  const dishKey = `grant-lock-${scope}`;
  const target = (await pool.query('INSERT INTO dishes(school_id,name,canonical_key) VALUES($1,$2,$3) RETURNING id', [schoolId, 'Before import', dishKey])).rows[0];
  if (scope === 'school') await pool.query('INSERT INTO offerings(school_id,dish_id,stall_id,pricing_mode) VALUES($1,$2,$3,$4)', [schoolId, target.id, otherStallId, 'variable']);
  const csv = `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n1,Main,Main,1F,One,${stallId},${dishKey},After import,variable,,CNY,true\n`;
  const upload = csvUpload(csv);
  const preview = await app.inject({ method: 'POST', url: '/api/v1/admin/catalog-import/preview', ...upload });
  expect(preview.statusCode, preview.body).toBe(200);
  expect(preview.json().counts.error).toBe(0);
  const blocker = await pool.connect();
  let commit: PromiseLike<any> | undefined;
  try {
    await blocker.query('BEGIN');
    const { rows: [{ pid }] } = await blocker.query('SELECT pg_backend_pid() AS pid');
    await blocker.query('SELECT id FROM dishes WHERE id=$1 FOR UPDATE', [target.id]);
    commit = app.inject({ method: 'POST', url: '/api/v1/admin/catalog-import/commit', ...upload, headers: {
      ...upload.headers, 'if-match': `"${preview.json().catalogRevision}"`, 'x-import-digest': preview.json().digest,
    } }).then(result => result);
    await vi.waitFor(async () => {
      const { rowCount } = await pool.query("SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND $1=ANY(pg_blocking_pids(pid))", [pid]);
      expect(rowCount).toBe(1);
    }, { timeout: 3000 });
    await expect(pool.query('SELECT 1 FROM admin_grants WHERE user_id=$1 FOR UPDATE NOWAIT', [userId])).rejects.toMatchObject({ code: '55P03' });
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (commit) expect((await commit).statusCode).toBe(200);
  }
  expect((await pool.query('UPDATE admin_grants SET revoked_at=now() WHERE user_id=$1', [userId])).rowCount).toBe(1);
  expect((await pool.query('SELECT name FROM dishes WHERE id=$1', [target.id])).rows[0].name).toBe('After import');
 });
});
