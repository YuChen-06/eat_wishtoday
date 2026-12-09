import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { ProblemResponses, AdminPageQuerySchema, AdminDataQualityPageSchema, AdminAuditQuerySchema, AdminAuditPageSchema } from '@eat/contracts';
import { failure, withTx, type Principal } from './commands.js';
import { isUuid, readCursor, writeCursor } from './cursor.js';
import { scopedQualityIssues } from './admin-audit.js';
import { grantExists, hasPermission } from './auth/permissions.js';

const Errors={...ProblemResponses};

export function registerAdminOperationsRoutes(app:FastifyInstance,db:()=>pg.Pool,user:(request:any,reply:any)=>Promise<Principal|null>){
  app.get('/api/v1/admin/data-quality',{schema:{tags:['admin'],querystring:AdminPageQuerySchema,response:{200:AdminDataQualityPageSchema,...Errors}}},async(request:any,reply:any)=>{
    const principal=await user(request,reply);if(!principal)return;
    if(!await hasPermission(db(),principal,'catalog.read'))throw failure(403,'forbidden','需要目录查看权限');
    const limit=Number(request.query.limit??50),scope=JSON.stringify(['data-quality',principal.schoolId,principal.id]);
    const position=request.query.cursor?readCursor(request.query.cursor,scope):null;
    if(position&&(!position.rule||!isUuid(position.id)))throw failure(400,'invalid_cursor','数据质量分页游标无效');
    const page=await withTx(db(),async(client)=>{
      const result=await scopedQualityIssues(client,principal,limit+1,position);
      const hasMore=result.rows.length>limit,rows=result.rows.slice(0,limit);
      return {items:rows.map(row=>({rule:row.rule,resourceType:row.resource_type,resourceId:row.resource_id,label:row.label,reason:row.reason,severity:row.severity})),counts:result.counts,nextCursor:hasMore?writeCursor(scope,{rule:rows.at(-1)!.rule,id:rows.at(-1)!.resource_id}):null};
    },{isolation:'REPEATABLE READ',readOnly:true});
    return reply.send(page);
  });

  app.get('/api/v1/admin/audit',{schema:{tags:['admin'],querystring:AdminAuditQuerySchema,response:{200:AdminAuditPageSchema,...Errors}}},async(request:any,reply:any)=>{
    const principal=await user(request,reply);if(!principal)return;
    if(!await hasPermission(db(),principal,'catalog.audit.read'))throw failure(403,'forbidden','需要操作日志查看权限');
    const school=await db().query('SELECT timezone FROM schools WHERE id=$1',[principal.schoolId]);
    const limit=Number(request.query.limit??50),filters={fromDate:request.query.fromDate??null,toDate:request.query.toDate??null,actorId:request.query.actorId??null,resourceType:request.query.resourceType??null,action:request.query.action??null};
    if(filters.fromDate&&filters.toDate&&filters.fromDate>filters.toDate)throw failure(422,'invalid_filter','fromDate 不能晚于 toDate');
    const scope=JSON.stringify(['admin-audit',principal.schoolId,principal.id,filters]);
    const position=request.query.cursor?readCursor(request.query.cursor,scope):null;
    if(position&&(!Number.isFinite(Date.parse(position.at??''))||!isUuid(position.id)))throw failure(400,'invalid_cursor','审计分页游标无效');
    const access=grantExists({user:'$1',school:'e.school_id',permission:'catalog.audit.read',scope:{campus:'e.campus_id',canteen:'e.canteen_id',stall:'e.stall_id'}});
    const result=await db().query(`SELECT e.id,e.occurred_at AS "occurredAt",to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt",
      e.actor_user_id AS "actorId",u.nickname AS "actorLabel",e.action,e.resource_type AS "resourceType",e.resource_id AS "resourceId",e.request_id AS "requestId",e.metadata
      FROM admin_audit_events e JOIN users u ON u.id=e.actor_user_id AND u.school_id=e.school_id
      WHERE e.school_id=$2 AND ${access} AND ($3::date IS NULL OR (e.occurred_at AT TIME ZONE (SELECT s.timezone FROM schools s WHERE s.id=e.school_id))::date >= $3)
        AND ($4::date IS NULL OR (e.occurred_at AT TIME ZONE (SELECT s.timezone FROM schools s WHERE s.id=e.school_id))::date <= $4)
        AND ($5::uuid IS NULL OR e.actor_user_id=$5) AND ($6::text IS NULL OR e.resource_type=$6) AND ($7::text IS NULL OR e.action=$7)
        AND ($8::timestamptz IS NULL OR (e.occurred_at,e.id)<($8,$9::uuid))
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT $10`,[principal.id,principal.schoolId,filters.fromDate,filters.toDate,filters.actorId,filters.resourceType,filters.action,position?.at??null,position?.id??null,limit+1]);
    const hasMore=result.rows.length>limit,page=result.rows.slice(0,limit),last=page.at(-1);
    return reply.send({timezone:school.rows[0].timezone,items:page.map(({cursorAt,...row})=>row),nextCursor:hasMore&&last?writeCursor(scope,{at:last.cursorAt,id:last.id}):null});
  });
}
