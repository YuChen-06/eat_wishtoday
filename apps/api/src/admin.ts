import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import {
 ProblemResponses, AdminCatalogCreateSchema, AdminCatalogUpdateSchema, AdminCatalogBulkEditSchema, AdminCatalogBulkEditResultSchema,
 AdminCatalogListQuerySchema, AdminResourceParamsSchema, AdminResourceIdParamsSchema, AdminCatalogItemSchema, AdminCatalogPageSchema, AdminEditHeadersSchema,
 AdminMenuItemCreateSchema, AdminMenuItemResultSchema,
 type AdminCatalogItem, type AdminCatalogBulkEdit, type AdminMenuItemCreate,
} from '@eat/contracts';
import { failure, withTx, checkIfMatch, type Principal } from './commands.js';
import { allowed, grantExists, hasPermission, type Path } from './auth/permissions.js';
import { readCursor, writeCursor } from './cursor.js';
import { auditAction, auditLabel, auditResource, recordAdminAudit } from './admin-audit.js';

export type Resource = 'campuses'|'canteens'|'floors'|'stalls'|'dishes'|'offerings';
export type Database = pg.Pool | pg.PoolClient;
const NOW_EXPRESSION=Symbol('now');
type ScopeSql={campusId:string;canteenId:string;stallId:string};
type KeyType='integer'|'text'|'numeric';
type SortSpec={expr:string;type:KeyType};
type Descriptor={table:string;from?:string;fields:Record<string,string>;select:string;path:string;order:string;keys:{expr:string;type:KeyType}[];scope:ScopeSql;filters:Record<string,string>;sort:Record<string,SortSpec>};
const withEtag=(schema:unknown)=>({...schema as Record<string,unknown>,headers:{ETag:Type.String({description:'Current resource revision, quoted as an entity tag'})}});
const adminResponses={...ProblemResponses};
const resources:Record<Resource,Descriptor>= {
 campuses:{table:'campuses',fields:{slug:'slug',name:'name',sortOrder:'sort_order',address:'address',overview:'overview',colleges:'colleges',majors:'majors',guidance:'guidance',enabled:'enabled'},select:'t.id,t.slug,t.name,t.sort_order AS "sortOrder",t.address,t.overview,t.colleges,t.majors,t.guidance,t.enabled,t.archived_at AS "archivedAt",t.revision',path:'SELECT id AS campus_id,NULL::uuid AS canteen_id,NULL::uuid AS stall_id FROM campuses WHERE id=$1 AND school_id=$2',order:'t.sort_order,t.name,t.id',keys:[{expr:'t.sort_order',type:'integer'},{expr:'t.name',type:'text'}],scope:{campusId:'t.id',canteenId:'NULL::uuid',stallId:'NULL::uuid'},filters:{},sort:{sortOrder:{expr:'t.sort_order',type:'integer'},name:{expr:'t.name',type:'text'}}},
 canteens:{table:'canteens',fields:{campusId:'campus_id',slug:'slug',name:'name',sortOrder:'sort_order',enabled:'enabled'},select:'t.id,t.campus_id AS "campusId",t.slug,t.name,t.sort_order AS "sortOrder",t.enabled,t.archived_at AS "archivedAt",t.revision',path:'SELECT ca.id AS campus_id,cn.id AS canteen_id,NULL::uuid AS stall_id FROM canteens cn JOIN campuses ca ON ca.id=cn.campus_id WHERE cn.id=$1 AND cn.school_id=$2',order:'t.sort_order,t.name,t.id',keys:[{expr:'t.sort_order',type:'integer'},{expr:'t.name',type:'text'}],scope:{campusId:'t.campus_id',canteenId:'t.id',stallId:'NULL::uuid'},filters:{campusId:'t.campus_id'},sort:{sortOrder:{expr:'t.sort_order',type:'integer'},name:{expr:'t.name',type:'text'}}},
 floors:{table:'floors',fields:{canteenId:'canteen_id',label:'label',sortOrder:'sort_order',enabled:'enabled'},select:'t.id,t.canteen_id AS "canteenId",t.label,t.sort_order AS "sortOrder",t.enabled,t.archived_at AS "archivedAt",t.revision',path:'SELECT ca.id AS campus_id,cn.id AS canteen_id,NULL::uuid AS stall_id FROM floors f JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE f.id=$1 AND f.school_id=$2',order:'t.sort_order,t.label,t.id',keys:[{expr:'t.sort_order',type:'integer'},{expr:'t.label',type:'text'}],scope:{campusId:'(SELECT cn.campus_id FROM canteens cn WHERE cn.id=t.canteen_id)',canteenId:'t.canteen_id',stallId:'NULL::uuid'},filters:{campusId:'(SELECT cn.campus_id FROM canteens cn WHERE cn.id=t.canteen_id)',canteenId:'t.canteen_id'},sort:{sortOrder:{expr:'t.sort_order',type:'integer'},label:{expr:'t.label',type:'text'}}},
 stalls:{table:'stalls',fields:{floorId:'floor_id',slug:'slug',name:'name',sortOrder:'sort_order',enabled:'enabled'},select:'t.id,t.floor_id AS "floorId",t.slug,t.name,t.sort_order AS "sortOrder",t.enabled,t.archived_at AS "archivedAt",t.revision',path:'SELECT ca.id AS campus_id,cn.id AS canteen_id,st.id AS stall_id FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE st.id=$1 AND st.school_id=$2',order:'t.sort_order,t.name,t.id',keys:[{expr:'t.sort_order',type:'integer'},{expr:'t.name',type:'text'}],scope:{campusId:'(SELECT cn.campus_id FROM floors f JOIN canteens cn ON cn.id=f.canteen_id WHERE f.id=t.floor_id)',canteenId:'(SELECT f.canteen_id FROM floors f WHERE f.id=t.floor_id)',stallId:'t.id'},filters:{campusId:'(SELECT cn.campus_id FROM floors f JOIN canteens cn ON cn.id=f.canteen_id WHERE f.id=t.floor_id)',canteenId:'(SELECT f.canteen_id FROM floors f WHERE f.id=t.floor_id)',floorId:'t.floor_id'},sort:{sortOrder:{expr:'t.sort_order',type:'integer'},name:{expr:'t.name',type:'text'}}},
 dishes:{table:'dishes',fields:{name:'name',canonicalKey:'canonical_key',enabled:'enabled'},select:'t.id,t.name,t.canonical_key AS "canonicalKey",t.enabled,t.archived_at AS "archivedAt",t.revision',path:'SELECT NULL::uuid AS campus_id,NULL::uuid AS canteen_id,NULL::uuid AS stall_id FROM dishes WHERE id=$1 AND school_id=$2',order:'t.name,t.id',keys:[{expr:'t.name',type:'text'}],scope:{campusId:'NULL::uuid',canteenId:'NULL::uuid',stallId:'NULL::uuid'},filters:{},sort:{name:{expr:'t.name',type:'text'}}},
 offerings:{table:'offerings',from:'offerings t JOIN dishes d ON d.id=t.dish_id AND d.school_id=t.school_id JOIN stalls st ON st.id=t.stall_id AND st.school_id=t.school_id JOIN floors f ON f.id=st.floor_id AND f.school_id=st.school_id JOIN canteens cn ON cn.id=f.canteen_id AND cn.school_id=f.school_id JOIN campuses ca ON ca.id=cn.campus_id AND ca.school_id=cn.school_id LEFT JOIN LATERAL(SELECT amount FROM price_history WHERE offering_id=t.id AND t.pricing_mode=\'fixed\' AND valid_from<=clock_timestamp() AND (valid_until IS NULL OR valid_until>clock_timestamp()) ORDER BY valid_from DESC LIMIT 1) p ON true',fields:{dishId:'dish_id',stallId:'stall_id',pricingMode:'pricing_mode',pricingNote:'pricing_note',enabled:'enabled'},select:'t.id,t.dish_id AS "dishId",t.stall_id AS "stallId",t.pricing_mode AS "pricingMode",t.pricing_note AS "pricingNote",t.enabled,t.archived_at AS "archivedAt",t.revision,d.name AS "dishName",st.name AS "stallName",cn.name AS "canteenName",ca.id AS "campusId",p.amount::text AS "currentPrice"',path:'SELECT ca.id AS campus_id,cn.id AS canteen_id,st.id AS stall_id FROM offerings o JOIN stalls st ON st.id=o.stall_id JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE o.id=$1 AND o.school_id=$2',order:'t.id',keys:[],scope:{campusId:'(SELECT cn.campus_id FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id WHERE st.id=t.stall_id)',canteenId:'(SELECT f.canteen_id FROM stalls st JOIN floors f ON f.id=st.floor_id WHERE st.id=t.stall_id)',stallId:'t.stall_id'},filters:{campusId:'(SELECT cn.campus_id FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id WHERE st.id=t.stall_id)',canteenId:'(SELECT f.canteen_id FROM stalls st JOIN floors f ON f.id=st.floor_id WHERE st.id=t.stall_id)',floorId:'(SELECT f.id FROM stalls st JOIN floors f ON f.id=st.floor_id WHERE st.id=t.stall_id)',stallId:'t.stall_id',dishId:'t.dish_id'},sort:{dishName:{expr:'d.name',type:'text'},stallName:{expr:'st.name',type:'text'},price:{expr:"COALESCE(p.amount,'NaN'::numeric)",type:'numeric'}}},
};
const fromClause=(descriptor:Descriptor)=>descriptor.from??`${descriptor.table} t`;
function resourceOf(value:unknown):Resource|null{return typeof value==='string'&&Object.hasOwn(resources,value)?value as Resource:null;}
function requireResource(value:unknown):Resource{
  const resource=resourceOf(value);
  if(!resource)throw failure(404,'catalog_resource_not_found','未找到该目录资源');
  return resource;
}
export async function pathFor(db:Database,resource:Resource,id:string,schoolId:string):Promise<Path|null>{
 const {rows}=await db.query(resources[resource].path,[id,schoolId]);
 return rows[0]?{campusId:rows[0].campus_id,canteenId:rows[0].canteen_id,stallId:rows[0].stall_id}:null;
}
async function selectCatalogRow(db:Database,resource:Resource,id:string,schoolId:string){
 const {rows}=await db.query(`SELECT ${resources[resource].select} FROM ${fromClause(resources[resource])} WHERE t.id=$1 AND t.school_id=$2`,[id,schoolId]);
 return rows[0];
}
function parentFields(resource:Resource,body:any){
 if(resource==='canteens')return {campusId:body.campusId};
 if(resource==='floors')return {canteenId:body.canteenId};
 if(resource==='stalls')return {floorId:body.floorId};
 if(resource==='offerings')return {stallId:body.stallId,dishId:body.dishId};
 return {};
}
async function creationPath(db:Database,resource:Resource,body:any,schoolId:string):Promise<Path|null>{
 if(resource==='campuses'||resource==='dishes')return {campusId:null,canteenId:null,stallId:null};
 const parent=parentFields(resource,body);
 const id=parent.campusId??parent.canteenId??parent.floorId??parent.stallId;
 const parentResource:Resource=resource==='canteens'?'campuses':resource==='floors'?'canteens':resource==='stalls'?'floors':'stalls';
 const path=await pathFor(db,parentResource,id,schoolId);
 if(!path)return null;
 const activeSql:Partial<Record<Resource,string>>={
  canteens:'SELECT 1 FROM campuses WHERE id=$1 AND school_id=$2 AND enabled=true AND archived_at IS NULL FOR SHARE',
  floors:'SELECT 1 FROM canteens cn JOIN campuses ca ON ca.id=cn.campus_id WHERE cn.id=$1 AND cn.school_id=$2 AND cn.enabled=true AND cn.archived_at IS NULL AND ca.enabled=true AND ca.archived_at IS NULL FOR SHARE OF cn,ca',
  stalls:'SELECT 1 FROM floors f JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE f.id=$1 AND f.school_id=$2 AND f.enabled=true AND f.archived_at IS NULL AND cn.enabled=true AND cn.archived_at IS NULL AND ca.enabled=true AND ca.archived_at IS NULL FOR SHARE OF f,cn,ca',
  offerings:'SELECT 1 FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE st.id=$1 AND st.school_id=$2 AND st.enabled=true AND st.archived_at IS NULL AND f.enabled=true AND f.archived_at IS NULL AND cn.enabled=true AND cn.archived_at IS NULL AND ca.enabled=true AND ca.archived_at IS NULL FOR SHARE OF st,f,cn,ca',
 };
 if(activeSql[resource]&&!(await db.query(activeSql[resource]!,[id,schoolId])).rowCount)return null;
 if(resource==='offerings'){
  const dish=await db.query('SELECT id FROM dishes WHERE id=$1 AND school_id=$2 AND enabled=true AND archived_at IS NULL FOR SHARE',[body.dishId,schoolId]);
  if(!dish.rowCount)return null;
 }
 return path;
}
function input(resource:Resource,body:any,partial:boolean){
 if(!body||typeof body!=='object'||Array.isArray(body))throw failure(422,'invalid_body','请求体必须是对象');
 const spec=resources[resource].fields;const result:Record<string,unknown>={};
 for(const [key,value] of Object.entries(body)){
  if(key==='archived'){
   if(typeof value!=='boolean')throw failure(422,'invalid_body','archived 必须是布尔值');
   result.archived_at=value?NOW_EXPRESSION:null;continue;
  }
  const column=spec[key];if(!column)throw failure(422,'invalid_body',`不支持的字段：${key}`);
  if(partial&&['campusId','canteenId','floorId','stallId','dishId'].includes(key))throw failure(422,'invalid_body','目录父级标识不可修改');
  if(['colleges','majors','guidance'].includes(key)){
   if(!Array.isArray(value))throw failure(422,'invalid_body',`${key} 必须是数组`);
   const maxItems=key==='guidance'?50:100;
   if(value.length>maxItems)throw failure(422,'invalid_body',`${key} 的项目过多`);
   for(const item of value){if(typeof item!=='string'||item.trim().length===0)throw failure(422,'invalid_body',`${key} 的每一项都必须是非空字符串`);if(item.length>(key==='guidance'?500:200))throw failure(422,'invalid_body',`${key} 的项目过长`);}
   result[column]=JSON.stringify(value);continue;
  }
  if(key==='enabled'&&typeof value!=='boolean')throw failure(422,'invalid_body','enabled 必须是布尔值');
  if(key==='pricingMode'&&value!=='fixed'&&value!=='variable')throw failure(422,'invalid_body','pricingMode 必须是 fixed 或 variable');
  if(key==='pricingNote'){
   result[column]=(value as string|null)?.trim()??null;
   continue;
  }
  if(key==='sortOrder'&&(!Number.isInteger(value)||Math.abs(value as number)>1000000))throw failure(422,'invalid_body','sortOrder 必须是整数');
  const idField=['campusId','canteenId','floorId','stallId','dishId'].includes(key);
  if(idField&&(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)))throw failure(422,'invalid_body',`${key} 必须是 UUID`);
  if(!idField&&!['enabled','sortOrder'].includes(key)&&((value===null&&key!=='canonicalKey')||(value!==null&&typeof value!=='string')))throw failure(422,'invalid_body',`${key} 必须是字符串`);
  if(typeof value==='string'&&value.trim().length===0&&key!=='address'&&key!=='overview')throw failure(422,'invalid_body',`${key} 不能为空`);
  if(typeof value==='string'&&value.length>(key==='overview'?500:200))throw failure(422,'invalid_body',`${key} 过长`);
  result[column]=value;
 }
 if(!partial){for(const key of Object.keys(spec)){if(!['sortOrder','enabled','canonicalKey','pricingMode','pricingNote','address','overview','colleges','majors','guidance'].includes(key)&&result[spec[key]]===undefined)throw failure(422,'invalid_body',`缺少必填字段：${key}`);}}
 if(!Object.keys(result).length)throw failure(422,'invalid_body','未提供任何字段');
 return result;
}
async function prepareCatalogEdit(client:Database,user:Principal,resource:Resource,id:string){
 const path=await pathFor(client,resource,id,user.schoolId);if(!path)throw failure(404,'not_found','未找到该目录资源');
 if(!await allowed(client,user,'catalog.edit',path))throw failure(403,'forbidden','没有该目录范围的权限');
 const current=await client.query(`SELECT revision${resource==='offerings'?',pricing_mode,pricing_note':''} FROM ${resources[resource].table} WHERE id=$1 AND school_id=$2 FOR UPDATE`,[id,user.schoolId]);
 if(!current.rowCount)throw failure(404,'not_found','未找到该目录资源');
 return {path,current:current.rows[0] as {revision:number;pricing_mode?:string;pricing_note?:string|null}};
}
function validatePricingNote(mode: unknown, note: unknown) {
 if(mode!=='variable'&&note!=null)throw failure(422,'invalid_body','仅现场定价可填写计价说明');
}
type PreparedCatalogEdit = Awaited<ReturnType<typeof prepareCatalogEdit>>;
async function applyCatalogEdit(client:pg.PoolClient,user:Principal,request:any,resource:Resource,id:string,body:any,prepared:PreparedCatalogEdit){
 const values=input(resource,body,true);
 const changedFields=Object.keys(body);
 if(resource==='offerings'){
  validatePricingNote(values.pricing_mode??prepared.current.pricing_mode,values.pricing_note);
  if(values.pricing_mode==='fixed'&&prepared.current.pricing_note!=null){
   values.pricing_note=null;
   if(!Object.hasOwn(body,'pricingNote'))changedFields.push('pricingNote');
  }
 }
 if(resource==='offerings'&&prepared.current.pricing_mode==='fixed'&&values.pricing_mode==='variable'){
  const { rows: [{ at }] } = await client.query('SELECT clock_timestamp()::text AS at');
  const future = await client.query('SELECT 1 FROM price_history WHERE offering_id=$1 AND valid_from>=$2 LIMIT 1',[id,at]);
  if(future.rowCount)throw failure(409,'future_price_exists','该供应项已有未来生效价格，请先调整价格计划');
  await client.query('UPDATE price_history SET valid_until=$2 WHERE offering_id=$1 AND valid_from<$2 AND (valid_until IS NULL OR valid_until>$2)',[id,at]);
 }
 const columns=Object.keys(values);const params=columns.filter(k=>values[k]!==NOW_EXPRESSION).map(k=>values[k]);
 const sets=columns.map((k,i)=>`${k}=${values[k]===NOW_EXPRESSION?'now()':`$${columns.slice(0,i).filter(previous=>values[previous]!==NOW_EXPRESSION).length+1}`}`);sets.push('revision=revision+1');
 params.push(id,user.schoolId,Number(prepared.current.revision));
 const result=await client.query(`UPDATE ${resources[resource].table} SET ${sets.join(',')} WHERE id=$${params.length-2} AND school_id=$${params.length-1} AND revision=$${params.length} RETURNING id`,[...params]);
 if(!result.rowCount)throw failure(412,'revision_mismatch','目录版本已变化，请刷新后重试');
 await recordAdminAudit(client,{schoolId:user.schoolId,actorUserId:user.id,action:auditAction(body),resourceType:auditResource(resource),resourceId:id,campusId:prepared.path.campusId,canteenId:prepared.path.canteenId,stallId:prepared.path.stallId,requestId:request.id,metadata:{label:auditLabel(resource,body),changedFields}});
 return selectCatalogRow(client,resource,id,user.schoolId);
}
async function bumpCatalogRevision(client:pg.PoolClient,schoolId:string){await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1',[schoolId]);}
function cursorValue(type:KeyType,value:string){if(type==='integer')return /^-?(0|[1-9]\d*)$/.test(value);if(type==='numeric')return value==='NaN'||/^-?\d+(\.\d+)?$/.test(value);return value.length<=200;}
function cast(type:KeyType){return type==='integer'?'integer':type==='numeric'?'numeric':'text';}
function defaultKeyValue(expr:string,row:any){return expr==='t.sort_order'?String(row.sortOrder):expr.endsWith('.name')?String(row.name):String(row.label);}
export function registerAdminRoutes(app:FastifyInstance,db:()=>pg.Pool,user:(request:any,reply:any)=>Promise<Principal|null>){
 app.post('/api/v1/admin/stalls/:stallId/menu-items',{schema:{tags:['admin'],params:Type.Object({stallId:Type.String({format:'uuid'})},{additionalProperties:false}),body:AdminMenuItemCreateSchema,response:{201:AdminMenuItemResultSchema,...adminResponses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const created=await withTx(db(),async(client)=>{
   const path=await pathFor(client,'stalls',request.params.stallId,principal.schoolId);if(!path)throw failure(404,'not_found','未找到该窗口');if(!await allowed(client,principal,'catalog.edit',path))throw failure(403,'forbidden','没有该目录范围的权限');
   const input=request.body as AdminMenuItemCreate;
   if(input.pricingMode==='variable'&&input.price!==undefined)throw failure(422,'invalid_body','现场定价不接受固定价格');
   const pricingNote=input.pricingNote?.trim()??null;
   validatePricingNote(input.pricingMode,pricingNote);
   const dish=await client.query('INSERT INTO dishes(school_id,name,canonical_key) VALUES($1,$2,$3) ON CONFLICT(school_id,canonical_key) DO NOTHING RETURNING id,name,revision,enabled,archived_at',[principal.schoolId,input.dishName,input.dishKey]);
   const existingDish=dish.rowCount?dish.rows[0]: (await client.query('SELECT id,name,revision,enabled,archived_at FROM dishes WHERE school_id=$1 AND canonical_key=$2 FOR SHARE',[principal.schoolId,input.dishKey])).rows[0];
   if(!existingDish||existingDish.name!==input.dishName)throw failure(409,'dish_key_conflict','菜品键已对应其他名称');
   if(!existingDish.enabled||existingDish.archived_at)throw failure(409,'dish_inactive','对应菜品已停用或归档，请先在目录中恢复');
   const inserted=await client.query('INSERT INTO offerings(school_id,dish_id,stall_id,pricing_mode,pricing_note,enabled) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(school_id,dish_id,stall_id) DO NOTHING RETURNING id,revision',[principal.schoolId,existingDish.id,request.params.stallId,input.pricingMode,pricingNote,input.enabled??true]);
   if(!inserted.rowCount)throw failure(409,'offering_exists','该窗口已存在此菜品');
   const offering=inserted.rows[0];if(input.pricingMode==='fixed'&&input.price!==undefined)await client.query("INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES($1,$2,'CNY',clock_timestamp())",[offering.id,input.price]);
   await bumpCatalogRevision(client,principal.schoolId);
   await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'create',resourceType:'offering',resourceId:offering.id,...path,requestId:request.id,metadata:{label:input.dishName,dishKey:input.dishKey,pricingMode:input.pricingMode,pricingNote,priceAdded:input.price!==undefined}});
   return {dishId:existingDish.id,offeringId:offering.id,pricingMode:input.pricingMode,revision:offering.revision};
  });
  reply.header('ETag',`"${created.revision}"`);return reply.code(201).send(created);
 });
 app.get('/api/v1/admin/catalog/:resource',{schema:{params:AdminResourceParamsSchema,querystring:AdminCatalogListQuerySchema,response:{200:AdminCatalogPageSchema,...adminResponses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const resource=requireResource(request.params.resource);
  if(!await hasPermission(db(),principal,'catalog.read'))throw failure(403,'forbidden','需要目录查看权限');
  const query=request.query as Record<string,string|number|undefined>;
  const descriptor=resources[resource];
  if(Object.entries(query).some(([key,value])=>typeof value!=='string'&&!(key==='limit'&&typeof value==='number')))throw failure(422,'invalid_filter','查询参数格式无效');
  const allowedFilters=new Set(['q','enabled','archived','cursor','limit','sort',...Object.keys(descriptor.filters)]);
  if(Object.keys(query).some(key=>!allowedFilters.has(key)))throw failure(422,'invalid_filter','该资源不支持此筛选条件');
  const q=typeof query.q==='string'?query.q.trim()||null:null;
  if(q&&q.length>100)throw failure(422,'invalid_filter','搜索内容过长');
  if(typeof query.cursor==='string'&&query.cursor.length>2000)throw failure(400,'invalid_cursor','目录分页游标无效');
  if((typeof query.enabled==='string'&&!['true','false'].includes(query.enabled))||(typeof query.archived==='string'&&!['true','false'].includes(query.archived)))throw failure(422,'invalid_filter','布尔筛选条件只能是 true 或 false');
  const limit=query.limit===undefined?50:Number(query.limit);
  if(!Number.isInteger(limit)||limit<1||limit>100)throw failure(422,'invalid_filter','limit 必须是 1 到 100 的整数');
  for(const key of Object.keys(descriptor.filters)){const value=query[key];if(typeof value==='string'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw failure(422,'invalid_filter',`${key} 必须是 UUID`);}
  const sortParam=typeof query.sort==='string'&&query.sort.length?query.sort:null;
  if(typeof query.sort==='string'&&!query.sort.length)throw failure(422,'invalid_filter','sort 不能为空');
  const descending=sortParam?.startsWith('-')??false;
  const sortName=sortParam?(descending?sortParam.slice(1):sortParam):null;
  if(sortName!==null&&!descriptor.sort[sortName])throw failure(422,'invalid_filter','该资源不支持此排序字段');
  const sortSpec=sortName?descriptor.sort[sortName]!:null;
  const keySpecs=sortSpec?[sortSpec]:descriptor.keys;
  const revision=await db().query('SELECT catalog_revision FROM schools WHERE id=$1',[principal.schoolId]);
  const filters=Object.fromEntries(['enabled','archived',...Object.keys(descriptor.filters)].map(key=>[key,query[key]??null]));
  const scope=JSON.stringify([resource,principal.schoolId,principal.id,revision.rows[0]?.catalog_revision,descriptor.order,q,filters,sortParam??'default']);
  let position:Record<string,string>|null=null;
  if(typeof query.cursor==='string'&&query.cursor){
   const cursorPosition=readCursor(query.cursor,scope);position=cursorPosition;
   const expected=[...keySpecs.map((_,index)=>`k${index}`),'id'];
   if(Object.keys(cursorPosition).length!==expected.length||expected.some(key=>typeof cursorPosition[key]!=='string')||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursorPosition.id!))throw failure(400,'invalid_cursor','目录分页游标无效');
   for(const [index,spec] of keySpecs.entries())if(!cursorValue(spec.type,cursorPosition[`k${index}`]!))throw failure(400,'invalid_cursor','目录分页游标无效');
  }
  const params:unknown[]=[principal.schoolId];
  const where=[`t.school_id=$1`];
  const bind=(value:unknown)=>{params.push(value);return `$${params.length}`;};
  if(q)where.push(resource==='offerings'?`(to_jsonb(t)::text ILIKE '%'||${bind(q)}||'%' OR d.name ILIKE '%'||${bind(q)}||'%' OR st.name ILIKE '%'||${bind(q)}||'%')`:`to_jsonb(t)::text ILIKE '%'||${bind(q)}||'%'`);
  if(query.enabled!==undefined)where.push(`t.enabled=${bind(query.enabled==='true')}`);
  if(query.archived!==undefined)where.push(`(t.archived_at IS NOT NULL)=${bind(query.archived==='true')}`);
  for(const [key,column] of Object.entries(descriptor.filters))if(query[key])where.push(`${column}=${bind(query[key])}::uuid`);
  where.push(grantExists({user:bind(principal.id),school:'t.school_id',permission:'catalog.read',scope:{campus:descriptor.scope.campusId,canteen:descriptor.scope.canteenId,stall:descriptor.scope.stallId}}));
  if(position){
   const exprs=[...keySpecs.map(spec=>spec.expr),'t.id'];
   const casts=[...keySpecs.map(spec=>`::${cast(spec.type)}`),'::uuid'];
   const values=[...keySpecs.map((_,index)=>position![`k${index}`]!),position.id!];
   where.push(`(${exprs.join(',')}) ${descending?'<':'>'} (${values.map((value,index)=>`${bind(value)}${casts[index]}`).join(',')})`);
  }
  const order=sortSpec?`${sortSpec.expr} ${descending?'DESC':'ASC'},t.id ${descending?'DESC':'ASC'}`:descriptor.order;
  const result=await db().query(`SELECT ${descriptor.select}${sortSpec?`,${sortSpec.expr} AS "__sort"`:''} FROM ${fromClause(descriptor)} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${bind(limit+1)}`,params);
  const hasMore=result.rows.length>limit;const page=result.rows.slice(0,limit);const last=page.at(-1);let nextCursor:null|string=null;
  if(hasMore&&last){const values=sortSpec?[String(last.__sort)]:descriptor.keys.map(spec=>defaultKeyValue(spec.expr,last));nextCursor=writeCursor(scope,Object.fromEntries([...values.map((value,index)=>[`k${index}`,value]),['id',last.id]]));}
  const items=sortSpec?page.map(({__sort,...row}:any)=>row):page;
  return reply.header('Cache-Control','no-store').send({items,nextCursor});
 });
 app.post('/api/v1/admin/catalog/:resource',{schema:{params:AdminResourceParamsSchema,body:AdminCatalogCreateSchema,response:{201:withEtag(AdminCatalogItemSchema),...adminResponses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const resource=requireResource(request.params.resource);
  try{
   const created=await withTx(db(),async(client)=>{
    const values=input(resource,request.body,false);const path=await creationPath(client,resource,request.body,principal.schoolId);
    if(!path)throw failure(404,'parent_not_found','未找到目录父级');
    if(!await allowed(client,principal,'catalog.edit',path))throw failure(403,'forbidden','没有该目录范围的权限');
    if(resource==='offerings')validatePricingNote(values.pricing_mode,values.pricing_note);
    const keys=Object.keys(values);const cols=keys;const params=keys.filter(k=>values[k]!==NOW_EXPRESSION).map(k=>values[k]);
    const sqlValues=keys.map((k,i)=>values[k]===NOW_EXPRESSION?'now()':`$${keys.slice(0,i).filter(previous=>values[previous]!==NOW_EXPRESSION).length+1}`);
    const inserted=await client.query(`INSERT INTO ${resources[resource].table}(school_id,${cols.join(',')}) VALUES($${params.length+1},${sqlValues.join(',')}) RETURNING id`,[...params,principal.schoolId]);
    await bumpCatalogRevision(client,principal.schoolId);
    const row=await selectCatalogRow(client,resource,inserted.rows[0].id,principal.schoolId);
    await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'create',resourceType:auditResource(resource),resourceId:row.id,campusId:path.campusId,canteenId:path.canteenId,stallId:path.stallId,requestId:request.id,metadata:{label:auditLabel(resource,request.body),changedFields:Object.keys(request.body)}});
    return row;
   });
   reply.header('ETag',`"${created.revision}"`);
   return reply.code(201).send(created);
  }catch(error:any){if(error.code==='23505'||error.code==='23503')throw failure(409,'catalog_conflict','目录数据冲突，请刷新后重试');throw error;}
 });
 app.patch('/api/v1/admin/catalog/:resource/:id',{schema:{params:AdminResourceIdParamsSchema,headers:AdminEditHeadersSchema,body:AdminCatalogUpdateSchema,response:{200:withEtag(AdminCatalogItemSchema),...adminResponses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const resource=requireResource(request.params.resource);
  try{
   const updated=await withTx(db(),async(client)=>{
    const prepared=await prepareCatalogEdit(client,principal,resource,request.params.id);
    checkIfMatch(request,Number(prepared.current.revision));
    const row=await applyCatalogEdit(client,principal,request,resource,request.params.id,request.body,prepared);
    await bumpCatalogRevision(client,principal.schoolId);
    return row;
   });
   reply.header('ETag',`"${updated.revision}"`);return updated;
  }catch(error:any){if(error.code==='23505'||error.code==='23503')throw failure(409,'catalog_conflict','目录数据冲突，请刷新后重试');throw error;}
 });
 app.patch('/api/v1/admin/catalog/:resource',{schema:{params:AdminResourceParamsSchema,body:AdminCatalogBulkEditSchema,response:{200:AdminCatalogBulkEditResultSchema,...adminResponses}}},async(request:any,reply:any)=>{
  const principal=await user(request,reply);if(!principal)return;
  const resource=requireResource(request.params.resource);
  const body=request.body as AdminCatalogBulkEdit;
  if(new Set(body.items.map(item=>item.id)).size!==body.items.length)throw failure(422,'invalid_body','目录条目不能重复');
  try{
   const result=await withTx(db(),async(client)=>{
    const preparedById=new Map<string,PreparedCatalogEdit>();const stale=new Set<string>();
    for(const item of [...body.items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)){
     const edit=await prepareCatalogEdit(client,principal,resource,item.id);
     if(Number(edit.current.revision)!==item.revision)stale.add(item.id);
     preparedById.set(item.id,edit);
    }
    const staleIds=body.items.filter(item=>stale.has(item.id)).map(item=>item.id);
    if(staleIds.length)throw failure(412,'revision_mismatch','目录版本已变化，请刷新后重试',{staleIds});
    const items:AdminCatalogItem[]=[];
    for(const item of body.items)items.push(await applyCatalogEdit(client,principal,request,resource,item.id,item.changes,preparedById.get(item.id)!));
    await bumpCatalogRevision(client,principal.schoolId);
    return {items};
   });
   return result;
  }catch(error:any){if(error.code==='23505'||error.code==='23503')throw failure(409,'catalog_conflict','目录数据冲突，请刷新后重试');throw error;}
 });
}
