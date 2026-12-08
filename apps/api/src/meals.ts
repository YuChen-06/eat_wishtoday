import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import {
  commandKey,
  commandPayload,
  replayCommand,
  replayReply,
  saveCommand,
  saveEvent,
  failure,
  checkIfMatch,
  etag,
  withTx,
  type RouteContext,
} from "./commands.js";
import { localDateAt } from "@eat/decision-engine";
import {
  CommandHeadersSchema,
  IdParamsSchema,
  MealInputSchema,
  MealSchema,
  MealQuerySchema,
  MealListSchema,
  MealCorrectionSchema,
  ImportedOfferingSnapshotSchema,
  ProblemResponses,
} from "@eat/contracts";
import { catalogSql, toOffering } from "./catalog.js";
import { readCursor, writeCursor } from "./cursor.js";
import { Type } from "typebox";
const AnonymousImport = Type.Object({
  items: Type.Array(Type.Object({
    id: Type.String({ format: "uuid" }), occurredAt: Type.String({ format: "date-time" }),
    snapshot: ImportedOfferingSnapshotSchema,
  }, { additionalProperties: false }), { maxItems: 500 }),
}, { additionalProperties: false });
function mealSnapshot(offering: any, timezone: string, occurredAt: string) {
  return {
    schemaVersion: 1,
    schoolId: offering.schoolId,
    offering,
    label: offering.dishName,
    price: offering.price,
    currency: offering.currency,
    priceSource: "accepted-estimate",
    timezone,
    localDate: localDateAt(timezone, occurredAt),
  };
}
function mealResponse(row: any) {
  return {
    id: row.id,
    source: row.source,
    acceptanceId: row.acceptance_id,
    occurredAt: row.occurred_at.toISOString(),
    recordedAt: row.recorded_at.toISOString(),
    revision: row.revision,
    snapshot: row.snapshot,
  };
}
export function registerMealRoutes(
  app: FastifyInstance,
  { db, user }: RouteContext,
) {
  const ImportResult = Type.Object({ imported: Type.Integer({ minimum: 0 }), duplicates: Type.Integer({ minimum: 0 }) }, { additionalProperties: false });
  app.post("/api/v1/meal-logs/import", { schema: { body: AnonymousImport, response: { 200: ImportResult, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const p = await user(request, reply);
    if (!p) return;
    const { items } = request.body as { items: Array<{ id: string; occurredAt: string; snapshot: any }> };
    const unique = new Set<string>();
    for (const item of items) {
      if (item.snapshot.schoolId !== p.schoolId || unique.has(item.id)) throw failure(422, "invalid_import", "导入项重复或不属于本校");
      unique.add(item.id);
      if (!Number.isFinite(Date.parse(item.occurredAt)) || Date.parse(item.occurredAt) > Date.now()) throw failure(422, "invalid_import", "导入项的用餐时间无效或晚于现在");
      const names = [item.snapshot.dishName, item.snapshot.stallName, item.snapshot.campusName, item.snapshot.canteenName, item.snapshot.floorLabel];
      const imageUrl: string | undefined = item.snapshot.imageUrl;
      if (names.some((name) => !name.trim() || name.length > 200) || (imageUrl && (imageUrl.length > 2048 || imageUrl.includes("\\") || !/^(?:https:\/\/[^\s\\]+|\/(?!\/)[^\s\\]*)$/.test(imageUrl)))) throw failure(422, "invalid_import", "导入快照包含为空、过长或不安全的字段");
    }
    return withTx(db(), async (client) => {
      const ids = [...new Set(items.map((item) => item.snapshot.id))];
      const known = ids.length ? await client.query(
        "SELECT o.id,o.dish_id,s.id stall_id,f.id floor_id,c.id canteen_id,ca.id campus_id FROM offerings o JOIN stalls s ON s.id=o.stall_id AND s.school_id=o.school_id JOIN floors f ON f.id=s.floor_id AND f.school_id=o.school_id JOIN canteens c ON c.id=f.canteen_id AND c.school_id=o.school_id JOIN campuses ca ON ca.id=c.campus_id AND ca.school_id=o.school_id WHERE o.school_id=$1 AND o.id=ANY($2::uuid[])",
        [p.schoolId, ids],
      ) : { rows: [] };
      const catalog = new Map(known.rows.map((row: any) => [row.id, row]));
      if (catalog.size !== ids.length || items.some(({ snapshot }) => {
        const row = catalog.get(snapshot.id) as any;
        return !row || row.dish_id !== snapshot.dishId || row.stall_id !== snapshot.stallId || row.floor_id !== snapshot.floorId || row.canteen_id !== snapshot.canteenId || row.campus_id !== snapshot.campusId;
      })) throw failure(422, "invalid_import_offering", "餐品快照与本校目录不匹配");
      const timezone = (await client.query("SELECT timezone FROM schools WHERE id=$1", [p.schoolId])).rows[0].timezone;
      let imported = 0;
      for (const item of items) {
        const { snapshot } = item;
        const value = {
          schemaVersion: 1, schoolId: p.schoolId, offering: snapshot, label: snapshot.dishName,
          price: snapshot.price, currency: snapshot.currency, priceSource: "anonymous-import",
          timezone, localDate: localDateAt(timezone, item.occurredAt),
        };
        const result = await client.query(
          "INSERT INTO meal_logs(school_id,user_id,offering_id,source_local_id,source,snapshot,occurred_at) VALUES($1,$2,$3,$4,'anonymous-import',$5,$6) ON CONFLICT(user_id,source_local_id) WHERE source_local_id IS NOT NULL DO NOTHING",
          [p.schoolId, p.id, snapshot.id, item.id, JSON.stringify(value), item.occurredAt],
        );
        imported += result.rowCount ?? 0;
      }
      return { imported, duplicates: items.length - imported };
    });
  });
  app.post(
    "/api/v1/meal-logs",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        body: MealInputSchema,
        response: { 201: MealSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const body = request.body;
      const key = commandKey(request),
        digest = commandPayload(request);
      const result = await withTx(db(), async (client) => {
        const replay = await replayCommand(
          client,
          p,
          "meal.create",
          key,
          digest,
        );
        if (replay) return { replay };
        if (!Number.isFinite(Date.parse(body.occurredAt)) || Date.parse(body.occurredAt) > Date.now())
          throw failure(422, "invalid_occurred_at", "用餐时间不能晚于现在");
        const timezone = (
          await client.query("SELECT timezone FROM schools WHERE id=$1", [
            p.schoolId,
          ])
        ).rows[0].timezone;
        let acceptance: any = null;
        let snapshot: any;
        let offeringId: string | null = null;
        if (body.source === "acceptance") {
          const owned = await client.query(
            "SELECT session_id FROM decision_acceptances WHERE id=$1 AND user_id=$2 AND school_id=$3",
            [body.acceptanceId, p.id, p.schoolId],
          );
          if (!owned.rowCount)
            throw failure(404, "acceptance_not_found", "采纳记录不存在");
          await client.query(
            "SELECT id FROM decision_sessions WHERE id=$1 FOR UPDATE",
            [owned.rows[0].session_id],
          );
          const result = await client.query(
            "SELECT * FROM decision_acceptances WHERE id=$1 FOR UPDATE",
            [body.acceptanceId],
          );
          acceptance = result.rows[0];
          if (acceptance.status !== "active")
            throw failure(409, "acceptance_terminal", "需要有效的采纳记录");
          offeringId = acceptance.offering_id;
          snapshot = mealSnapshot(
            acceptance.snapshot,
            timezone,
            body.occurredAt,
          );
        } else if (body.offeringId) {
          const result = await client.query(catalogSql + " AND o.id=$3", [
            p.schoolId,
            body.occurredAt,
            body.offeringId,
          ]);
          if (!result.rowCount)
            throw failure(404, "offering_not_found", "餐品不存在");
          offeringId = body.offeringId;
          snapshot = mealSnapshot(
            toOffering(result.rows[0], timezone, body.occurredAt),
            timezone,
            body.occurredAt,
          );
        } else
          snapshot = {
            schemaVersion: 1,
            schoolId: p.schoolId,
            offering: null,
            label: body.label,
            price: body.price ?? null,
            currency: body.currency ?? "CNY",
            priceSource: "user-entered",
            timezone,
            localDate: localDateAt(timezone, body.occurredAt),
          };
        if (offeringId) {
          const price = await client.query(
            "SELECT amount,currency FROM price_history WHERE offering_id=$1 AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) ORDER BY valid_from DESC LIMIT 1",
            [offeringId, body.occurredAt],
          );
          if (price.rowCount) {
            snapshot.price = String(price.rows[0].amount);
            snapshot.currency = price.rows[0].currency;
            snapshot.priceSource = "historical";
          } else if (!acceptance) {
            snapshot.price = null;
            snapshot.priceSource = "historical";
          }
        }
        const inserted = await client.query(
          "INSERT INTO meal_logs(id,school_id,user_id,offering_id,acceptance_id,source,snapshot,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
          [
            randomUUID(),
            p.schoolId,
            p.id,
            offeringId,
            acceptance?.id ?? null,
            body.source,
            JSON.stringify(snapshot),
            body.occurredAt,
          ],
        );
        if (acceptance) {
          await client.query(
            "UPDATE decision_acceptances SET status='fulfilled',revision=revision+1 WHERE id=$1",
            [acceptance.id],
          );
          await client.query(
            "UPDATE decision_sessions SET status='closed',revision=revision+1 WHERE id=$1",
            [acceptance.session_id],
          );
        }
        const response = mealResponse(inserted.rows[0]);
        const headers = { Location: `/api/v1/meal-logs/${response.id}` };
        await saveEvent(
          client,
          p,
          acceptance?.session_id,
          response.id,
          "meal_logged",
          response,
        );
        await saveCommand(
          client,
          p,
          "meal.create",
          key,
          digest,
          201,
          response,
          headers,
        );
        return {
          status: 201,
          body: response,
          headers: { ...headers, ETag: etag(response.revision) },
        };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply
        .headers(result.headers)
        .status(result.status)
        .send(result.body);
    },
  );
  app.get(
    "/api/v1/meal-logs/:id",
    {
      schema: {
        params: IdParamsSchema,
        response: { 200: MealSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const result = await db().query(
        "SELECT * FROM meal_logs WHERE id=$1 AND school_id=$2 AND user_id=$3",
        [request.params.id, p.schoolId, p.id],
      );
      if (!result.rowCount)
        throw failure(404, "meal_not_found", "用餐记录不存在");
      reply.header("Cache-Control", "private,no-store").header("ETag", etag(result.rows[0].revision));
      return mealResponse(result.rows[0]);
    },
  );
  app.patch("/api/v1/meal-logs/:id", { schema: {
    params: IdParamsSchema, headers: Type.Object({ "if-match": Type.String({ maxLength: 64 }) }, { additionalProperties: true }),
    body: MealCorrectionSchema, response: { 200: MealSchema, ...ProblemResponses },
  } }, async (request: any, reply: any) => {
    const p = await user(request, reply); if (!p) return;
    const body = request.body as { occurredAt?: string; offeringId?: string };
    const result = await withTx(db(), async (client) => {
      const selected = await client.query("SELECT * FROM meal_logs WHERE id=$1 AND school_id=$2 AND user_id=$3 FOR UPDATE", [request.params.id,p.schoolId,p.id]);
      if (!selected.rowCount) throw failure(404,"meal_not_found","用餐记录不存在");
      const row = selected.rows[0]; checkIfMatch(request,row.revision);
      const occurredAt = body.occurredAt ?? row.occurred_at.toISOString();
      if (!Number.isFinite(Date.parse(occurredAt)) || Date.parse(occurredAt)>Date.now()) throw failure(422,"invalid_occurred_at","用餐时间不能晚于现在");
      if (body.offeringId && row.source !== "manual") throw failure(422,"meal_offering_immutable","只有手动记录的用餐才能更正为其他餐品");
      const timezone = (await client.query("SELECT timezone FROM schools WHERE id=$1",[p.schoolId])).rows[0].timezone as string;
      let offeringId = row.offering_id as string|null;
      let snapshot = { ...row.snapshot, timezone, localDate: localDateAt(timezone,occurredAt) };
      if (body.offeringId) {
        const found = await client.query(catalogSql+" AND o.id=$3",[p.schoolId,occurredAt,body.offeringId]);
        if (!found.rowCount) throw failure(404,"offering_not_found","餐品不存在");
        const offering = toOffering(found.rows[0],timezone,occurredAt);
        offeringId = body.offeringId; snapshot = { ...snapshot, offering, label: offering.dishName };
      }
      if (offeringId) {
        const price = await client.query("SELECT amount,currency FROM price_history WHERE offering_id=$1 AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) ORDER BY valid_from DESC LIMIT 1",[offeringId,occurredAt]);
        snapshot = price.rowCount
          ? { ...snapshot, price:String(price.rows[0].amount),currency:price.rows[0].currency,priceSource:"historical" }
          : { ...snapshot, price:null,priceSource:"historical" };
      }
      await client.query("SELECT set_config('app.meal_log_correction','on',true)");
      const updated = await client.query("UPDATE meal_logs SET offering_id=$2,occurred_at=$3,snapshot=$4,revision=revision+1 WHERE id=$1 RETURNING *",[row.id,offeringId,occurredAt,JSON.stringify(snapshot)]);
      const response = mealResponse(updated.rows[0]);
      return { body: response, headers: { "Cache-Control": "private,no-store", ETag: etag(response.revision) } };
    });
    return reply.headers(result.headers).send(result.body);
  });
  app.delete("/api/v1/meal-logs/:id", { schema: {
    params: IdParamsSchema, headers: Type.Object({ "if-match": Type.String({ maxLength: 64 }) }, { additionalProperties: true }),
    response: { 204: Type.Null(), ...ProblemResponses },
  } }, async (request: any, reply: any) => {
    const p = await user(request,reply); if (!p) return;
    await withTx(db(), async (client) => {
      const selected = await client.query("SELECT id,revision FROM meal_logs WHERE id=$1 AND school_id=$2 AND user_id=$3 FOR UPDATE",[request.params.id,p.schoolId,p.id]);
      if (!selected.rowCount) return;
      checkIfMatch(request,selected.rows[0].revision);
      await client.query("SELECT set_config('app.meal_log_delete_id',$1,true)",[request.params.id]);
      await client.query("DELETE FROM decision_events WHERE type='meal_logged' AND operation_id=$1",[request.params.id]);
      await client.query("DELETE FROM command_receipts WHERE school_id=$1 AND user_id=$2 AND operation='meal.create' AND response->>'id'=$3",[p.schoolId,p.id,request.params.id]);
      await client.query("SELECT set_config('app.meal_log_delete','on',true)");
      await client.query("DELETE FROM meal_logs WHERE id=$1 AND school_id=$2 AND user_id=$3",[request.params.id,p.schoolId,p.id]);
    });
    return reply.code(204).send();
  });
  app.get(
    "/api/v1/meal-logs",
    {
      schema: {
        querystring: MealQuerySchema,
        response: { 200: MealListSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const q = request.query;
      const limit = q.limit ?? 50;
      const scope = JSON.stringify(["meals", p.schoolId, p.id]);
      const params: any[] = [p.schoolId, p.id];
      let where = "";
      if (q.cursor) {
        const position = readCursor(q.cursor, scope);
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            position.id ?? "",
          ) ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(
            position.occurredAt ?? "",
          ) ||
          !Number.isFinite(Date.parse(position.occurredAt)) ||
          new Date(position.occurredAt).toISOString() !==
            position.occurredAt.slice(0, 23) + "Z"
        )
          throw failure(400, "invalid_cursor", "用餐记录分页游标无效");
        params.push(position.occurredAt, position.id);
        where = " AND (occurred_at,id)<($3::timestamptz,$4::uuid)";
      }
      params.push(limit + 1);
      const result = await db().query(
        `SELECT *,to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_occurred_at FROM meal_logs WHERE school_id=$1 AND user_id=$2` +
          where +
          " ORDER BY occurred_at DESC,id DESC LIMIT $" +
          params.length,
        params,
      );
      const items = result.rows.slice(0, limit).map(mealResponse);
      const last = result.rows[Math.min(result.rows.length, limit) - 1];
      return {
        items,
        nextCursor:
          result.rows.length > limit
            ? writeCursor(scope, {
                occurredAt: last.cursor_occurred_at,
                id: last.id,
              })
            : null,
      };
    },
  );
}
