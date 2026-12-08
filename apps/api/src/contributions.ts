import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import {
 ProblemResponses, AdminSubmissionKindSchema, AdminSubmissionSchema, AdminSubmissionsQuerySchema, AdminSubmissionsPageSchema,
 AdminSubmissionResolveSchema, AdminSubmissionMediaQuerySchema, AdminSubmissionParamsSchema, AdminAnnouncementInputSchema, AdminAnnouncementSchema, AdminAnnouncementsQuerySchema, AdminAnnouncementsPageSchema,
 AdminAnnouncementParamsSchema, AdminAnnouncementHeadersSchema,
} from '@eat/contracts';
import type { Principal } from './commands.js';
import { checkIfMatch, failure, withTx } from './commands.js';
import { allowed, grantExists, hasPermission, hasSchoolPermission } from './auth/permissions.js';
import { isUuid, readCursor, writeCursor } from './cursor.js';
import { recordAdminAudit } from './admin-audit.js';
import type { MediaStorage } from './infrastructure/media-storage.js';
import { normalizeImage } from './image-processing.js';

type User = (request:any,reply:any)=>Promise<Principal|null>;
const Id=Type.String({format:'uuid'});
const Errors={...ProblemResponses};
const CreateSubmission=Type.Object({kind:AdminSubmissionKindSchema,stallId:Type.Optional(Id),offeringId:Type.Optional(Id),message:Type.String({minLength:1,maxLength:2000})},{additionalProperties:false});
const CTA_PATH=/^\/(?:feedback|account|explore|history|offerings\/[0-9a-f-]{36})$/i;
function validateCta(label:string|null|undefined,path:string|null|undefined){const hasLabel=typeof label==='string'&&label.length>0;const hasPath=typeof path==='string'&&path.length>0;if(hasLabel!==hasPath||hasPath&&!CTA_PATH.test(path!))throw failure(422,'invalid_announcement_cta','公告按钮必须使用允许的内部路径');}
function announcementText(b:any){const title=b.title.trim();const message=b.message.trim();if(!title||!message)throw failure(422,'invalid_announcement','公告标题和内容不能为空');if(b.startsAt&&b.endsAt&&Date.parse(b.startsAt)>=Date.parse(b.endsAt))throw failure(422,'invalid_announcement_window','公告开始时间必须早于结束时间');return {title,message};}
async function canManageAnnouncement(db:pg.Pool|pg.PoolClient,principal:Principal,campusId:string|null){return campusId===null?hasSchoolPermission(db,principal,'catalog.edit'):allowed(db,principal,'catalog.edit',{campusId,canteenId:null,stallId:null});}
const announcementSelect='a.id,a.campus_id AS "campusId",a.title,a.message,a.enabled,a.dismissible,a.starts_at AS "startsAt",a.ends_at AS "endsAt",a.cta_label AS "ctaLabel",a.cta_path AS "ctaPath",a.revision,a.archived_at AS "archivedAt"';
const CURSOR_INSTANT=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function isCursorInstant(value:unknown){return typeof value==='string'&&CURSOR_INSTANT.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value.slice(0,23)+'Z';}
function cursorPosition(cursor:string,scope:string,code:string,detail:string){const position=readCursor(cursor,scope);if(!isCursorInstant(position.at)||!isUuid(position.id))throw failure(400,code,detail);return position;}

