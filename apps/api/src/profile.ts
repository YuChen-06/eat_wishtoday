import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { Type } from "typebox";
import { failure, withTx, type Principal } from "./commands.js";
import { grantExists } from "./auth/permissions.js";
import { ProblemResponses } from "@eat/contracts";

type Dependencies = {
  db: () => Pool;
  user: (request: any, reply: any) => Promise<Principal | null>;
};
const ProfileUpdate = Type.Object({
  nickname: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  defaultCampusId: Type.Optional(Type.Union([Type.String({ format: "uuid" }), Type.Null()])),
}, { additionalProperties: false, minProperties: 1 });
const Profile = Type.Object({
  id: Type.String({ format: "uuid" }),
  schoolId: Type.String({ format: "uuid" }),
  nickname: Type.String(),
  defaultCampusId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  revision: Type.Integer(),
  schoolIdentityProvider: Type.Union([Type.Literal("henau"), Type.Null()]),
  adminAccess: Type.Boolean(),
}, { additionalProperties: false });

export function registerProfileRoutes(app: FastifyInstance, { db, user }: Dependencies) {
  app.get("/api/v1/me", { schema: { response: { 200: Profile, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply);
    if (!principal) return;
    const result = await db().query(
      `SELECT u.id,u.school_id,u.nickname,u.default_campus_id,u.revision,EXISTS(SELECT 1 FROM auth_account x WHERE x.user_id=a.id AND x.provider_id='henau') AS henau_linked,${grantExists({ user: "u.id", school: "u.school_id" })} AS admin_access FROM users u JOIN auth_user a ON a.id=u.auth_user_id WHERE u.id=$1 AND u.school_id=$2`,
      [principal.id, principal.schoolId],
    );
    if (!result.rowCount) throw failure(404, "profile_not_found", "用户资料不存在");
    const row = result.rows[0];
    return { id: row.id, schoolId: row.school_id, nickname: row.nickname, defaultCampusId: row.default_campus_id, revision: row.revision, schoolIdentityProvider: row.henau_linked ? "henau" : null, adminAccess: row.admin_access };
  });

  app.patch("/api/v1/me", { schema: { body: ProfileUpdate, response: { 200: Profile, ...ProblemResponses } } }, async (request: any, reply: any) => {
    const principal = await user(request, reply);
    if (!principal) return;
    const body = request.body as { nickname?: string; defaultCampusId?: string | null };
    const row = await withTx(db(), async (client) => {
      if (body.defaultCampusId) {
        const campus = await client.query(
          "SELECT id FROM campuses WHERE id=$1 AND school_id=$2 AND enabled=true AND archived_at IS NULL",
          [body.defaultCampusId, principal.schoolId],
        );
        if (!campus.rowCount) throw failure(422, "invalid_default_campus", "该校区当前不可用");
      }
      const updated = await client.query(
        "UPDATE users SET nickname=COALESCE($1,nickname),default_campus_id=CASE WHEN $2::boolean THEN $3::uuid ELSE default_campus_id END,revision=revision+1 WHERE id=$4 AND school_id=$5 AND enabled=true RETURNING id,school_id,nickname,default_campus_id,revision,auth_user_id",
        [body.nickname ?? null, Object.hasOwn(body, "defaultCampusId"), body.defaultCampusId ?? null, principal.id, principal.schoolId],
      );
      if (!updated.rowCount) throw failure(404, "profile_not_found", "用户资料不存在");
      if (body.nickname !== undefined) await client.query("UPDATE auth_user SET name=$1,updated_at=now() WHERE id=$2", [body.nickname, updated.rows[0].auth_user_id]);
      return updated.rows[0];
    });
    const account = await db().query(`SELECT EXISTS(SELECT 1 FROM auth_account x WHERE x.user_id=a.id AND x.provider_id='henau') AS henau_linked,${grantExists({ user: "$2", school: "$3" })} AS admin_access FROM auth_user a WHERE a.id=$1`, [row.auth_user_id, principal.id, principal.schoolId]);
    return { id: row.id, schoolId: row.school_id, nickname: row.nickname, defaultCampusId: row.default_campus_id, revision: row.revision, schoolIdentityProvider: account.rows[0]?.henau_linked ? "henau" : null, adminAccess: Boolean(account.rows[0]?.admin_access) };
  });
}
