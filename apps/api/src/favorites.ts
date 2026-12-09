import type { FastifyInstance } from "fastify";
import { FavoriteParamsSchema, FavoriteSchema, FavoriteListSchema, FavoriteQuerySchema, FavoriteImportSchema, FavoriteImportResultSchema, ProblemResponses } from "@eat/contracts";
import { failure, saveEvent, withTx, type RouteContext } from "./commands.js";
import { readCursor, writeCursor } from "./cursor.js";
import { toOffering } from "./catalog.js";

const selection = `SELECT fav.id,fav.school_id,fav.offering_id,fav.created_at,
 o.dish_id,d.name dish_name,o.stall_id,s.name stall_name,f.id floor_id,f.label floor_label,c.id canteen_id,c.name canteen_name,ca.id campus_id,ca.name campus_name,sch.timezone,
 o.pricing_mode,o.pricing_note,price.amount price,price.currency,
 COALESCE((SELECT json_agg(json_build_object('weekday',os.weekday,'startMinute',os.start_minute,'endMinute',os.end_minute,'overnight',os.overnight,'effectiveFrom',os.effective_from,'effectiveUntil',os.effective_until)) FROM offering_schedules os WHERE os.offering_id=o.id),'[]'::json) schedules,
 COALESCE((SELECT json_agg(json_build_object('localDate',ae.local_date,'startMinute',ae.start_minute,'endMinute',ae.end_minute,'kind',ae.kind)) FROM availability_exceptions ae WHERE ae.offering_id=o.id),'[]'::json) exceptions,
 (o.enabled AND o.archived_at IS NULL AND d.enabled AND d.archived_at IS NULL AND s.enabled AND s.archived_at IS NULL AND f.enabled AND f.archived_at IS NULL AND c.enabled AND c.archived_at IS NULL AND ca.enabled AND ca.archived_at IS NULL) AS active
 FROM favorites fav JOIN offerings o ON o.id=fav.offering_id JOIN dishes d ON d.id=o.dish_id JOIN stalls s ON s.id=o.stall_id JOIN floors f ON f.id=s.floor_id JOIN canteens c ON c.id=f.canteen_id JOIN campuses ca ON ca.id=c.campus_id JOIN schools sch ON sch.id=fav.school_id
 LEFT JOIN LATERAL(SELECT amount,currency FROM price_history WHERE offering_id=o.id AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1) price ON true
 WHERE fav.school_id=$1 AND fav.user_id=$2`;
function dto(row: any) {
  const offering = { ...toOffering({ ...row, id: row.offering_id }, row.timezone), enabled: row.active };
  if (!row.active) offering.availability = "unavailable";
  return { id: row.id, schoolId: row.school_id, offeringId: row.offering_id, createdAt: row.created_at.toISOString(), active: row.active, offering };
}

export function registerFavoriteRoutes(app: FastifyInstance, { db, user }: RouteContext) {
  app.get("/api/v1/me/favorites", { schema: { querystring: FavoriteQuerySchema, response: { 200: FavoriteListSchema, ...ProblemResponses } } }, async (request: any, reply) => {
    const p = await user(request, reply);
    if (!p) return;
    const scope = JSON.stringify(["favorites", p.schoolId, p.id]);
    const cursor = request.query.cursor ? readCursor(request.query.cursor, scope) : null;
    if (cursor && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.id ?? "")) throw failure(400, "invalid_cursor", "收藏分页游标无效");
    const limit = request.query.limit ?? 50;
    const result = await db().query(selection + " AND ($3::uuid IS NULL OR fav.id>$3) ORDER BY fav.id LIMIT $4", [p.schoolId, p.id, cursor?.id ?? null, limit + 1]);
    reply.header("Cache-Control", "private,no-store");
    return { items: result.rows.slice(0, limit).map(dto), nextCursor: result.rows.length > limit ? writeCursor(scope, { id: result.rows[limit - 1].id }) : null };
  });

  app.put("/api/v1/me/favorites/:offeringId", { schema: { params: FavoriteParamsSchema, response: { 200: FavoriteSchema, ...ProblemResponses } } }, async (request: any, reply) => {
    const p = await user(request, reply);
    if (!p) return;
    const offeringId = request.params.offeringId;
    const known = await db().query("SELECT id FROM offerings WHERE id=$1 AND school_id=$2", [offeringId, p.schoolId]);
    if (!known.rowCount) throw failure(404, "offering_not_found", "餐品不存在");
    // Updating the same relation preserves its identity and makes concurrent retries safe.
    return withTx(db(), async (client) => {
      await client.query("INSERT INTO favorites(school_id,user_id,offering_id) VALUES($1,$2,$3) ON CONFLICT(user_id,offering_id) DO UPDATE SET offering_id=EXCLUDED.offering_id", [p.schoolId, p.id, offeringId]);
      const result = await client.query(selection + " AND fav.offering_id=$3", [p.schoolId, p.id, offeringId]);
      await saveEvent(client, p, undefined, result.rows[0].id, "favorited", { offeringId });
      return dto(result.rows[0]);
    });
  });

  app.delete("/api/v1/me/favorites/:offeringId", { schema: { params: FavoriteParamsSchema, response: { 204: { type: "null" }, ...ProblemResponses } } }, async (request: any, reply) => {
    const p = await user(request, reply);
    if (!p) return;
    await db().query("DELETE FROM favorites WHERE school_id=$1 AND user_id=$2 AND offering_id=$3", [p.schoolId, p.id, request.params.offeringId]);
    return reply.status(204).send();
  });

  app.post("/api/v1/me/favorites/import", { schema: { body: FavoriteImportSchema, response: { 200: FavoriteImportResultSchema, ...ProblemResponses } } }, async (request: any, reply) => {
    const p = await user(request, reply);
    if (!p) return;
    const items = request.body.items as Array<{ id: string; offeringId: string }>;
    const ids = [...new Set(items.map(item => item.offeringId))];
    return withTx(db(), async (client) => {
      const known = await client.query("SELECT id FROM offerings WHERE school_id=$1 AND id=ANY($2::uuid[])", [p.schoolId, ids]);
      if (known.rowCount !== ids.length) throw failure(422, "invalid_import_offering", "每个收藏都必须属于本校");
      const result = await client.query("INSERT INTO favorites(school_id,user_id,offering_id) SELECT $1,$2,unnest($3::uuid[]) ON CONFLICT(user_id,offering_id) DO NOTHING RETURNING id,offering_id", [p.schoolId, p.id, ids]);
      for (const row of result.rows) await saveEvent(client, p, undefined, row.id, "favorited", { offeringId: row.offering_id });
      return { imported: result.rowCount ?? 0, duplicates: items.length - (result.rowCount ?? 0) };
    });
  });
}
