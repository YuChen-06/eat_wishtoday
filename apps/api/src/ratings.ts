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
  lock,
  withTx,
  type RouteContext,
} from "./commands.js";
import {
  CommandHeadersSchema,
  RatingParamsSchema,
  RatingInputSchema,
  RatingSchema,
  ProblemResponses,
} from "@eat/contracts";
function ratingResponse(row: any) {
  return {
    ratingId: row.id,
    offeringId: row.offering_id,
    score: row.score,
    comment: row.comment,
    status: row.status,
    revision: row.revision,
  };
}
export function registerRatingRoutes(
  app: FastifyInstance,
  { db, user }: RouteContext,
) {
  app.put(
    "/api/v1/ratings/:offeringId",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        params: RatingParamsSchema,
        body: RatingInputSchema,
        response: { 200: RatingSchema, 201: RatingSchema, ...ProblemResponses },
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
          "rating.put",
          key,
          digest,
        );
        if (replay) return { replay };
        await lock(
          client,
          JSON.stringify(["rating", p.id, request.params.offeringId]),
        );
        const offering = await client.query(
          "SELECT id FROM offerings WHERE id=$1 AND school_id=$2 AND archived_at IS NULL",
          [request.params.offeringId, p.schoolId],
        );
        if (!offering.rowCount)
          throw failure(404, "offering_not_found", "餐品不存在");
        const existing = await client.query(
          "SELECT * FROM ratings WHERE user_id=$1 AND school_id=$2 AND offering_id=$3 FOR UPDATE",
          [p.id, p.schoolId, request.params.offeringId],
        );
        const current = existing.rows[0];
        if (current) {
          if (request.headers["if-none-match"] === "*")
            throw failure(412, "revision_mismatch", "评价已存在");
          checkIfMatch(request, current.revision);
        } else {
          if (!request.headers["if-none-match"])
            throw failure(
              428,
              "if_none_match_required",
              "缺少 If-None-Match 请求头",
            );
          if (
            request.headers["if-none-match"] !== "*" ||
            request.headers["if-match"]
          )
            throw failure(
              412,
              "revision_mismatch",
              "创建条件不满足",
            );
        }
        const body = request.body;
        const changed = await client.query(
          `INSERT INTO ratings(id,school_id,user_id,offering_id,score,comment,status,revision) VALUES($1,$2,$3,$4,$5,$6,'active',1) ON CONFLICT(user_id,offering_id) DO UPDATE SET score=excluded.score,comment=excluded.comment,status='active',revision=ratings.revision+1,updated_at=now() RETURNING id,offering_id,score,comment,status,revision`,
          [
            randomUUID(),
            p.schoolId,
            p.id,
            request.params.offeringId,
            body.score,
            body.comment ?? null,
          ],
        );
        const response = ratingResponse(changed.rows[0]);
        const status = current ? 200 : 201;
        const headers = { ETag: etag(response.revision) };
        await saveEvent(
          client,
          p,
          undefined,
          randomUUID(),
          current ? "rating_updated" : "rating_created",
          {
            ...response,
            ...(current?.status === "revoked"
              ? { transition: "restored" }
              : {}),
          },
        );
        await saveCommand(
          client,
          p,
          "rating.put",
          key,
          digest,
          status,
          response,
          headers,
        );
        return { status, body: response, headers };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply
        .headers(result.headers)
        .status(result.status)
        .send(result.body);
    },
  );
  app.delete(
    "/api/v1/ratings/:offeringId",
    {
      preValidation: async (request, reply) => {
        await user(request, reply);
      },
      schema: {
        headers: CommandHeadersSchema,
        params: RatingParamsSchema,
        response: { 204: { type: "null" }, ...ProblemResponses },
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
          "rating.delete",
          key,
          digest,
        );
        if (replay) return { replay };
        await lock(
          client,
          JSON.stringify(["rating", p.id, request.params.offeringId]),
        );
        const found = await client.query(
          "SELECT * FROM ratings WHERE user_id=$1 AND school_id=$2 AND offering_id=$3 FOR UPDATE",
          [p.id, p.schoolId, request.params.offeringId],
        );
        const current = found.rows[0];
        if (current?.status === "active") {
          checkIfMatch(request, current.revision);
          await client.query(
            "UPDATE ratings SET status='revoked',revision=revision+1,updated_at=now() WHERE id=$1",
            [current.id],
          );
          await saveEvent(
            client,
            p,
            undefined,
            randomUUID(),
            "rating_deleted",
            { ratingId: current.id, revision: current.revision + 1 },
          );
        }
        await saveCommand(client, p, "rating.delete", key, digest, 204, null);
        return { done: true };
      });
      if ("replay" in result) return replayReply(reply, result.replay);
      return reply.status(204).send();
    },
  );
  app.get(
    "/api/v1/ratings/:offeringId/me",
    {
      schema: {
        params: RatingParamsSchema,
        response: { 200: RatingSchema, ...ProblemResponses },
      },
    },
    async (request: any, reply: any) => {
      const p = await user(request, reply);
      if (!p) return;
      const result = await db().query(
        "SELECT id,offering_id,score,comment,status,revision FROM ratings WHERE user_id=$1 AND school_id=$2 AND offering_id=$3",
        [p.id, p.schoolId, request.params.offeringId],
      );
      if (!result.rowCount)
        throw failure(404, "rating_not_found", "评价不存在");
      const response = ratingResponse(result.rows[0]);
      return reply.header("ETag", etag(response.revision)).send(response);
    },
  );
}
