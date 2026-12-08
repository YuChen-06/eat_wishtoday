import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import {
 ProblemResponses, AdminOfferingParamsSchema, AdminAvailabilityQuerySchema, AdminPriceInputSchema, AdminPriceSchema, AdminPricePageSchema,
 AdminOfferingScheduleChangeSchema, AdminOfferingScheduleSchema, AdminOfferingSchedulePageSchema, AdminOfferingExceptionInputSchema, AdminOfferingExceptionSchema, AdminOfferingExceptionPageSchema,
 AdminOfferingAvailabilitySchema, AdminEditHeadersSchema,
} from '@eat/contracts';
import { localDateAt } from '@eat/decision-engine';
import { failure, withTx, checkIfMatch, type Principal } from './commands.js';
import { readCursor, writeCursor } from './cursor.js';
import { allowed } from './auth/permissions.js';
import { recordAdminAudit } from './admin-audit.js';

const Etag=(schema:any)=>({...schema,headers:{ETag:Type.String({description:'Current offering revision, quoted as an entity tag'})}});
const Responses={...ProblemResponses};
function sqlConflict(error:any):never{
 if(error.code==='23505'||error.code==='23P01'||error.code==='23503')throw failure(409,'conflict','数据冲突，请刷新后重试');
 throw error;
}

