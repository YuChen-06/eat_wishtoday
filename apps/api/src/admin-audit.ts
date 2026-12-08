import type pg from 'pg';
import type { Principal } from './commands.js';
import { grantExists } from './auth/permissions.js';

type AdminAuditInput = {
  schoolId: string;
  actorUserId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  campusId?: string | null;
  canteenId?: string | null;
  stallId?: string | null;
  requestId: string;
  metadata?: Record<string, unknown>;
};

export async function recordAdminAudit(client: pg.PoolClient, event: AdminAuditInput) {
  await client.query(
    `INSERT INTO admin_audit_events(school_id,actor_user_id,action,resource_type,resource_id,campus_id,canteen_id,stall_id,request_id,metadata)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [event.schoolId,event.actorUserId,event.action,event.resourceType,event.resourceId,event.campusId??null,event.canteenId??null,event.stallId??null,event.requestId,JSON.stringify(event.metadata??{})],
  );
}

export function auditAction(body: Record<string, unknown>) {
  if (body.archived === true) return 'archive';
  if (body.archived === false) return 'restore';
  if (body.enabled === true) return 'enable';
  if (body.enabled === false) return 'disable';
  return 'update';
}

export function auditResource(resource: string) {
  return ({ campuses:'campus', canteens:'canteen', floors:'floor', stalls:'stall', dishes:'dish', offerings:'offering' } as Record<string,string>)[resource];
}

export function auditLabel(resource: string, body: Record<string, unknown>) {
  const key = resource === 'floors' ? 'label' : resource === 'offerings' ? null : 'name';
  const label = (key && body[key]) || body.slug;
  return typeof label === 'string' ? label.slice(0, 200) : undefined;
}

export async function scopedQualityIssues(db: pg.Pool | pg.PoolClient, principal: Principal, limit: number, position: {rule?:string;id?:string}|null) {
  const visible = `
    active_stalls AS (
      SELECT st.id,st.school_id,st.name,ca.id AS campus_id,cn.id AS canteen_id,st.id AS stall_id
      FROM stalls st JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id
      WHERE st.school_id=$1 AND st.enabled AND st.archived_at IS NULL AND f.enabled AND f.archived_at IS NULL
        AND cn.enabled AND cn.archived_at IS NULL AND ca.enabled AND ca.archived_at IS NULL
    ), issues AS (
      SELECT 'offering_no_current_price'::text AS rule,'offering'::text AS resource_type,o.id AS resource_id,
        d.name || ' · ' || st.name AS label,'固定价格供应项未设置当前有效价格'::text AS reason,'error'::text AS severity,
        st.campus_id,st.canteen_id,st.stall_id
      FROM offerings o JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id JOIN active_stalls st ON st.id=o.stall_id
      WHERE o.school_id=$1 AND o.enabled AND o.archived_at IS NULL AND o.pricing_mode='fixed' AND d.enabled AND d.archived_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM price_history p WHERE p.offering_id=o.id AND p.valid_from<=now() AND (p.valid_until IS NULL OR p.valid_until>now()))
      UNION ALL
      SELECT 'offering_inactive_parent','offering',o.id,d.name || ' · ' || st.name,'供应项启用，但所属目录已停用或归档','error',ca.id,cn.id,st.id
      FROM offerings o JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id JOIN stalls st ON st.id=o.stall_id AND st.school_id=o.school_id
        JOIN floors f ON f.id=st.floor_id AND f.school_id=st.school_id JOIN canteens cn ON cn.id=f.canteen_id AND cn.school_id=f.school_id
        JOIN campuses ca ON ca.id=cn.campus_id AND ca.school_id=cn.school_id
      WHERE o.school_id=$1 AND o.enabled AND o.archived_at IS NULL AND (NOT d.enabled OR d.archived_at IS NOT NULL OR NOT st.enabled OR st.archived_at IS NOT NULL OR NOT f.enabled OR f.archived_at IS NOT NULL OR NOT cn.enabled OR cn.archived_at IS NOT NULL OR NOT ca.enabled OR ca.archived_at IS NOT NULL)
      UNION ALL
      SELECT 'offering_no_image','offering',o.id,d.name || ' · ' || st.name,'未关联菜品图片','warning',st.campus_id,st.canteen_id,st.stall_id
      FROM offerings o JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id JOIN active_stalls st ON st.id=o.stall_id
      WHERE o.school_id=$1 AND o.enabled AND o.archived_at IS NULL AND d.enabled AND d.archived_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM offering_media om JOIN media m ON m.id=om.media_id AND m.school_id=om.school_id WHERE om.school_id=$1 AND om.offering_id=o.id AND m.status='ready' AND m.archived_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM dish_media dm JOIN media m ON m.id=dm.media_id AND m.school_id=dm.school_id WHERE dm.school_id=$1 AND dm.dish_id=d.id AND m.status='ready' AND m.archived_at IS NULL)
      UNION ALL
      SELECT 'stall_no_wayfinding','stall',st.id,st.name,'未关联窗口导视照片','warning',st.campus_id,st.canteen_id,st.stall_id
      FROM active_stalls st
      WHERE NOT EXISTS(SELECT 1 FROM stall_media sm JOIN media m ON m.id=sm.media_id AND m.school_id=sm.school_id WHERE sm.school_id=$1 AND sm.stall_id=st.id AND m.status='ready' AND m.archived_at IS NULL)
      UNION ALL
      SELECT 'dish_without_active_offering','dish',d.id,d.name,'没有启用中的供应项','info',NULL::uuid,NULL::uuid,NULL::uuid
      FROM dishes d WHERE d.school_id=$1 AND d.enabled AND d.archived_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM offerings o JOIN stalls st ON st.id=o.stall_id AND st.school_id=o.school_id
          JOIN floors f ON f.id=st.floor_id AND f.school_id=st.school_id JOIN canteens cn ON cn.id=f.canteen_id AND cn.school_id=f.school_id
          JOIN campuses ca ON ca.id=cn.campus_id AND ca.school_id=cn.school_id
          WHERE o.school_id=d.school_id AND o.dish_id=d.id AND o.enabled AND o.archived_at IS NULL AND st.enabled AND st.archived_at IS NULL
            AND f.enabled AND f.archived_at IS NULL AND cn.enabled AND cn.archived_at IS NULL AND ca.enabled AND ca.archived_at IS NULL)
    )
    , visible AS (SELECT i.* FROM issues i WHERE ${grantExists({user:'$2',school:'$1',permission:'catalog.read',scope:{campus:'i.campus_id',canteen:'i.canteen_id',stall:'i.stall_id'}})}
    )`;
  const [counts, result] = await Promise.all([
    db.query(`WITH ${visible} SELECT rule,count(*)::int AS count FROM visible GROUP BY rule`, [principal.schoolId,principal.id]),
    db.query(`WITH ${visible}, page AS (SELECT v.* FROM visible v WHERE ($3::text IS NULL OR (v.rule,v.resource_id)>($3,$4::uuid)) ORDER BY v.rule,v.resource_id LIMIT $5) SELECT * FROM page`, [principal.schoolId,principal.id,position?.rule??null,position?.id??null,limit]),
  ]);
  return { rows:result.rows as {rule:string;resource_type:string;resource_id:string;label:string;reason:string;severity:string;campus_id:string|null;canteen_id:string|null;stall_id:string|null}[], counts:Object.fromEntries(counts.rows.map(row=>[row.rule,Number(row.count)])) as Record<string,number> };
}
