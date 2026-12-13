import { randomUUID } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { auth_account, auth_session, auth_user, auth_verification } from "@eat/db";
import { betterAuth } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";
import { drizzle } from "drizzle-orm/node-postgres";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { Type } from "typebox";
import { sendProblem } from "../problems.js";
import { adminIdentityEmail, adminPasswordMaxLength, adminPasswordMinLength, normalizeAdminUsername } from "./admin-credentials.js";
import { grantExists } from "./permissions.js";

export function configuredAdminOrigin(env = process.env) {
  const url = env.BETTER_AUTH_URL;
  if (!url) return null;
  try {
    const { origin, protocol, hostname } = new URL(url);
    const secure = protocol === "https:";
    return url === origin && (secure || (protocol === "http:" && env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))) ? origin : null;
  } catch {
    return null;
  }
}

export function createAdminAuth(pool: pg.Pool, env = process.env) {
  const secret = env.ADMIN_AUTH_SECRET;
  const url = env.BETTER_AUTH_URL;
  const schoolId = env.SCHOOL_ID;
  if (!secret || !url || !schoolId) return null;
  if (secret.length < 32 || secret === env.BETTER_AUTH_SECRET) throw new Error("ADMIN_AUTH_SECRET must be independent and at least 32 characters");
  const origin = configuredAdminOrigin(env);
  if (!origin) throw new Error("Admin requires an exact HTTPS BETTER_AUTH_URL origin or loopback HTTP in development");
  const secure = new URL(origin).protocol === "https:";
  const auth = betterAuth({
    appName: "Eat WishToday Admin",
    baseURL: origin,
    basePath: "/api/admin-auth",
    secret,
    secrets: [{ version: 1, value: secret }],
    trustedOrigins: [origin],
    database: drizzleAdapter(drizzle(pool), { provider: "pg", schema: { auth_user, auth_session, auth_account, auth_verification } }),
    user: { modelName: "auth_user" },
    session: { modelName: "auth_session", expiresIn: 8 * 60 * 60, disableSessionRefresh: true, cookieCache: { enabled: false } },
    account: { modelName: "auth_account" },
    verification: { modelName: "auth_verification" },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: adminPasswordMinLength, maxPasswordLength: adminPasswordMaxLength },
    logger: { disabled: true },
    rateLimit: { enabled: false },
    advanced: { cookiePrefix: "eat-admin", useSecureCookies: secure, defaultCookieAttributes: { sameSite: "strict", httpOnly: true, secure, path: "/api/" } },
  });
  return { auth, pool, origin, schoolId };
}

export type AdminAuth = ReturnType<typeof createAdminAuth>;
const adminAccount = `FROM users u
  JOIN schools s ON s.id=u.school_id
  JOIN auth_user au ON au.id=u.auth_user_id
  JOIN auth_account aa ON aa.user_id=au.id AND aa.account_id=au.id AND aa.provider_id='credential'
  WHERE u.school_id=$1 AND u.enabled AND s.enabled AND s.archived_at IS NULL
    AND au.id LIKE 'admin-%' AND aa.password IS NOT NULL`;
const hasGrant = grantExists({ user: "u.id", school: "u.school_id" });

async function adminSession(admin: NonNullable<AdminAuth>, request: FastifyRequest) {
  if (!request.headers.cookie) return null;
  const session = await admin.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  return session?.user.id.startsWith("admin-") ? session : null;
}

export async function getAdminPrincipal(admin: AdminAuth, request: FastifyRequest) {
  if (!admin) return null;
  const session = await adminSession(admin, request);
  if (!session) return null;
  const result = await admin.pool.query<{ id: string; schoolId: string; authorized: boolean }>(
    `SELECT u.id, u.school_id AS "schoolId", ${hasGrant} AS authorized ${adminAccount} AND au.id=$2`,
    [admin.schoolId, session.user.id],
  );
  return result.rows[0] ?? null;
}