async function offeringPath(client:pg.PoolClient,offeringId:string,schoolId:string){
 const result=await client.query(`SELECT o.id,o.revision,s.timezone,ca.id campus_id,cn.id canteen_id,st.id stall_id FROM offerings o JOIN schools s ON s.id=o.school_id JOIN stalls st ON st.id=o.stall_id JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE o.id=$1 AND o.school_id=$2`,[offeringId,schoolId]);
 return result.rows[0]??null;
}
async function beginOfferingEdit(client:pg.PoolClient,user:Principal,request:any,offeringId:string){
 const path=await offeringPath(client,offeringId,user.schoolId);
 if(!path)throw failure(404,'not_found','未找到该供应项');
 if(!await allowed(client,user,'catalog.edit',{campusId:path.campus_id,canteenId:path.canteen_id,stallId:path.stall_id}))throw failure(403,'forbidden','没有该目录范围的权限');
 const locked=await client.query('SELECT revision,pricing_mode FROM offerings WHERE id=$1 AND school_id=$2 FOR UPDATE',[offeringId,user.schoolId]);
 if(!locked.rowCount)throw failure(404,'not_found','未找到该供应项');
 checkIfMatch(request,Number(locked.rows[0].revision));
 return { revision:Number(locked.rows[0].revision),path,pricingMode:locked.rows[0].pricing_mode as 'fixed'|'variable' };
}
async function finishEdit(client:pg.PoolClient,offeringId:string,schoolId:string,revision:number){
 const updated=await client.query('UPDATE offerings SET revision=revision+1 WHERE id=$1 AND school_id=$2 AND revision=$3 RETURNING revision',[offeringId,schoolId,revision]);
 if(!updated.rowCount)throw failure(412,'revision_mismatch','供应项版本已变化，请刷新后重试');
 await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1',[schoolId]);
 return Number(updated.rows[0].revision);
}
const CURSOR_INSTANT=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function isCursorInstant(value:unknown){return typeof value==='string'&&CURSOR_INSTANT.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value.slice(0,23)+'Z';}
function pageCursor(request:any,offeringId:string,kind:string){
 const limit=Number(request.query.limit??50);
 if(!Number.isInteger(limit)||limit<1||limit>100)throw failure(422,'invalid_page','limit 必须是 1 到 100 的整数');
 const scope=JSON.stringify([kind,offeringId]);
 const cursor=request.query.cursor;
 const position=cursor?readCursor(cursor,scope):null;
 if(position&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(position.id??'')||(kind==='prices'?!isCursorInstant(position.at):position.at!==''&&!Number.isFinite(Date.parse(position.at??'')))))throw failure(400,'invalid_cursor','目录分页游标无效');
 return {limit,scope,position};
}
const priceSelect='id,offering_id AS "offeringId",amount::text,currency,valid_from AS "validFrom",valid_until AS "validUntil"';
const scheduleSelect='id,weekday,start_minute AS "startMinute",end_minute AS "endMinute",overnight,effective_from::text AS "effectiveFrom",effective_until::text AS "effectiveUntil"';
const exceptionSelect='id,local_date::text AS "localDate",start_minute AS "startMinute",end_minute AS "endMinute",kind';
const normalizeSchedule=(row:any)=>({...row,effectiveFrom:row.effectiveFrom??null,effectiveUntil:row.effectiveUntil??null});
async function requireReadPath(client:pg.PoolClient,principal:Principal,offeringId:string){
 const path=await offeringPath(client,offeringId,principal.schoolId);if(!path)throw failure(404,'not_found','未找到该供应项');
 if(!await allowed(client,principal,'catalog.read',{campusId:path.campus_id,canteenId:path.canteen_id,stallId:path.stall_id}))throw failure(403,'forbidden','没有该目录范围的权限');
 return path;
}
export function registerAdminAvailabilityRoutes(app:FastifyInstance,db:()=>pg.Pool,user:(request:any,reply:any)=>Promise<Principal|null>){
 app.get('/api/v1/admin/offerings/:offeringId/prices',{schema:{params:AdminOfferingParamsSchema,querystring:AdminAvailabilityQuerySchema,response:{200:AdminPricePageSchema,...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const client=await db().connect();
  try{
   await requireReadPath(client,principal,request.params.offeringId);
   const {limit,scope,position}=pageCursor(request,request.params.offeringId,'prices');
   const result=await client.query(`SELECT ${priceSelect},to_char(valid_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt" FROM price_history WHERE offering_id=$1 AND ($2::timestamptz IS NULL OR (valid_from,id)<($2::timestamptz,$3::uuid)) ORDER BY valid_from DESC,id DESC LIMIT $4`,[request.params.offeringId,position?.at??null,position?.id??null,limit+1]);
   const hasMore=result.rows.length>limit,page=result.rows.slice(0,limit),last=page.at(-1);
   return reply.send({items:page.map(({cursorAt,...row}:any)=>row),nextCursor:hasMore&&last?writeCursor(scope,{at:last.cursorAt,id:last.id}):null});
  }catch(error:any){return sqlConflict(error);}finally{client.release();}
 });
 app.post('/api/v1/admin/offerings/:offeringId/prices',{schema:{params:AdminOfferingParamsSchema,headers:AdminEditHeadersSchema,body:AdminPriceInputSchema,response:{201:Etag(AdminPriceSchema),...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  try{
   const created=await withTx(db(),async(client)=>{
    const {revision,path,pricingMode}=await beginOfferingEdit(client,principal,request,request.params.offeringId);
    const {amount,currency,validFrom,validUntil}=request.body;const start=new Date(validFrom);const end=validUntil?new Date(validUntil):null;
    if(!Number.isFinite(start.getTime())||(end&&(!Number.isFinite(end.getTime())||end<=start)))throw failure(422,'invalid_price_interval','价格区间的结束时间必须晚于开始时间');
    if(pricingMode==='variable'&&(!end||end>new Date()))throw failure(422,'variable_price_interval','现场定价供应项不能设置当前或未来固定价格');
    const lock=await client.query('SELECT id,valid_from FROM price_history WHERE offering_id=$1 AND valid_until IS NULL ORDER BY valid_from DESC FOR UPDATE',[request.params.offeringId]);
    const open=lock.rows[0];
    if(open&&new Date(open.valid_from)>=start)throw failure(409,'price_overlap','价格区间与现有价格重叠');
    const overlap=await client.query(`SELECT 1 FROM price_history WHERE offering_id=$1 AND id IS DISTINCT FROM $2::uuid AND valid_from < COALESCE($4::timestamptz,'infinity') AND COALESCE(valid_until,'infinity'::timestamptz) > $3::timestamptz LIMIT 1`,[request.params.offeringId,open?.id??null,start,end]);
    if(overlap.rowCount)throw failure(409,'price_overlap','价格区间与现有价格重叠');
    if(open)await client.query('UPDATE price_history SET valid_until=$2 WHERE id=$1',[open.id,start]);
    const inserted=await client.query(`INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) VALUES($1,$2,$3,$4,$5) RETURNING ${priceSelect}`,[request.params.offeringId,amount,currency,start,end]);
    const next=await finishEdit(client,request.params.offeringId,principal.schoolId,revision);await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'price.create',resourceType:'price',resourceId:inserted.rows[0].id,campusId:path.campus_id,canteenId:path.canteen_id,stallId:path.stall_id,requestId:request.id,metadata:{amount,currency,validFrom,validUntil:validUntil??null}});
    return {next,body:inserted.rows[0]};
   });
   reply.header('ETag',`"${created.next}"`);return reply.code(201).send(created.body);
  }catch(error:any){return sqlConflict(error);}
 });
 app.get('/api/v1/admin/offerings/:offeringId/schedules',{schema:{params:AdminOfferingParamsSchema,querystring:AdminAvailabilityQuerySchema,response:{200:AdminOfferingSchedulePageSchema,...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;const client=await db().connect();
  try{await requireReadPath(client,principal,request.params.offeringId);const {limit,scope,position}=pageCursor(request,request.params.offeringId,'schedules');const result=await client.query(`SELECT ${scheduleSelect} FROM offering_schedules WHERE offering_id=$1 AND ($2::text IS NULL OR (COALESCE(effective_from::text,''),id)>($2,$3::uuid)) ORDER BY COALESCE(effective_from::text,''),id LIMIT $4`,[request.params.offeringId,position?.at??null,position?.id??null,limit+1]);const hasMore=result.rows.length>limit,items=result.rows.slice(0,limit),last=items.at(-1);return reply.type('application/json').send(JSON.stringify({items:items.map(normalizeSchedule),nextCursor:hasMore&&last?writeCursor(scope,{at:last.effectiveFrom??'',id:last.id}):null}));}catch(error:any){return sqlConflict(error);}finally{client.release();}
 });
 app.put('/api/v1/admin/offerings/:offeringId/schedules',{schema:{params:AdminOfferingParamsSchema,headers:AdminEditHeadersSchema,body:AdminOfferingScheduleChangeSchema,response:{200:Etag(Type.Array(AdminOfferingScheduleSchema)),...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  try{
   const changed=await withTx(db(),async(client)=>{
    const {revision,path}=await beginOfferingEdit(client,principal,request,request.params.offeringId);const {effectiveDate,schedules}=request.body;const date=new Date(`${effectiveDate}T00:00:00Z`);if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==effectiveDate)throw failure(422,'invalid_effective_date','effectiveDate 必须是有效的校本日期');for(const row of schedules)if((row.overnight&&row.endMinute>row.startMinute)||(!row.overnight&&row.endMinute<=row.startMinute))throw failure(422,'invalid_schedule_interval','营业时段与跨夜设置不一致');const today=localDateAt(path.timezone,new Date());if(effectiveDate<=today)throw failure(409,'schedule_date_elapsed','不能修改已结束的校本营业时段');const future=await client.query('SELECT 1 FROM offering_schedules WHERE offering_id=$1 AND effective_from >= $2::date LIMIT 1 FOR UPDATE',[request.params.offeringId,effectiveDate]);if(future.rowCount)throw failure(409,'schedule_change_order','已存在更晚的排期变更');await client.query(`UPDATE offering_schedules SET effective_until=$2::date WHERE offering_id=$1 AND (effective_from IS NULL OR effective_from<$2::date) AND (effective_until IS NULL OR effective_until>$2::date)`,[request.params.offeringId,effectiveDate]);for(const row of schedules)await client.query('INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight,effective_from,effective_until) VALUES($1,$2,$3,$4,$5,$6,NULL)',[request.params.offeringId,row.weekday,row.startMinute,row.endMinute,row.overnight,effectiveDate]);const result=await client.query(`SELECT ${scheduleSelect} FROM offering_schedules WHERE offering_id=$1 AND effective_from=$2::date ORDER BY weekday,start_minute,end_minute,id`,[request.params.offeringId,effectiveDate]);const next=await finishEdit(client,request.params.offeringId,principal.schoolId,revision);await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'schedule.replace',resourceType:'schedule',resourceId:request.params.offeringId,campusId:path.campus_id,canteenId:path.canteen_id,stallId:path.stall_id,requestId:request.id,metadata:{effectiveDate,windowCount:schedules.length}});return {next,body:result.rows.map(normalizeSchedule)};
   });
   reply.header('ETag',`"${changed.next}"`);return reply.type('application/json').send(JSON.stringify(changed.body));
  }catch(error:any){return sqlConflict(error);}
 });
 app.get('/api/v1/admin/offerings/:offeringId/exceptions',{schema:{params:AdminOfferingParamsSchema,querystring:AdminAvailabilityQuerySchema,response:{200:AdminOfferingExceptionPageSchema,...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;const client=await db().connect();
  try{await requireReadPath(client,principal,request.params.offeringId);const {limit,scope,position}=pageCursor(request,request.params.offeringId,'exceptions');const result=await client.query(`SELECT ${exceptionSelect} FROM availability_exceptions WHERE offering_id=$1 AND ($2::date IS NULL OR (local_date,id)<($2::date,$3::uuid)) ORDER BY local_date DESC,id DESC LIMIT $4`,[request.params.offeringId,position?.at??null,position?.id??null,limit+1]);const hasMore=result.rows.length>limit,items=result.rows.slice(0,limit),last=items.at(-1);return {items,nextCursor:hasMore&&last?writeCursor(scope,{at:String(last.localDate),id:last.id}):null};}catch(error:any){return sqlConflict(error);}finally{client.release();}
 });
 app.post('/api/v1/admin/offerings/:offeringId/exceptions',{schema:{params:AdminOfferingParamsSchema,headers:AdminEditHeadersSchema,body:AdminOfferingExceptionInputSchema,response:{201:Etag(AdminOfferingExceptionSchema),...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  try{
   const created=await withTx(db(),async(client)=>{
    const {revision,path}=await beginOfferingEdit(client,principal,request,request.params.offeringId);const {localDate,startMinute,endMinute,kind}=request.body;if(startMinute>=endMinute)throw failure(422,'invalid_exception_window','例外时段的开始时间必须早于结束时间');const inserted=await client.query(`INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES($1,$2,$3,$4,$5) RETURNING ${exceptionSelect}`,[request.params.offeringId,localDate,startMinute,endMinute,kind]);const next=await finishEdit(client,request.params.offeringId,principal.schoolId,revision);await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'exception.create',resourceType:'exception',resourceId:inserted.rows[0].id,campusId:path.campus_id,canteenId:path.canteen_id,stallId:path.stall_id,requestId:request.id,metadata:{localDate,startMinute,endMinute,kind}});return {next,body:inserted.rows[0]};
   });
   reply.header('ETag',`"${created.next}"`);return reply.code(201).send(created.body);
  }catch(error:any){return sqlConflict(error);}
 });
 app.get('/api/v1/admin/offerings/:offeringId/availability',{schema:{params:AdminOfferingParamsSchema,response:{200:AdminOfferingAvailabilitySchema,...Responses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;const client=await db().connect();
  try{
   await requireReadPath(client,principal,request.params.offeringId);
   const limit=50;const offeringId=request.params.offeringId;
   const priceRows=await client.query(`SELECT ${priceSelect},to_char(valid_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt" FROM price_history WHERE offering_id=$1 ORDER BY valid_from DESC,id DESC LIMIT $2`,[offeringId,limit+1]);
   const scheduleRows=await client.query(`SELECT ${scheduleSelect} FROM offering_schedules WHERE offering_id=$1 ORDER BY COALESCE(effective_from::text,''),id LIMIT $2`,[offeringId,limit+1]);
   const exceptionRows=await client.query(`SELECT ${exceptionSelect} FROM availability_exceptions WHERE offering_id=$1 ORDER BY local_date DESC,id DESC LIMIT $2`,[offeringId,limit+1]);
   const pack=(kind:string,rows:any[],cursorValue:(last:any)=>{at:string;id:string})=>{
    const hasMore=rows.length>limit,items=rows.slice(0,limit),last=items.at(-1);
    return {items,nextCursor:hasMore&&last?writeCursor(JSON.stringify([kind,offeringId]),cursorValue(last)):null};
   };
   const body={
    prices:pack('prices',priceRows.rows,(last)=>({at:last.cursorAt,id:last.id})),
    schedules:pack('schedules',scheduleRows.rows,(last)=>({at:last.effectiveFrom??'',id:last.id})),
    exceptions:pack('exceptions',exceptionRows.rows,(last)=>({at:String(last.localDate),id:last.id})),
   };
   body.prices.items=body.prices.items.map(({cursorAt,...row}:any)=>row);
   body.schedules.items=body.schedules.items.map(normalizeSchedule);
   return reply.type('application/json').send(JSON.stringify(body));
  }catch(error:any){return sqlConflict(error);}finally{client.release();}
 });
}
