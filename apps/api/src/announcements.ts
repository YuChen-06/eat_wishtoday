import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import {
 ProblemResponses, AdminAnnouncementInputSchema, AdminAnnouncementSchema, AdminAnnouncementsQuerySchema, AdminAnnouncementsPageSchema,
 AdminAnnouncementParamsSchema, AdminAnnouncementHeadersSchema, announcementCtaPath,
} from '@eat/contracts';
import type { Principal } from './commands.js';
import { checkIfMatch, failure, withTx } from './commands.js';
import { allowed, grantExists, hasPermission, hasSchoolPermission } from './auth/permissions.js';
import { isUuid, readCursor, writeCursor } from './cursor.js';
import { recordAdminAudit } from './admin-audit.js';

type User = (request:any,reply:any)=>Promise<Principal|null>;
const Id=Type.String({format:'uuid'});
const Errors={...ProblemResponses};
function validateCta(label:string|null|undefined,path:string|null|undefined){const hasLabel=typeof label==='string'&&label.length>0;const hasPath=typeof path==='string'&&path.length>0;if(hasLabel!==hasPath||hasPath&&!announcementCtaPath.test(path!))throw failure(422,'invalid_announcement_cta','公告按钮必须使用允许的内部路径');}
function announcementText(b:any){const title=b.title.trim();const message=b.message.trim();if(!title||!message)throw failure(422,'invalid_announcement','公告标题和内容不能为空');if(b.startsAt&&b.endsAt&&Date.parse(b.startsAt)>=Date.parse(b.endsAt))throw failure(422,'invalid_announcement_window','公告开始时间必须早于结束时间');return {title,message};}
async function canManageAnnouncement(db:pg.Pool|pg.PoolClient,principal:Principal,campusId:string|null){return campusId===null?hasSchoolPermission(db,principal,'catalog.edit'):allowed(db,principal,'catalog.edit',{campusId,canteenId:null,stallId:null});}
const announcementSelect='a.id,a.campus_id AS "campusId",a.title,a.message,a.enabled,a.dismissible,a.starts_at AS "startsAt",a.ends_at AS "endsAt",a.cta_label AS "ctaLabel",a.cta_path AS "ctaPath",a.revision,a.archived_at AS "archivedAt"';
const CURSOR_INSTANT=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function isCursorInstant(value:unknown){return typeof value==='string'&&CURSOR_INSTANT.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value.slice(0,23)+'Z';}
function cursorPosition(cursor:string,scope:string,code:string,detail:string){const position=readCursor(cursor,scope);if(!isCursorInstant(position.at)||!isUuid(position.id))throw failure(400,code,detail);return position;}

export function registerAnnouncementRoutes(app:FastifyInstance,db:()=>pg.Pool,user:User,school:()=>Promise<{id:string}>){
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
