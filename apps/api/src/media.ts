import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Type } from 'typebox';
import { ProblemResponses, ProblemSchema } from '@eat/contracts';
import { failure, withTx, type Principal } from './commands.js';
import { allowed } from './auth/permissions.js';
import { pathFor, type Database, type Resource } from './admin.js';
import type { MediaStorage } from './infrastructure/media-storage.js';
import { recordAdminAudit } from './admin-audit.js';
import { normalizeImage } from './image-processing.js';

const params = Type.Object({ resource: Type.String(), id: Type.String({ format: 'uuid' }) }, { additionalProperties: false });
const associationParams = Type.Object({ resource: Type.String(), id: Type.String({ format: 'uuid' }), mediaId: Type.String({ format: 'uuid' }) }, { additionalProperties: false });
const update = Type.Object({ sortOrder: Type.Optional(Type.Integer({ minimum: 0, maximum: 10000 })), cover: Type.Optional(Type.Boolean()), altText: Type.Optional(Type.String({ maxLength: 300 })) }, { additionalProperties: false, minProperties: 1 });
const image = Type.Object({ id: Type.String({ format: 'uuid' }), url: Type.String(), thumbnailUrl: Type.String(), altText: Type.String(), width: Type.Integer(), height: Type.Integer(), sortOrder: Type.Integer(), cover: Type.Boolean() });
const page = Type.Object({ items: Type.Array(image) });
const created = Type.Object({ id: Type.String({ format: 'uuid' }), url: Type.String(), thumbnailUrl: Type.String(), altText: Type.String(), width: Type.Integer(), height: Type.Integer(), sortOrder: Type.Integer(), cover: Type.Boolean() });
const mediaErrors = { ...ProblemResponses, 413: ProblemSchema, 415: ProblemSchema, 503: ProblemSchema };
const targets = {
  dishes: { table: 'dish_media', owner: 'dish_id', resource: 'dishes' as Resource, title: 'name' },
  stalls: { table: 'stall_media', owner: 'stall_id', resource: 'stalls' as Resource, title: 'name' },
  offerings: { table: 'offering_media', owner: 'offering_id', resource: 'offerings' as Resource, title: 'dish_id' },
} as const;
type Target = keyof typeof targets;
function targetOf(value: unknown): Target | null { return typeof value === 'string' && Object.hasOwn(targets, value) ? value as Target : null; }
function imageUrl(id: string) { return `/api/v1/media/${id}`; }
function thumbnailUrl(id: string) { return `${imageUrl(id)}?variant=thumb`; }
async function scopedTarget(db: Database, principal: Principal, target: Target, id: string, permission: string) {
  const descriptor = targets[target];
  const path = await pathFor(db, descriptor.resource, id, principal.schoolId);
  if (!path) return { error: 'missing' as const };
  if (!await allowed(db, principal, permission, path)) return { error: 'forbidden' as const };
  return { path };
}
const imageDetail = (code: string | undefined) => code === 'image_required' ? '请选择一张图片' : code === 'image_too_large' ? '图片超过大小限制' : code === 'unsupported_image' ? '不支持的图片格式' : '图片无法处理';