export function adminWriteOriginAllowed(origin: string | null, request: FastifyRequest) {
  return origin !== null && request.headers.origin === origin && request.headers["sec-fetch-site"] !== "cross-site";
}

export function registerAdminAuthRoutes(app: FastifyInstance, admin: AdminAuth) {
  const limitAccount = app.createRateLimit({
    max: 24,
    timeWindow: '1 minute',
    keyGenerator: request => `admin-account:${normalizeAdminUsername((request.body as { username: string }).username) ?? ''}`,
  });
  app.get("/api/admin-auth/session", async (request, reply) => {
    const principal = await getAdminPrincipal(admin, request);
    if (!principal) return sendProblem(request, reply, 401, "unauthenticated");
    if (!principal.authorized) return sendProblem(request, reply, 403, "forbidden");
    return reply.status(204).send();
  });

  app.post<{ Body: { username: string; password: string } }>("/api/admin-auth/sign-in", {
    config: { rateLimit: { max: 8, timeWindow: "1 minute" } },
    bodyLimit: 4096,
    schema: { body: Type.Object({ username: Type.String({ maxLength: 128 }), password: Type.String({ minLength: 1, maxLength: adminPasswordMaxLength }) }, { additionalProperties: false }) },
  }, async (request, reply) => {
    if (!admin) return sendProblem(request, reply, 503, "admin_auth_unavailable");
    if (!adminWriteOriginAllowed(admin?.origin ?? null, request)) return sendProblem(request, reply, 403, "forbidden");
    const accountLimit = await limitAccount(request);
    if (!accountLimit.isAllowed && accountLimit.isExceeded) {
      reply.header('Retry-After', accountLimit.ttlInSeconds);
      return sendProblem(request, reply, 429, 'rate_limit_exceeded');
    }
    const { password } = request.body;
    const username = normalizeAdminUsername(request.body.username);
    const email = username ? adminIdentityEmail(username) : null;
    const result = await admin.pool.query<{ password: string }>(
      `SELECT aa.password ${adminAccount} AND au.email=$2 AND ${hasGrant}`,
      [admin.schoolId, email],
    );
    const credential = result.rows[0];
    const response = await admin.auth.api.signInEmail({
      asResponse: true,
      headers: new Headers({ origin: admin.origin }),
      body: { email: credential && email ? email : `${randomUUID()}@identity.invalid`, password },
    });
    if (response.status >= 500) return sendProblem(request, reply, 503, "admin_auth_unavailable");
    const invalid = () => sendProblem(request, reply, 401, "invalid_admin_credentials", "用户名或密码错误");
    if (!response.ok) return invalid();
    const { token } = await response.json() as { token: string };
    const current = await admin.pool.query(
      `SELECT 1 ${adminAccount} AND au.email=$2 AND aa.password=$3 AND ${hasGrant} FOR SHARE OF aa`,
      [admin.schoolId, email, credential?.password],
    );
    if (!current.rowCount) {
      await admin.pool.query("DELETE FROM auth_session WHERE token=$1", [token]);
      return invalid();
    }
    return reply.header("set-cookie", response.headers.getSetCookie()).status(204).send();
  });

  app.post("/api/admin-auth/sign-out", async (request, reply) => {
    if (!admin) return sendProblem(request, reply, 503, "admin_auth_unavailable");
    if (!adminWriteOriginAllowed(admin?.origin ?? null, request)) return sendProblem(request, reply, 403, "forbidden");
    const session = await adminSession(admin, request);
    if (session) await admin.pool.query("DELETE FROM auth_session WHERE token=$1 AND user_id=$2", [session.session.token, session.user.id]);
    const response = await admin.auth.api.signOut({ asResponse: true, headers: new Headers({ origin: admin.origin }) });
    if (!response.ok) return sendProblem(request, reply, 503, "admin_auth_unavailable");
    return reply.header("set-cookie", response.headers.getSetCookie()).status(204).send();
  });
}
