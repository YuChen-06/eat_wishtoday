import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { availabilityAt } from '@eat/decision-engine';
import { BootstrapSchema, OfferingDetailSchema, OfferingParamsSchema, MyOfferingSummarySchema, OfferingsQuerySchema, OfferingsResponseSchema, ProblemResponses, type Offering } from '@eat/contracts';
import { readCursor, writeCursor } from './cursor.js';
import { failure, withTx } from './commands.js';
import { sendProblem } from './problems.js';

export function toOffering(row: any, timezone = 'Asia/Shanghai', at: Date | string = new Date()): Offering {
  const variable = row.pricing_mode === 'variable';
  const schedules = (row.schedules ?? []).map((x: any) => ({
    weekday: x.weekday, startMinute: x.startMinute, endMinute: x.endMinute, overnight: Boolean(x.overnight),
    ...(x.effectiveFrom ? { effectiveFrom: x.effectiveFrom } : {}),
    ...(x.effectiveUntil ? { effectiveUntil: x.effectiveUntil } : {}),
  }));
  const exceptions = (row.exceptions ?? []).map((x: any) => ({
    localDate: x.localDate, startMinute: x.startMinute, endMinute: x.endMinute, kind: x.kind,
  }));
  return {
    id: row.id, schoolId: row.school_id, dishId: row.dish_id, dishName: row.dish_name,
    stallId: row.stall_id, stallName: row.stall_name, campusId: row.campus_id, campusName: row.campus_name,
    canteenId: row.canteen_id, canteenName: row.canteen_name, floorId: row.floor_id, floorLabel: row.floor_label,
    pricingMode: row.pricing_mode ?? 'fixed',
    pricingNote: variable ? row.pricing_note ?? null : null,
    price: variable || row.price == null ? null : String(row.price), currency: row.currency ?? 'CNY',
    availability: availabilityAt(schedules, exceptions, timezone, at, true), enabled: true, schedules, exceptions,
    ...(row.image_url ? { imageUrl: row.image_url } : {}),
  };
}
export const catalogSql=`SELECT o.id,o.school_id,o.dish_id,d.name AS dish_name,o.stall_id,st.name AS stall_name,ca.id AS campus_id,ca.name AS campus_name,cn.id AS canteen_id,cn.name AS canteen_name,f.id AS floor_id,f.label AS floor_label,
 o.pricing_mode,o.pricing_note,price.amount AS price,price.currency,
 COALESCE((SELECT json_agg(json_build_object('weekday',os.weekday,'startMinute',os.start_minute,'endMinute',os.end_minute,'overnight',os.overnight,'effectiveFrom',os.effective_from,'effectiveUntil',os.effective_until)) FROM offering_schedules os WHERE os.offering_id=o.id),'[]'::json) AS schedules,
 COALESCE((SELECT json_agg(json_build_object('localDate',ae.local_date,'startMinute',ae.start_minute,'endMinute',ae.end_minute,'kind',ae.kind)) FROM availability_exceptions ae WHERE ae.offering_id=o.id),'[]'::json) AS exceptions
 FROM offerings o JOIN dishes d ON d.id=o.dish_id JOIN stalls st ON st.id=o.stall_id JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id
 LEFT JOIN LATERAL (SELECT amount,currency FROM price_history WHERE offering_id=o.id AND valid_from<=$2::timestamptz AND (valid_until IS NULL OR valid_until>$2::timestamptz) ORDER BY valid_from DESC LIMIT 1) price ON true
 WHERE o.school_id=$1 AND o.enabled=true AND o.archived_at IS NULL AND d.enabled=true AND d.archived_at IS NULL AND st.enabled=true AND st.archived_at IS NULL AND f.enabled=true AND f.archived_at IS NULL AND cn.enabled=true AND cn.archived_at IS NULL AND ca.enabled=true AND ca.archived_at IS NULL`;