export function registerContributionRoutes(app:FastifyInstance,db:()=>pg.Pool,user:User,storage:MediaStorage,school:()=>Promise<{id:string}>){
  app.get('/api/v1/me/submissions',{schema:{tags:['submissions'],response:{200:Type.Object({items:Type.Array(AdminSubmissionSchema)}),...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;
    const {rows}=await db().query(`SELECT id,kind,status,stall_id AS "stallId",offering_id AS "offeringId",message,media_id AS "mediaId",resolution_reason AS "resolutionReason",created_at AS "createdAt",updated_at AS "updatedAt",resolved_at AS "resolvedAt" FROM submissions WHERE school_id=$1 AND submitter_id=$2 ORDER BY created_at DESC,id DESC LIMIT 100`,[p.schoolId,p.id]);
    return {items:rows};
  });
  app.post('/api/v1/me/submissions',{config:{rateLimit:{max:10,timeWindow:'1 hour'}},schema:{tags:['submissions'],headers:Type.Object({'idempotency-key':Type.String({minLength:8,maxLength:128})},{additionalProperties:true}),body:CreateSubmission,response:{200:AdminSubmissionSchema,201:AdminSubmissionSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const b=request.body as any;const key=request.headers['idempotency-key'];if(typeof key!=='string'||key.length<8||key.length>128)throw failure(422,'idempotency_key_required','请求缺少幂等键');const digest=createHash('sha256').update(JSON.stringify({kind:b.kind,stallId:b.stallId??null,offeringId:b.offeringId??null,message:b.message.trim()})).digest('hex');
    if((b.kind==='stall_wayfinding')!==Boolean(b.stallId)||(b.kind==='offering_correction')!==Boolean(b.offeringId)||(b.kind==='product_feedback'&&(b.stallId||b.offeringId)))throw failure(422,'invalid_submission_target','提交类型与目标不匹配');
    if(b.kind==='stall_wayfinding'&&b.message.trim().length>500)throw failure(422,'invalid_submission_message','窗口导视说明不能超过 500 字');
    if(!b.message.trim())throw failure(422,'invalid_submission_message','说明不能为空');
    const target=b.stallId?'stalls':b.offeringId?'offerings':null;
    if(target){const found=await db().query(`SELECT 1 FROM ${target} WHERE id=$1 AND school_id=$2 AND enabled AND archived_at IS NULL`,[b.stallId??b.offeringId,p.schoolId]);if(!found.rowCount)throw failure(404,'catalog_target_not_found','目录目标当前不可用');}
    const created=await db().query(`INSERT INTO submissions(school_id,submitter_id,idempotency_key,request_digest,kind,stall_id,offering_id,message) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(school_id,submitter_id,idempotency_key) DO NOTHING RETURNING id,kind,status,stall_id AS "stallId",offering_id AS "offeringId",message,media_id AS "mediaId",resolution_reason AS "resolutionReason",created_at AS "createdAt",updated_at AS "updatedAt",resolved_at AS "resolvedAt"`,[p.schoolId,p.id,key,digest,b.kind,b.stallId??null,b.offeringId??null,b.message.trim()]);
    if(created.rowCount)return reply.code(201).send(created.rows[0]);
    const existing=await db().query(`SELECT request_digest,id,kind,status,stall_id AS "stallId",offering_id AS "offeringId",message,media_id AS "mediaId",resolution_reason AS "resolutionReason",created_at AS "createdAt",updated_at AS "updatedAt",resolved_at AS "resolvedAt" FROM submissions WHERE school_id=$1 AND submitter_id=$2 AND idempotency_key=$3`,[p.schoolId,p.id,key]);if(existing.rows[0]?.request_digest!==digest)throw failure(409,'idempotency_key_reused','同一请求键对应了不同内容');const {request_digest:_,...response}=existing.rows[0];return response;
  });
  app.post('/api/v1/me/submissions/:id/media',{config:{rateLimit:{max:5,timeWindow:'1 hour'}},schema:{tags:['submissions'],params:Type.Object({id:Id}),consumes:['multipart/form-data'],body:Type.Any(),response:{200:Type.Object({mediaId:Id}),...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;
    const part=await request.file();if(!part)throw failure(422,'image_required','请选择一张图片');const input=await part.toBuffer();if(part.file.truncated)throw failure(413,'image_too_large','图片超过 8 MiB 限制');const mediaBytes=await normalizeImage(input,part.mimetype);
    const stored:{key:string|null}={key:null};
    try{
      return await withTx(db(),async client=>{
        const owned=await client.query(`SELECT status,kind,stall_id,media_id FROM submissions WHERE id=$1 AND school_id=$2 AND submitter_id=$3 FOR UPDATE`,[request.params.id,p.schoolId,p.id]);
        if(!owned.rowCount||owned.rows[0].kind!=='stall_wayfinding')throw failure(404,'submission_not_found','待处理的窗口导视提交不存在');
        if(owned.rows[0].status!=='pending')throw failure(409,'submission_resolved','已处理的提交不能再上传照片');
        if(owned.rows[0].media_id)return {mediaId:owned.rows[0].media_id};
        const mediaId=randomUUID();stored.key=`${mediaId}.webp`;await storage.put(stored.key,mediaBytes.data);await storage.put(`${mediaId}-thumb.webp`,mediaBytes.thumbnail);
        await client.query(`INSERT INTO media(id,school_id,storage_key,content_type,byte_size,width,height,checksum,status,created_by) VALUES($1,$2,$3,'image/webp',$4,$5,$6,$7,'ready',$8)`,[mediaId,p.schoolId,stored.key,mediaBytes.data.byteLength,mediaBytes.info.width,mediaBytes.info.height,createHash('sha256').update(mediaBytes.data).digest('hex'),p.id]);
        await client.query('UPDATE submissions SET media_id=$1,updated_at=now() WHERE id=$2',[mediaId,request.params.id]);return {mediaId};
      });
    }catch(error){if(stored.key){await storage.remove(stored.key).catch(()=>{});await storage.remove(stored.key.replace(/\.webp$/,'-thumb.webp')).catch(()=>{});}throw error;}
  });
  app.delete('/api/v1/me/submissions/:id',{schema:{tags:['submissions'],params:Type.Object({id:Id}),response:{204:Type.Null(),...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const result=await db().query(`UPDATE submissions SET status='withdrawn',resolved_at=now(),updated_at=now() WHERE id=$1 AND school_id=$2 AND submitter_id=$3 AND status='pending' RETURNING id`,[request.params.id,p.schoolId,p.id]);
    if(!result.rowCount)throw failure(404,'submission_not_found','待处理的提交不存在');return reply.code(204).send();
  });
  app.get('/api/v1/admin/submissions',{schema:{tags:['admin'],querystring:AdminSubmissionsQuerySchema,response:{200:AdminSubmissionsPageSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const status=request.query.status??'pending';const limit=Number(request.query.limit??50);
    const scope=JSON.stringify(['admin-submissions',p.schoolId,p.id,status,request.query.kind??null]);
    const position=request.query.cursor?cursorPosition(request.query.cursor,scope,'invalid_cursor','提交分页游标无效'):null;
    const {rows}=await db().query(`SELECT s.id,s.kind,s.status,s.stall_id AS "stallId",s.offering_id AS "offeringId",s.message,s.media_id AS "mediaId",s.resolution_reason AS "resolutionReason",s.created_at AS "createdAt",s.updated_at AS "updatedAt",s.resolved_at AS "resolvedAt",u.nickname AS "submitterLabel",COALESCE(st.name,d.name) AS "targetLabel",to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
      FROM submissions s JOIN users u ON u.id=s.submitter_id AND u.school_id=s.school_id LEFT JOIN stalls st ON st.id=s.stall_id AND st.school_id=s.school_id LEFT JOIN offerings o ON o.id=s.offering_id AND o.school_id=s.school_id LEFT JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id
      LEFT JOIN LATERAL(SELECT ca.id AS campus_id,cn.id AS canteen_id,sx.id AS stall_id FROM stalls sx JOIN floors f ON f.id=sx.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE sx.school_id=$1 AND sx.id=COALESCE(st.id,o.stall_id)) scope_path ON true
      WHERE s.school_id=$1 AND s.status=$2 AND ($3::text IS NULL OR s.kind=$3) AND ($5::timestamptz IS NULL OR (s.created_at,s.id)<($5,$6::uuid)) AND ((s.kind<>'product_feedback' AND ${grantExists({user:'$4',school:'$1',permission:'catalog.read',scope:{campus:'scope_path.campus_id',canteen:'scope_path.canteen_id',stall:'scope_path.stall_id'}})}) OR (s.kind='product_feedback' AND ${grantExists({user:'$4',school:'$1',permission:'catalog.read',schoolWide:true})}))
      ORDER BY s.created_at DESC,s.id DESC LIMIT $7`,[p.schoolId,status,request.query.kind??null,p.id,position?.at??null,position?.id??null,limit+1]);
    const hasMore=rows.length>limit,page=rows.slice(0,limit),last=page.at(-1),items=page.map(({cursorAt,...row}:any)=>row);
    return {items,nextCursor:hasMore&&last?writeCursor(scope,{at:last.cursorAt,id:last.id}):null};
  });
  app.get('/api/v1/admin/submissions/:id/media',{schema:{tags:['admin'],params:AdminSubmissionParamsSchema,querystring:AdminSubmissionMediaQuerySchema,response:{200:Type.String({format:'binary'}),...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const result=await db().query("SELECT stall_id,offering_id,media_id FROM submissions WHERE id=$1 AND school_id=$2 AND kind='stall_wayfinding'",[request.params.id,p.schoolId]);if(!result.rowCount||!result.rows[0].media_id)throw failure(404,'submission_media_not_found','提交图片不存在');const row=result.rows[0];let path:any=null;
    if(row.stall_id){const r=await db().query(`SELECT ca.id AS "campusId",cn.id AS "canteenId",st.id AS "stallId" FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE st.id=$1 AND st.school_id=$2`,[row.stall_id,p.schoolId]);path=r.rows[0];}
    if(!path||!await allowed(db(),p,'catalog.read',path))throw failure(403,'forbidden','没有该目录范围的读取权限');const media=await db().query("SELECT storage_key FROM media WHERE id=$1 AND school_id=$2 AND status='ready' AND archived_at IS NULL",[row.media_id,p.schoolId]);if(!media.rowCount)throw failure(404,'submission_media_not_found','提交图片不存在');const key=String(media.rows[0].storage_key).replace(/\.webp$/,request.query.variant==='thumb'?'-thumb.webp':'.webp');const bytes=await storage.get(key);if(!bytes)throw failure(404,'submission_media_not_found','提交图片不存在');reply.header('Content-Type','image/webp').header('Cache-Control','private,no-store');return reply.send(bytes);
  });
  app.post('/api/v1/admin/submissions/:id/resolve',{schema:{tags:['admin'],params:AdminSubmissionParamsSchema,body:AdminSubmissionResolveSchema,response:{200:AdminSubmissionSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;
    return withTx(db(),async client=>{const result=await client.query(`SELECT * FROM submissions WHERE id=$1 AND school_id=$2 FOR UPDATE`,[request.params.id,p.schoolId]);if(!result.rowCount)throw failure(404,'submission_not_found','提交不存在');const s=result.rows[0];if(s.status!=='pending')throw failure(409,'submission_resolved','提交已处理，不能重复操作');
      let path:{campusId:string|null;canteenId:string|null;stallId:string|null}|null=null;
      if(s.stall_id){const r=await client.query(`SELECT ca.id AS "campusId",cn.id AS "canteenId",st.id AS "stallId" FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE st.id=$1 AND st.school_id=$2`,[s.stall_id,p.schoolId]);path=r.rows[0]??null;}
      if(s.offering_id){const r=await client.query(`SELECT ca.id AS "campusId",cn.id AS "canteenId",st.id AS "stallId" FROM offerings o JOIN stalls st ON st.id=o.stall_id JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id WHERE o.id=$1 AND o.school_id=$2`,[s.offering_id,p.schoolId]);path=r.rows[0]??null;}
      if(s.stall_id||s.offering_id){if(!path||!await allowed(client,p,'catalog.edit',path))throw failure(403,'forbidden','没有该目录范围的编辑权限');}
      else if(!await hasSchoolPermission(client,p,'catalog.edit'))throw failure(403,'forbidden','需要学校级目录编辑权限');
      if(request.body.status==='accepted'&&s.kind==='stall_wayfinding'&&s.media_id){await client.query('SELECT id FROM stalls WHERE id=$1 AND school_id=$2 FOR UPDATE',[s.stall_id,p.schoolId]);const existing=await client.query('SELECT count(*)::int AS count,COALESCE(max(sort_order),-1)+1 AS next FROM stall_media WHERE school_id=$1 AND stall_id=$2',[p.schoolId,s.stall_id]);if(Number(existing.rows[0].count)>=12)throw failure(409,'stall_media_limit','窗口照片已达到上限');const cover=Number(existing.rows[0].count)===0;await client.query(`INSERT INTO stall_media(school_id,stall_id,media_id,sort_order,cover,alt_text) VALUES($1,$2,$3,$4,$5,$6)`,[p.schoolId,s.stall_id,s.media_id,Number(existing.rows[0].next),cover,'用户提交的窗口导视照片']);await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1',[p.schoolId]);await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:'media.attach',resourceType:'media',resourceId:s.media_id,campusId:path!.campusId,canteenId:path!.canteenId,stallId:s.stall_id,requestId:request.id,metadata:{ownerType:'stalls',ownerId:s.stall_id,source:'submission'}});}
      const updated=await client.query(`UPDATE submissions SET status=$1,resolution_reason=$2,resolved_by=$3,resolved_at=now(),updated_at=now() WHERE id=$4 RETURNING id,kind,status,stall_id AS "stallId",offering_id AS "offeringId",message,media_id AS "mediaId",resolution_reason AS "resolutionReason",created_at AS "createdAt",updated_at AS "updatedAt",resolved_at AS "resolvedAt"`,[request.body.status,request.body.reason?.trim()||null,p.id,s.id]);
      await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:request.body.status==='accepted'?'submission.accept':'submission.reject',resourceType:'submission',resourceId:s.id,campusId:path?.campusId,canteenId:path?.canteenId,stallId:path?.stallId,requestId:request.id,metadata:{kind:s.kind,status:request.body.status,hasReason:Boolean(request.body.reason)}});
      return updated.rows[0];
    });
  });

  app.get('/api/v1/announcements',{schema:{tags:['announcements'],querystring:Type.Object({campusId:Type.Optional(Id)},{additionalProperties:false}),response:{200:Type.Union([Type.Object({id:Id,title:Type.String(),message:Type.String(),dismissible:Type.Boolean(),revision:Type.Integer(),ctaLabel:Type.Union([Type.String(),Type.Null()]),ctaPath:Type.Union([Type.String(),Type.Null()])}),Type.Null()]),...Errors}}},async(request:any)=>{
    const current=await school();
    const {rows}=await db().query(`SELECT id,title,message,dismissible,revision,cta_label AS "ctaLabel",cta_path AS "ctaPath" FROM announcements WHERE school_id=$1 AND enabled AND archived_at IS NULL AND (campus_id IS NULL OR campus_id=$2) AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now()) ORDER BY (campus_id IS NOT NULL) DESC,updated_at DESC LIMIT 1`,[current.id,request.query.campusId??null]);
    return rows[0]??null;
  });
  app.get('/api/v1/admin/announcements',{schema:{tags:['admin'],querystring:AdminAnnouncementsQuerySchema,response:{200:AdminAnnouncementsPageSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;if(!await hasPermission(db(),p,'catalog.read'))throw failure(403,'forbidden','需要公告读取权限');
    const limit=Number(request.query.limit??50),archived=request.query.archived==='true';
    const scope=JSON.stringify(['admin-announcements',p.schoolId,p.id,archived]);
    const position=request.query.cursor?cursorPosition(request.query.cursor,scope,'invalid_cursor','公告分页游标无效'):null;
    const {rows}=await db().query(`SELECT ${announcementSelect},a.updated_at AS "updatedAt",to_char(a.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt" FROM announcements a WHERE a.school_id=$1 AND (a.archived_at IS NOT NULL)=$2 AND ${grantExists({user:'$3',school:'a.school_id',permission:'catalog.read',scope:{campus:'a.campus_id',canteen:'NULL::uuid',stall:'NULL::uuid'}})} AND ($4::timestamptz IS NULL OR (a.updated_at,a.id)<($4,$5::uuid)) ORDER BY a.updated_at DESC,a.id DESC LIMIT $6`,[p.schoolId,archived,p.id,position?.at??null,position?.id??null,limit+1]);
    const hasMore=rows.length>limit,page=rows.slice(0,limit),last=page.at(-1),items=page.map(({updatedAt,cursorAt,...row}:any)=>row);
    return {items,nextCursor:hasMore&&last?writeCursor(scope,{at:last.cursorAt,id:last.id}):null};
  });
  app.post('/api/v1/admin/announcements',{schema:{tags:['admin'],body:AdminAnnouncementInputSchema,response:{201:AdminAnnouncementSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const b=request.body as any;const ctaLabel=b.ctaLabel?.trim()||null;const ctaPath=b.ctaPath?.trim()||null;validateCta(ctaLabel,ctaPath);const {title,message}=announcementText(b);if(!await canManageAnnouncement(db(),p,b.campusId))throw failure(403,'forbidden','没有该目录范围的编辑权限');
    const row=await withTx(db(),async client=>{if(!await canManageAnnouncement(client,p,b.campusId))throw failure(403,'forbidden','没有该目录范围的编辑权限');const dismissible=b.dismissible??true;const {rows}=await client.query(`INSERT INTO announcements(school_id,campus_id,title,message,enabled,dismissible,starts_at,ends_at,cta_label,cta_path,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING id,campus_id AS "campusId",title,message,enabled,dismissible,starts_at AS "startsAt",ends_at AS "endsAt",cta_label AS "ctaLabel",cta_path AS "ctaPath",revision,archived_at AS "archivedAt"`,[p.schoolId,b.campusId,title,message,b.enabled,dismissible,b.startsAt,b.endsAt,ctaLabel,ctaPath,p.id]);await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:'announcement.create',resourceType:'announcement',resourceId:rows[0].id,requestId:request.id,metadata:{enabled:b.enabled,campusId:b.campusId,dismissible}});return rows[0];});
    reply.header('ETag',`"${row.revision}"`);return reply.code(201).send(row);
  });
  app.put('/api/v1/admin/announcements/:id',{schema:{tags:['admin'],params:AdminAnnouncementParamsSchema,headers:AdminAnnouncementHeadersSchema,body:AdminAnnouncementInputSchema,response:{200:AdminAnnouncementSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;const b=request.body as any;const ctaLabel=b.ctaLabel?.trim()||null;const ctaPath=b.ctaPath?.trim()||null;validateCta(ctaLabel,ctaPath);const {title,message}=announcementText(b);
    const row=await withTx(db(),async client=>{const current=await client.query('SELECT revision,campus_id FROM announcements WHERE id=$1 AND school_id=$2 FOR UPDATE',[request.params.id,p.schoolId]);if(!current.rowCount)throw failure(404,'announcement_not_found','公告不存在');checkIfMatch(request,Number(current.rows[0].revision));if(!await canManageAnnouncement(client,p,b.campusId)||!await canManageAnnouncement(client,p,current.rows[0].campus_id))throw failure(403,'forbidden','没有该目录范围的编辑权限');const dismissible=b.dismissible??true;const {rows}=await client.query(`UPDATE announcements SET campus_id=$1,title=$2,message=$3,enabled=$4,dismissible=$5,starts_at=$6,ends_at=$7,cta_label=$8,cta_path=$9,updated_by=$10,updated_at=now(),revision=revision+1 WHERE id=$11 AND school_id=$12 RETURNING id,campus_id AS "campusId",title,message,enabled,dismissible,starts_at AS "startsAt",ends_at AS "endsAt",cta_label AS "ctaLabel",cta_path AS "ctaPath",revision,archived_at AS "archivedAt"`,[b.campusId,title,message,b.enabled,dismissible,b.startsAt,b.endsAt,ctaLabel,ctaPath,p.id,request.params.id,p.schoolId]);await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:'announcement.update',resourceType:'announcement',resourceId:request.params.id,requestId:request.id,metadata:{enabled:b.enabled,campusId:b.campusId,dismissible}});return rows[0];});
    reply.header('ETag',`"${row.revision}"`);return row;
  });
  app.post('/api/v1/admin/announcements/:id/archive',{schema:{tags:['admin'],params:AdminAnnouncementParamsSchema,headers:AdminAnnouncementHeadersSchema,response:{200:AdminAnnouncementSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;
    const row=await withTx(db(),async client=>{const current=await client.query('SELECT revision,campus_id FROM announcements WHERE id=$1 AND school_id=$2 FOR UPDATE',[request.params.id,p.schoolId]);if(!current.rowCount)throw failure(404,'announcement_not_found','公告不存在');checkIfMatch(request,Number(current.rows[0].revision));if(!await canManageAnnouncement(client,p,current.rows[0].campus_id))throw failure(403,'forbidden','没有该目录范围的编辑权限');const {rows}=await client.query(`UPDATE announcements SET archived_at=now(),enabled=false,updated_by=$2,updated_at=now(),revision=revision+1 WHERE id=$1 AND school_id=$3 RETURNING id,campus_id AS "campusId",title,message,enabled,dismissible,starts_at AS "startsAt",ends_at AS "endsAt",cta_label AS "ctaLabel",cta_path AS "ctaPath",revision,archived_at AS "archivedAt"`,[request.params.id,p.id,p.schoolId]);await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:'archive',resourceType:'announcement',resourceId:request.params.id,requestId:request.id,metadata:{archived:true,enabled:false}});return rows[0];});
    reply.header('ETag',`"${row.revision}"`);return row;
  });
  app.post('/api/v1/admin/announcements/:id/restore',{schema:{tags:['admin'],params:AdminAnnouncementParamsSchema,headers:AdminAnnouncementHeadersSchema,response:{200:AdminAnnouncementSchema,...Errors}}},async(request:any,reply:any)=>{
    const p=await user(request,reply);if(!p)return;
    const row=await withTx(db(),async client=>{const current=await client.query('SELECT revision,campus_id FROM announcements WHERE id=$1 AND school_id=$2 FOR UPDATE',[request.params.id,p.schoolId]);if(!current.rowCount)throw failure(404,'announcement_not_found','公告不存在');checkIfMatch(request,Number(current.rows[0].revision));if(!await canManageAnnouncement(client,p,current.rows[0].campus_id))throw failure(403,'forbidden','没有该目录范围的编辑权限');const {rows}=await client.query(`UPDATE announcements SET archived_at=NULL,updated_by=$2,updated_at=now(),revision=revision+1 WHERE id=$1 AND school_id=$3 RETURNING id,campus_id AS "campusId",title,message,enabled,dismissible,starts_at AS "startsAt",ends_at AS "endsAt",cta_label AS "ctaLabel",cta_path AS "ctaPath",revision,archived_at AS "archivedAt"`,[request.params.id,p.id,p.schoolId]);await recordAdminAudit(client,{schoolId:p.schoolId,actorUserId:p.id,action:'restore',resourceType:'announcement',resourceId:request.params.id,requestId:request.id,metadata:{archived:false}});return rows[0];});
    reply.header('ETag',`"${row.revision}"`);return row;
  });
}
