import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import {
  commandKey,
  commandPayload,
  replayCommand,
  replayReply,
  saveCommand,
  saveEvent,
  checkIfMatch,
  etag,
  failure,
  withTx,
  type RouteContext,
} from "./commands.js";
import { filterCandidates, drawCandidate } from "@eat/decision-engine";
import {
  CommandHeadersSchema,
  IdParamsSchema,
  EmptySchema,
  SessionInputSchema,
  SessionSchema,
  DrawSchema,
  AcceptInputSchema,
  AcceptanceSchema,
  ProblemResponses,
} from "@eat/contracts";
import { catalogSql, toOffering } from "./catalog.js";
function acceptanceResponse(row: any) {
  return {
    acceptanceId: row.id,
    sessionId: row.session_id,
    status: row.status,
    snapshot: row.snapshot,
    revision: row.revision,
    sessionRevision: row.session_revision,
  };
}
export function registerDecisionRoutes(
  app: FastifyInstance,
  { db, user }: RouteContext,
) {
  app.post(
    "/api/v1/decision-sessions",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        body: SessionInputSchema,
        response: { 201: SessionSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const body = request.body as any;
      const id = randomUUID();
      const key = commandKey(request),
        digest = commandPayload(request);
      const result = await withTx(db(), async (client) => {
        const replay = await replayCommand(
          client,
          p,
          "session.create",
          key,
          digest,
        );
        if (replay) return { replay };
        const s = await client.query(
          "SELECT id FROM schools WHERE id=$1 AND enabled=true AND archived_at IS NULL",
          [p.schoolId],
        );
        if (!s.rowCount) throw failure(403, "state_conflict", "学校当前不可用");
        for (const [table, ids] of [
          ["campuses", body.campusId ? [body.campusId] : []],
          ["canteens", body.filters?.canteenId ? [body.filters.canteenId] : []],
          [
            "stalls",
            [
              ...(body.excludedStallIds ?? []),
              ...(body.filters?.stallId ? [body.filters.stallId] : []),
            ],
          ],
          ["dishes", body.excludedDishIds ?? []],
        ] as const) {
          if (ids.length) {
            const found = await client.query(
              `SELECT id FROM ${table} WHERE school_id=$1 AND id=ANY($2::uuid[]) AND enabled=true AND archived_at IS NULL`,
              [p.schoolId, ids],
            );
            if (found.rowCount !== new Set(ids).size)
              throw failure(404, "target_not_found", "目录资源不存在");
          }
        }
        const r = await client.query(
          "INSERT INTO decision_sessions(id,school_id,user_id,campus_id,filters,excluded_dish_ids,excluded_stall_ids,catalog_revision) SELECT $1,$2,$3,$4,$5,$6,$7,catalog_revision::text FROM schools WHERE id=$2 RETURNING id,school_id,status,revision,created_at,latest_draw_id",
          [
            id,
            p.schoolId,
            p.id,
            body.campusId ?? null,
            JSON.stringify(body.filters ?? {}),
            JSON.stringify(body.excludedDishIds ?? []),
            JSON.stringify(body.excludedStallIds ?? []),
          ],
        );
        const row = r.rows[0];
        const response = {
          id: row.id,
          schoolId: row.school_id,
          status: row.status,
          revision: row.revision,
          createdAt: row.created_at.toISOString(),
          latestDrawId: row.latest_draw_id,
        };
        await saveCommand(
          client,
          p,
          "session.create",
          key,
          digest,
          201,
          response,
          { ETag: etag(row.revision) },
        );
        await saveEvent(client, p, row.id, id, "session_started", response);
        return { status: 201, body: response, headers: { ETag: etag(row.revision) } };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply
        .headers(result.headers)
        .status(result.status)
        .send(result.body);
    },
  );
  app.post(
    "/api/v1/decision-sessions/:id/draws",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        params: {
          type: "object",
          properties: { id: { type: "string", format: "uuid" } },
          required: ["id"],
        },
        response: { 201: DrawSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const schoolInfo = (
        await db().query(
          "SELECT timezone FROM schools WHERE id=$1 AND enabled=true AND archived_at IS NULL",
          [p.schoolId],
        )
      ).rows[0];
      const key = commandKey(request),
        digest = commandPayload(request);
      const result = await withTx(db(), async (client) => {
        const replay = await replayCommand(
          client,
          p,
          "session.draw",
          key,
          digest,
        );
        if (replay) return { replay };
        const sr = await client.query(
          "SELECT * FROM decision_sessions WHERE id=$1 AND user_id=$2 AND school_id=$3 FOR UPDATE",
          [request.params.id, p.id, p.schoolId],
        );
        if (!sr.rowCount) throw failure(404, "state_conflict", "会话不存在");
        const session = sr.rows[0];
        if (session.status !== "open")
          throw failure(409, "session_closed", "决策会话已关闭");
        checkIfMatch(request, Number(session.revision));
        const at = new Date().toISOString();
        const filters = session.filters ?? {};
        const catalogParams: any[] = [p.schoolId, at];
        let catalogScope = "";
        if (filters.scope === "favorites") {
          catalogParams.push(p.id);
          catalogScope += ` AND EXISTS(SELECT 1 FROM favorites fav WHERE fav.school_id=o.school_id AND fav.offering_id=o.id AND fav.user_id=$${catalogParams.length})`;
        }
        for (const [value, column] of [
          [session.campus_id, "ca.id"],
          [filters.canteenId, "cn.id"],
          [filters.stallId, "st.id"],
        ] as const) {
          if (value) {
            catalogParams.push(value);
            catalogScope += ` AND ${column}=$${catalogParams.length}`;
          }
        }
        for (const [values, column] of [
          [session.excluded_dish_ids ?? [], "d.id"],
          [session.excluded_stall_ids ?? [], "st.id"],
        ] as const) {
          if (values.length) {
            catalogParams.push(values);
            catalogScope += ` AND ${column} <> ALL($${catalogParams.length}::uuid[])`;
          }
        }
        const cr = await client.query(
          catalogSql + catalogScope + " ORDER BY o.id",
          catalogParams,
        );
        const offerings = cr.rows.map((row: any) => {
          return toOffering(row, schoolInfo.timezone, at);
        });
        const filtered = filterCandidates(offerings as any, {
          ...session.filters,
          campusId: session.campus_id ?? undefined,
          excludedDishIds: session.excluded_dish_ids ?? [],
          excludedStallIds: session.excluded_stall_ids ?? [],
        }) as any[];
        const recent = await client.query(
          "SELECT snapshot->'offering'->>'dishId' AS dish_id FROM meal_logs WHERE school_id=$1 AND user_id=$2 AND occurred_at<=$3 ORDER BY occurred_at DESC,id DESC LIMIT 5",
          [p.schoolId, p.id, at],
        );
        const picked = drawCandidate(filtered as any, {
          recentDishIds: recent.rows.map((row) => row.dish_id).filter(Boolean),
        });
        if (!picked)
          throw failure(409, "state_conflict", "没有可抽取的候选餐品");
        const drawId = randomUUID();
        const nextRevision = Number(session.revision) + 1;
        await client.query(
          "UPDATE decision_sessions SET latest_draw_id=$1,latest_offering_id=$2,latest_draw_snapshot=$3,revision=$4 WHERE id=$5",
          [drawId, picked.id, JSON.stringify(picked), nextRevision, session.id],
        );
        const response = {
          drawId,
          candidateSnapshot: picked,
          sessionRevision: nextRevision,
          freshness: "server-verified",
        };
        await saveCommand(
          client,
          p,
          "session.draw",
          key,
          digest,
          201,
          response,
          { ETag: etag(nextRevision) },
        );
        await saveEvent(
          client,
          p,
          session.id,
          drawId,
          "candidate_drawn",
          response,
        );
        if (session.latest_draw_id)
          await saveEvent(client, p, session.id, drawId, "rerolled", {
            previousDrawId: session.latest_draw_id,
            ...response,
          });
        return {
          status: 201,
          body: response,
          headers: { ETag: etag(nextRevision) },
        };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply
        .headers(result.headers)
        .status(result.status)
        .send(result.body);
    },
  );
  app.post(
    "/api/v1/decision-sessions/:id/acceptance",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        description: 'Record the latest draw from an open session. The catalog entry must still be active. Its supply window may have ended, and acceptance does not reserve a meal.',
        headers: CommandHeadersSchema,
        params: {
          type: "object",
          properties: { id: { type: "string", format: "uuid" } },
          required: ["id"],
        },
        body: AcceptInputSchema,
        response: { 201: AcceptanceSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const key = commandKey(request),
        digest = commandPayload(request);
      const result = await withTx(db(), async (client) => {
        const replay = await replayCommand(
          client,
          p,
          "session.accept",
          key,
          digest,
        );
        if (replay) return { replay };
        const s = await client.query(
          "SELECT * FROM decision_sessions WHERE id=$1 AND user_id=$2 AND school_id=$3 FOR UPDATE",
          [request.params.id, p.id, p.schoolId],
        );
        if (!s.rowCount) throw failure(404, "state_conflict", "会话不存在");
        const session = s.rows[0],
          body = request.body as any;
        checkIfMatch(request, Number(session.revision));
        if (session.latest_draw_id !== body.drawId)
          throw failure(409, "state_conflict", "抽取结果已过期");
        if (session.status !== "open")
          throw failure(409, "session_closed", "决策会话已关闭");
        const at = new Date().toISOString();
        const current = await client.query(catalogSql + " AND o.id=$3", [
          p.schoolId,
          at,
          session.latest_offering_id,
        ]);
        const zone = (
          await client.query("SELECT timezone FROM schools WHERE id=$1", [
            p.schoolId,
          ])
        ).rows[0].timezone;
        if (!current.rowCount)
          throw failure(409, "offering_unavailable", "餐品当前不可用");
        const accepted = toOffering(current.rows[0], zone, at);
        const nextRevision = Number(session.revision) + 1;
        await client.query(
          "UPDATE decision_sessions SET revision=$1 WHERE id=$2",
          [nextRevision, session.id],
        );
        await client.query(
          "UPDATE decision_acceptances SET status='superseded',revision=revision+1 WHERE session_id=$1 AND status='active' RETURNING id",
          [session.id],
        );
        const id = randomUUID();
        const a = await client.query(
          "INSERT INTO decision_acceptances(id,school_id,user_id,session_id,offering_id,draw_id,snapshot,status,revision,session_revision) VALUES($1,$2,$3,$4,$5,$6,$7,'active',1,$8) RETURNING id,session_id,status,revision,session_revision,snapshot",
          [
            id,
            p.schoolId,
            p.id,
            session.id,
            session.latest_offering_id,
            body.drawId,
            JSON.stringify(accepted),
            nextRevision,
          ],
        );
        const row = a.rows[0];
        const response = {
          acceptanceId: row.id,
          sessionId: row.session_id,
          status: row.status,
          snapshot: row.snapshot,
          revision: row.revision,
          sessionRevision: row.session_revision,
        };
        await saveCommand(
          client,
          p,
          "session.accept",
          key,
          digest,
          201,
          response,
          { ETag: etag(nextRevision) },
        );
        await saveEvent(
          client,
          p,
          row.session_id,
          row.id,
          "accepted",
          response,
        );
        return {
          status: 201,
          body: response,
          headers: { ETag: etag(nextRevision) },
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
    "/api/v1/decision-sessions/:id",
    {
      schema: {
        params: IdParamsSchema,
        response: { 200: SessionSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const result = await db().query(
        "SELECT * FROM decision_sessions WHERE id=$1 AND user_id=$2 AND school_id=$3",
        [request.params.id, p.id, p.schoolId],
      );
      if (!result.rowCount)
        throw failure(404, "session_not_found", "会话不存在");
      const row = result.rows[0];
      return reply.header("ETag", etag(row.revision)).send({
        id: row.id,
        schoolId: row.school_id,
        status: row.status,
        revision: row.revision,
        createdAt: row.created_at.toISOString(),
        latestDrawId: row.latest_draw_id,
      });
    },
  );
  app.get(
    "/api/v1/decision-acceptances/:id",
    {
      schema: {
        params: IdParamsSchema,
        response: { 200: AcceptanceSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const result = await db().query(
        "SELECT * FROM decision_acceptances WHERE id=$1 AND user_id=$2 AND school_id=$3",
        [request.params.id, p.id, p.schoolId],
      );
      if (!result.rowCount)
        throw failure(404, "acceptance_not_found", "采纳记录不存在");
      const row = result.rows[0];
      return reply
        .header("ETag", etag(row.revision))
        .send(acceptanceResponse(row));
    },
  );
  app.post(
    "/api/v1/decision-acceptances/:id/cancel",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        params: IdParamsSchema,
        body: EmptySchema,
        response: { 200: AcceptanceSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const key = commandKey(request),
        digest = commandPayload(request);
      const result = await withTx(db(), async (client) => {
        const replay = await replayCommand(
          client,
          p,
          "acceptance.cancel",
          key,
          digest,
        );
        if (replay) return { replay };
        const owned = await client.query(
          "SELECT session_id FROM decision_acceptances WHERE id=$1 AND user_id=$2 AND school_id=$3",
          [request.params.id, p.id, p.schoolId],
        );
        if (!owned.rowCount)
          throw failure(404, "acceptance_not_found", "采纳记录不存在");
        await client.query(
          "SELECT id FROM decision_sessions WHERE id=$1 FOR UPDATE",
          [owned.rows[0].session_id],
        );
        const current = (
          await client.query(
            "SELECT * FROM decision_acceptances WHERE id=$1 FOR UPDATE",
            [request.params.id],
          )
        ).rows[0];
        checkIfMatch(request, current.revision);
        if (current.status !== "active")
          throw failure(409, "acceptance_terminal", "采纳记录已失效");
        const changed = await client.query(
          "UPDATE decision_acceptances SET status='cancelled',revision=revision+1 WHERE id=$1 RETURNING *",
          [current.id],
        );
        await client.query(
          "UPDATE decision_sessions SET revision=revision+1 WHERE id=$1",
          [current.session_id],
        );
        const response = acceptanceResponse(changed.rows[0]);
        const headers = { ETag: etag(response.revision) };
        await saveEvent(
          client,
          p,
          current.session_id,
          randomUUID(),
          "acceptance_cancelled",
          response,
        );
        await saveCommand(
          client,
          p,
          "acceptance.cancel",
          key,
          digest,
          200,
          response,
          headers,
        );
        return { status: 200, body: response, headers };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply
        .headers(result.headers)
        .status(result.status)
        .send(result.body);
    },
  );
}