export function registerCatalogRoutes(
  app: FastifyInstance,
  db: () => pg.Pool,
  school: (connection?: pg.PoolClient) => Promise<any>,
  user: (request: any, reply: any) => Promise<{ id: string; schoolId: string } | null>,
) {
  app.get('/api/v1/bootstrap', { schema: { response: { 200: BootstrapSchema, ...ProblemResponses } } }, async (request, reply) => {
    try {
      const result = await withTx(db(), async client => {
        const s = await school(client);
        const campuses = await client.query('SELECT id,name,address,overview,colleges,majors,guidance FROM campuses WHERE school_id=$1 AND enabled=true AND archived_at IS NULL ORDER BY sort_order,name', [s.id]);
        return { school: { id: s.id, name: s.name, timezone: s.timezone }, campuses: campuses.rows, catalogRevision: String(s.catalog_revision) };
      }, { isolation: 'REPEATABLE READ', readOnly: true });
      reply.header('Cache-Control', 'public,max-age=0,must-revalidate');
      return result;
    } catch {
      return sendProblem(request, reply, 500, 'catalog_unavailable', '目录初始化加载失败');
    }
  });
  app.get('/api/v1/offerings', { schema: { querystring: OfferingsQuerySchema, response: { 200: OfferingsResponseSchema, ...ProblemResponses } } }, async (request, reply) => {
    try {
      const result = await withTx(db(), async client => {
        const s = await school(client);
        const q = request.query as any;
        const fields = [['campusId', 'ca.id'], ['canteenId', 'cn.id'], ['floorId', 'f.id'], ['stallId', 'st.id'], ['dishId', 'd.id']] as const;
        const scope = JSON.stringify(['offerings', s.id, String(s.catalog_revision), 'id:asc', ...fields.map(([key]) => q[key] ?? null), q.available ?? null]);
        const cursor = q.cursor ? readCursor(q.cursor, scope) : null;
        const at = q.at ? new Date(q.at).toISOString() : cursor?.at ?? new Date().toISOString();
        let after = cursor?.id ?? null;
        if (cursor && (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.id ?? '') ||
            !cursor.at || !Number.isFinite(Date.parse(cursor.at)) || cursor.at !== at)) {
          throw failure(400, 'invalid_cursor', '分页游标无效');
        }
        const params: any[] = [s.id, at];
        let where = '';
        for (const [key, column] of fields) {
          if (q[key]) { params.push(q[key]); where += ` AND ${column}=$${params.length}`; }
        }
        const limit = q.limit ?? 100;
        const items: Offering[] = [];
        // Scan bounded batches so unavailable rows never consume a result page.
        while (items.length <= limit) {
          const batchParams = [...params, after, 200];
          const result = await client.query(catalogSql + where + ` AND ($${params.length + 1}::uuid IS NULL OR o.id>$${params.length + 1}) ORDER BY o.id LIMIT $${params.length + 2}`, batchParams);
          for (const row of result.rows) {
            const offering = toOffering(row, s.timezone, at);
            if (q.available === 'true' && offering.availability !== 'available') continue;
            if (q.available === 'false' && offering.availability === 'available') continue;
            items.push(offering);
            if (items.length > limit) break;
          }
          if (result.rows.length < 200 || items.length > limit) break;
          after = result.rows[result.rows.length - 1].id;
        }
        const nextCursor = items.length > limit ? writeCursor(scope, { id: items[limit - 1]!.id, at }) : null;
        return { items: items.slice(0, limit), nextCursor, catalogRevision: String(s.catalog_revision), generatedAt: new Date().toISOString(), timezone: s.timezone };
      }, { isolation: 'REPEATABLE READ', readOnly: true });
      reply.header('Cache-Control', 'public,max-age=0,must-revalidate');
      return result;
    } catch (error: any) {
      if (typeof error.statusCode === 'number' && error.statusCode < 500) throw error;
      return sendProblem(request, reply, 500, 'catalog_unavailable', '目录查询失败');
    }
  });
  app.get('/api/v1/offerings/:offeringId', { schema: { params: OfferingParamsSchema, response: { 200: OfferingDetailSchema, ...ProblemResponses } } }, async (request: any, reply: any) => {
    try {
      const s = await school();
      const at = new Date().toISOString();
      const offeringResult = await db().query(catalogSql + ' AND o.id=$3', [s.id, at, request.params.offeringId]);
      if (!offeringResult.rowCount) throw failure(404, 'offering_not_found', '餐品不存在');
      const [ratings, meals] = await Promise.all([
        db().query(`SELECT count(*)::int AS count, round(avg(score)::numeric,1)::float AS average,
          count(*) FILTER (WHERE score=1)::int AS "1", count(*) FILTER (WHERE score=2)::int AS "2",
          count(*) FILTER (WHERE score=3)::int AS "3", count(*) FILTER (WHERE score=4)::int AS "4",
          count(*) FILTER (WHERE score=5)::int AS "5" FROM ratings WHERE school_id=$1 AND offering_id=$2 AND status='active'`, [s.id, request.params.offeringId]),
        db().query(`SELECT count(*)::int AS count FROM meal_logs WHERE school_id=$1 AND offering_id=$2 AND occurred_at >= now()-interval '30 days'`, [s.id, request.params.offeringId]),
      ]);
      const [offeringMedia, dishMedia, stallMedia] = await Promise.all([
        db().query(`SELECT m.id,m.width,m.height,a.alt_text AS "altText",a.sort_order AS "sortOrder",a.cover FROM offering_media a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.offering_id=$2 AND m.status='ready' AND m.archived_at IS NULL ORDER BY a.sort_order,m.id`, [s.id, request.params.offeringId]),
        db().query(`SELECT m.id,m.width,m.height,a.alt_text AS "altText",a.sort_order AS "sortOrder",a.cover FROM dish_media a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.dish_id=$2 AND m.status='ready' AND m.archived_at IS NULL ORDER BY a.sort_order,m.id`, [s.id, offeringResult.rows[0].dish_id]),
        db().query(`SELECT m.id,m.width,m.height,a.alt_text AS "altText",a.sort_order AS "sortOrder",a.cover FROM stall_media a JOIN media m ON m.id=a.media_id AND m.school_id=a.school_id WHERE a.school_id=$1 AND a.stall_id=$2 AND m.status='ready' AND m.archived_at IS NULL ORDER BY a.sort_order,m.id`, [s.id, offeringResult.rows[0].stall_id]),
      ]);
      const mediaList = (rows: any[]) => rows.map(row => ({ ...row, url: `/api/v1/media/${row.id}`, thumbnailUrl: `/api/v1/media/${row.id}?variant=thumb` }));
      const rating = ratings.rows[0];
      reply.header('Cache-Control', 'public,max-age=60,stale-while-revalidate=300');
      return { offering: toOffering(offeringResult.rows[0], s.timezone, at), ratingSummary: { average: rating.average, count: rating.count, distribution: { 1: rating['1'], 2: rating['2'], 3: rating['3'], 4: rating['4'], 5: rating['5'] } }, mealsLast30Days: meals.rows[0].count, media: { offering: mediaList(offeringMedia.rows), dish: mediaList(dishMedia.rows), stall: mediaList(stallMedia.rows) } };
    } catch (error: any) {
      if (typeof error.statusCode === 'number' && error.statusCode < 500) throw error;
      return sendProblem(request, reply, 500, 'catalog_unavailable', '餐品详情加载失败');
    }
  });
  app.get('/api/v1/offerings/:offeringId/me', { schema: { params: OfferingParamsSchema, response: { 200: MyOfferingSummarySchema, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply);
    if (!principal) return;
    const known = await db().query('SELECT 1 FROM offerings WHERE id=$1 AND school_id=$2', [request.params.offeringId, principal.schoolId]);
    if (!known.rowCount) throw failure(404, 'offering_not_found', '餐品不存在');
    const result = await db().query(`SELECT (SELECT count(*)::int FROM meal_logs WHERE school_id=$1 AND user_id=$2 AND offering_id=$3) AS "mealCount",
      (SELECT occurred_at FROM meal_logs WHERE school_id=$1 AND user_id=$2 AND offering_id=$3 ORDER BY occurred_at DESC,id DESC LIMIT 1) AS "lastMealAt",
      (SELECT json_build_object('score',score,'status',status) FROM ratings WHERE school_id=$1 AND user_id=$2 AND offering_id=$3) AS rating`, [principal.schoolId, principal.id, request.params.offeringId]);
    const row = result.rows[0];
    return { mealCount: row.mealCount, lastMealAt: row.lastMealAt?.toISOString() ?? null, rating: row.rating };
  });
}