export function registerMediaRoutes(app: FastifyInstance, db: () => pg.Pool, user: (request: any, reply: any) => Promise<Principal | null>, storage: MediaStorage, school: () => Promise<{ id: string }>) {
  app.get('/api/v1/admin/catalog/:resource/:id/media', { schema: { params, response: { 200: page, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    try {
    const target = targetOf(request.params.resource); if (!target) throw failure(404, 'media_target_not_found', '媒体目标不存在');
    const access = await scopedTarget(db(), principal, target, request.params.id, 'catalog.read');
    if (access.error === 'missing') throw failure(404, 'catalog_item_not_found', '目录项不存在');
    if (access.error === 'forbidden') throw failure(403, 'forbidden', '没有该目录范围的权限');
    const descriptor = targets[target];
    const result = await db().query(`SELECT m.id, m.width, m.height, a.alt_text AS "altText", a.sort_order AS "sortOrder", a.cover FROM ${descriptor.table} a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.${descriptor.owner}=$2 ORDER BY a.sort_order,m.id`, [principal.schoolId, request.params.id]);
    return { items: result.rows.map(row => ({ ...row, url: imageUrl(row.id), thumbnailUrl: thumbnailUrl(row.id) })) };
    } catch (error: any) { if (error.statusCode) throw error; throw failure(500, 'media_unavailable', '图片列表加载失败'); }
  });

  app.post('/api/v1/admin/catalog/:resource/:id/media', { schema: { params, consumes: ['multipart/form-data'], body: Type.Any(), response: { 201: created, ...mediaErrors } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    const target = targetOf(request.params.resource); if (!target) throw failure(404, 'media_target_not_found', '媒体目标不存在');
    const preflight = await scopedTarget(db(), principal, target, request.params.id, 'catalog.edit');
    if (preflight.error === 'missing') throw failure(404, 'catalog_item_not_found', '目录项不存在');
    if (preflight.error === 'forbidden') throw failure(403, 'forbidden', '没有该目录范围的权限');
    let normalized: Awaited<ReturnType<typeof normalizeImage>>;
    try {
      const part = await request.file();
      if (!part) throw failure(422, 'image_required', '请选择一张图片');
      const input = await part.toBuffer();
      if (part.file.truncated) throw failure(413, 'image_too_large', '图片超过 8 MiB 限制');
      normalized = await normalizeImage(input, part.mimetype);
    } catch (error: any) {
      const status = error.statusCode ?? (error.code === 'FST_REQ_FILE_TOO_LARGE' ? 413 : 500);
      throw failure(status, status === 500 ? 'invalid_image' : error.code ?? 'media_invalid', status >= 500 ? '图片处理失败' : imageDetail(error.code));
    }

    const stored: { key: string | null } = { key: null };
    try {
      const body = await withTx(db(), async (client) => {
        const access = await scopedTarget(client, principal, target, request.params.id, 'catalog.edit');
        if (access.error === 'missing') throw failure(404, 'catalog_item_not_found', '目录项不存在');
        if (access.error === 'forbidden') throw failure(403, 'forbidden', '没有该目录范围的权限');
        const descriptor = targets[target];
        await client.query(`SELECT id FROM ${descriptor.resource} WHERE id=$1 AND school_id=$2 FOR UPDATE`, [request.params.id, principal.schoolId]);
        const labelResult = await client.query(`SELECT ${descriptor.title === 'dish_id' ? 'd.name' : 't.name'} AS label FROM ${descriptor.resource === 'offerings' ? 'offerings t JOIN dishes d ON d.id=t.dish_id AND d.school_id=t.school_id' : `${descriptor.resource} t`} WHERE t.id=$1 AND t.school_id=$2 FOR SHARE OF t`, [request.params.id, principal.schoolId]);
        const label = String(labelResult.rows[0]?.label ?? '菜品');
        const existing = await client.query(`SELECT count(*)::int AS count, COALESCE(max(sort_order),-1)+1 AS next_order FROM ${descriptor.table} WHERE school_id=$1 AND ${descriptor.owner}=$2`, [principal.schoolId, request.params.id]);
        if (Number(existing.rows[0].count) >= 12) throw failure(422, 'media_limit', '每个目录项最多 12 张图片');
        const id = randomUUID(); stored.key = `${id}.webp`;
        await storage.put(stored.key, normalized.data);
        await storage.put(`${id}-thumb.webp`, normalized.thumbnail);
        await client.query('INSERT INTO media(id,school_id,storage_key,content_type,byte_size,width,height,checksum,status,created_by) VALUES($1,$2,$3,\'image/webp\',$4,$5,$6,$7,\'ready\',$8)', [id, principal.schoolId, stored.key, normalized.data.byteLength, normalized.info.width, normalized.info.height, createHash('sha256').update(normalized.data).digest('hex'), principal.id]);
        const cover = existing.rows[0].count === 0;
        await client.query(`INSERT INTO ${descriptor.table}(school_id,${descriptor.owner},media_id,sort_order,cover,alt_text) VALUES($1,$2,$3,$4,$5,$6)`, [principal.schoolId, request.params.id, id, Number(existing.rows[0].next_order), cover, `${label}照片`]);
        await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1', [principal.schoolId]);
        await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'media.attach',resourceType:'media',resourceId:id,campusId:access.path.campusId,canteenId:access.path.canteenId,stallId:access.path.stallId,requestId:request.id,metadata:{ownerType:target,ownerId:request.params.id,label:`${label}照片`,sortOrder:Number(existing.rows[0].next_order),cover}});
        return { id, url: imageUrl(id), thumbnailUrl: thumbnailUrl(id), altText: `${label}照片`, width: normalized.info.width, height: normalized.info.height, sortOrder: Number(existing.rows[0].next_order), cover };
      });
      return reply.code(201).send(body);
    } catch (error) {
      if (stored.key) { await storage.remove(stored.key).catch(() => {}); await storage.remove(stored.key.replace(/\.webp$/, '-thumb.webp')).catch(() => {}); }
      throw error;
    }
  });

  app.patch('/api/v1/admin/catalog/:resource/:id/media/:mediaId', { schema: { params: associationParams, body: update, response: { 200: created, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    const target = targetOf(request.params.resource); if (!target) throw failure(404, 'media_target_not_found', '媒体目标不存在');
    const descriptor = targets[target];
    return withTx(db(), async (client) => {
      const access = await scopedTarget(client, principal, target, request.params.id, 'catalog.edit');
      if (access.error === 'missing') throw failure(404, 'catalog_item_not_found', '目录项不存在');
      if (access.error === 'forbidden') throw failure(403, 'forbidden', '没有该目录范围的权限');
      await client.query(`SELECT id FROM ${descriptor.resource} WHERE id=$1 AND school_id=$2 FOR UPDATE`, [request.params.id, principal.schoolId]);
      const body = request.body as { sortOrder?: number; cover?: boolean; altText?: string };
      const owned = await client.query(`SELECT media_id,sort_order,cover,alt_text AS "altText" FROM ${descriptor.table} WHERE school_id=$1 AND ${descriptor.owner}=$2 AND media_id=$3 FOR UPDATE`, [principal.schoolId, request.params.id, request.params.mediaId]);
      if (!owned.rowCount) throw failure(404, 'media_not_found', '图片关联不存在');
      const changedFields=['sortOrder','cover','altText'].filter(field=>body[field as keyof typeof body]!==undefined&&String(body[field as keyof typeof body])!==String(field==='sortOrder'?owned.rows[0].sort_order:owned.rows[0][field==='altText'?'altText':field]));
      if(!changedFields.length){
        const unchanged=await client.query(`SELECT m.id,m.width,m.height,a.alt_text AS "altText",a.sort_order AS "sortOrder",a.cover FROM ${descriptor.table} a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.${descriptor.owner}=$2 AND a.media_id=$3`,[principal.schoolId,request.params.id,request.params.mediaId]);
        return {...unchanged.rows[0],url:imageUrl(unchanged.rows[0].id),thumbnailUrl:thumbnailUrl(unchanged.rows[0].id)};
      }
      if (body.sortOrder !== undefined) {
        const ordered = await client.query(`SELECT media_id FROM ${descriptor.table} WHERE school_id=$1 AND ${descriptor.owner}=$2 ORDER BY sort_order,media_id FOR UPDATE`, [principal.schoolId, request.params.id]);
        const ids = ordered.rows.map(row => row.media_id as string).filter(id => id !== request.params.mediaId);
        ids.splice(Math.min(body.sortOrder, ids.length), 0, request.params.mediaId);
        for (const [index, id] of ids.entries()) await client.query(`UPDATE ${descriptor.table} SET sort_order=$1 WHERE school_id=$2 AND ${descriptor.owner}=$3 AND media_id=$4`, [index, principal.schoolId, request.params.id, id]);
      }
      if (body.cover) await client.query(`UPDATE ${descriptor.table} SET cover=false WHERE school_id=$1 AND ${descriptor.owner}=$2`, [principal.schoolId, request.params.id]);
      const fields: string[] = []; const values: unknown[] = [];
      for (const [key, column] of [['cover','cover'],['altText','alt_text']] as const) if (body[key] !== undefined) { values.push(body[key]); fields.push(`${column}=$${values.length}`); }
      if (fields.length) await client.query(`UPDATE ${descriptor.table} SET ${fields.join(',')} WHERE school_id=$${values.length+1} AND ${descriptor.owner}=$${values.length+2} AND media_id=$${values.length+3}`, [...values, principal.schoolId, request.params.id, request.params.mediaId]);
      const result = await client.query(`SELECT m.id,m.width,m.height,a.alt_text AS "altText",a.sort_order AS "sortOrder",a.cover FROM ${descriptor.table} a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.${descriptor.owner}=$2 AND a.media_id=$3`, [principal.schoolId, request.params.id, request.params.mediaId]);
      await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1', [principal.schoolId]);
      await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'media.update',resourceType:'media',resourceId:request.params.mediaId,campusId:access.path.campusId,canteenId:access.path.canteenId,stallId:access.path.stallId,requestId:request.id,metadata:{ownerType:target,ownerId:request.params.id,changedFields}});
      return { ...result.rows[0], url: imageUrl(result.rows[0].id), thumbnailUrl: thumbnailUrl(result.rows[0].id) };
    });
  });

  app.delete('/api/v1/admin/catalog/:resource/:id/media/:mediaId', { schema: { params: associationParams, response: { 204: Type.Null(), ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply); if (!principal) return;
    const target = targetOf(request.params.resource); if (!target) throw failure(404, 'media_target_not_found', '媒体目标不存在');
    const descriptor = targets[target];
    await withTx(db(), async (client) => {
      const access = await scopedTarget(client, principal, target, request.params.id, 'catalog.edit');
      if (access.error === 'missing') throw failure(404, 'catalog_item_not_found', '目录项不存在');
      if (access.error === 'forbidden') throw failure(403, 'forbidden', '没有该目录范围的权限');
      const removed = await client.query(`DELETE FROM ${descriptor.table} WHERE school_id=$1 AND ${descriptor.owner}=$2 AND media_id=$3`, [principal.schoolId, request.params.id, request.params.mediaId]);
      if (removed.rowCount) await client.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1', [principal.schoolId]);
      if(removed.rowCount)await recordAdminAudit(client,{schoolId:principal.schoolId,actorUserId:principal.id,action:'media.detach',resourceType:'media',resourceId:request.params.mediaId,campusId:access.path.campusId,canteenId:access.path.canteenId,stallId:access.path.stallId,requestId:request.id,metadata:{ownerType:target,ownerId:request.params.id}});
    });
    return reply.code(204).send();
  });

  app.get('/api/v1/media/:mediaId', { schema: { params: Type.Object({ mediaId: Type.String({ format: 'uuid' }) }), querystring: Type.Object({ variant: Type.Optional(Type.Union([Type.Literal('full'),Type.Literal('thumb')])) },{additionalProperties:false}), response: { 200: Type.String({ format: 'binary' }), ...mediaErrors } } }, async (request: any, reply: any) => {
    const currentSchool = await school();
    const { rows } = await db().query(`SELECT m.storage_key,m.checksum FROM media m WHERE m.id=$1 AND m.school_id=$2 AND m.status='ready' AND m.archived_at IS NULL AND (
      EXISTS (SELECT 1 FROM dish_media a JOIN dishes d ON d.id=a.dish_id AND d.school_id=a.school_id WHERE a.media_id=m.id AND d.enabled AND d.archived_at IS NULL) OR
      EXISTS (SELECT 1 FROM stall_media a JOIN stalls st ON st.id=a.stall_id AND st.school_id=a.school_id JOIN floors f ON f.id=st.floor_id JOIN canteens c ON c.id=f.canteen_id JOIN campuses ca ON ca.id=c.campus_id WHERE a.media_id=m.id AND st.enabled AND st.archived_at IS NULL AND f.enabled AND f.archived_at IS NULL AND c.enabled AND c.archived_at IS NULL AND ca.enabled AND ca.archived_at IS NULL) OR
      EXISTS (SELECT 1 FROM offering_media a JOIN offerings o ON o.id=a.offering_id AND o.school_id=a.school_id WHERE a.media_id=m.id AND o.enabled AND o.archived_at IS NULL)) LIMIT 1`, [request.params.mediaId, currentSchool.id]);
    if (!rows.length) throw failure(404, 'media_not_found', '图片不存在');
    const key = request.query.variant === 'thumb' ? rows[0].storage_key.replace(/\.webp$/, '-thumb.webp') : rows[0].storage_key;
    let bytes;
    try { bytes = await storage.get(key); } catch { throw failure(503, 'media_storage_unavailable', '图片存储暂不可用'); }
    if (!bytes) throw failure(404, 'media_not_found', '图片不存在');
    const checksum = request.query.variant === 'thumb' ? createHash('sha256').update(bytes).digest('hex') : rows[0].checksum;
    reply.header('Content-Type', 'image/webp').header('Cache-Control', 'public, max-age=60').header('ETag', `"${checksum}"`);
    return reply.send(bytes);
  });
}
