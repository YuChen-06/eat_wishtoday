import type { FastifyInstance, FastifyRequest } from "fastify";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type pg from "pg";
import { sendProblem } from "../problems.js";
import { getAdminPrincipal, type AdminAuth } from "./admin.js";
import { grantExists } from "./permissions.js";

export const accessJwtHeader = "cf-access-jwt-assertion";

export type AccessPrincipal = { id: string; schoolId: string; authorized: boolean };

type Verification =
  | { status: "valid"; email: string }
  | { status: "missing" }
  | { status: "invalid"; reason: string }
  | { status: "unavailable"; reason: string };

export type CloudflareAccess = {
  enabled: boolean;
  ready: boolean;
  reason: string | null;
  passwordFallback: boolean;
  logoutUrl: string | null;
  verify(headers: FastifyRequest["headers"]): Promise<Verification>;
};

export type AdminResolution = {
  status: "ok" | "unauthenticated" | "forbidden" | "unavailable";
  principal: AccessPrincipal | null;
  source: "access" | "password" | null;
  reason?: string;
};

const hostnamePattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function teamDomain(value: string | undefined) {
  let domain = value?.trim() ?? "";
  if (!domain) return null;
  if (domain.startsWith("https://")) domain = domain.slice("https://".length);
  else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(domain)) return null;
  domain = domain.replace(/\/+$/, "");
  if (domain.includes("/") || domain.includes("?") || domain.includes("#") || domain.includes("@") || domain.includes(":")) return null;
  return hostnamePattern.test(domain) ? domain.toLowerCase() : null;
}

function audience(value: string | undefined) {
  const candidate = value?.trim() ?? "";
  return /^[A-Za-z0-9._:-]{1,512}$/.test(candidate) ? candidate : null;
}

function jwksUrl(value: string | undefined, domain: string, production: boolean) {
  const official = `https://${domain}/cdn-cgi/access/certs`;
  if (!value?.trim()) return official;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) return null;
    if (production && url.href !== official) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function normalizeAccessEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length < 3 || email.length > 320 || /[\0\r\n]/.test(email)) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function createCloudflareAccess(
  env: NodeJS.ProcessEnv = process.env,
  options: { jwks?: JWTVerifyGetKey; passwordAuthEnabled?: boolean } = {},
): CloudflareAccess {
  const passwordFallback = options.passwordAuthEnabled ?? env.ADMIN_PASSWORD_AUTH_ENABLED !== "false";
  const enabledFlag = env.CF_ACCESS_ENABLED?.trim().toLowerCase();
  if (enabledFlag && enabledFlag !== "true" && enabledFlag !== "false") {
    return {
      enabled: true,
      ready: false,
      reason: "invalid_enabled_flag",
      passwordFallback,
      logoutUrl: null,
      verify: async () => ({ status: "unavailable", reason: "invalid_enabled_flag" }),
    };
  }
  if (enabledFlag !== "true") {
    return {
      enabled: false,
      ready: false,
      reason: null,
      passwordFallback,
      logoutUrl: null,
      verify: async () => ({ status: "unavailable", reason: "access_disabled" }),
    };
  }

  const domain = teamDomain(env.CF_ACCESS_TEAM_DOMAIN);
  const aud = audience(env.CF_ACCESS_AUD);
  const production = env.NODE_ENV === "production";
  const certsUrl = domain ? jwksUrl(env.CF_ACCESS_JWKS_URL, domain, production) : null;
  const reason = !domain
    ? "invalid_team_domain"
    : !aud
      ? "invalid_audience"
      : !certsUrl
        ? production && env.CF_ACCESS_JWKS_URL
          ? "jwks_override_forbidden"
          : "invalid_jwks_url"
        : production && certsUrl.startsWith("http:")
          ? "jwks_requires_https"
          : null;
  if (reason || !domain || !aud || !certsUrl) {
    return {
      enabled: true,
      ready: false,
      reason: reason ?? "invalid_configuration",
      passwordFallback,
      logoutUrl: null,
      verify: async () => ({ status: "unavailable", reason: reason ?? "invalid_configuration" }),
    };
  }

  const issuer = `https://${domain}`;
  const jwks = options.jwks ?? createRemoteJWKSet(new URL(certsUrl), { timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 600000 });
  return {
    enabled: true,
    ready: true,
    reason: null,
    passwordFallback,
    logoutUrl: `https://${domain}/cdn-cgi/access/logout`,
    async verify(headers) {
      const header = headers[accessJwtHeader];
      if (header === undefined) return { status: "missing" };
      if (typeof header !== "string" || !header.trim() || header.length > 8192) return { status: "invalid", reason: "malformed_access_jwt" };
      try {
        const { payload } = await jwtVerify(header.trim(), jwks, {
          issuer,
          audience: aud,
          algorithms: ["RS256"],
          clockTolerance: "5s",
          requiredClaims: ["exp", "email"],
        });
        const email = normalizeAccessEmail(payload.email);
        if (!email) return { status: "invalid", reason: "email_claim_required" };
        return { status: "valid", email };
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String(error.code) : "jwt_verification_failed";
        return { status: "invalid", reason: code };
      }
    },
  };
}

const hasGrant = grantExists({ user: "u.id", school: "u.school_id" });
const accessAdmin = `FROM users u
  JOIN schools s ON s.id=u.school_id
  JOIN admin_access_identities ai ON ai.user_id=u.id AND ai.school_id=u.school_id
  WHERE u.school_id=$1 AND u.enabled AND s.enabled AND s.archived_at IS NULL
    AND ai.email=$2`;

export async function getAccessAdminPrincipal(pool: pg.Pool, schoolId: string, email: string) {
  const result = await pool.query<AccessPrincipal>(
    `SELECT u.id, u.school_id AS "schoolId", ${hasGrant} AS authorized ${accessAdmin}`,
    [schoolId, email],
  );
  return result.rows[0] ?? null;
}

async function passwordPrincipal(adminAuth: AdminAuth, request: FastifyRequest): Promise<AdminResolution> {
  const principal = await getAdminPrincipal(adminAuth, request);
  if (!principal) return { status: "unauthenticated", principal: null, source: null };
  if (!principal.authorized) return { status: "forbidden", principal, source: "password", reason: "admin_grant_missing" };
  return { status: "ok", principal, source: "password" };
}

/**
 * Access wins when its verifier is enabled. A present but invalid Access JWT
 * never falls back to the password session. Only a missing header may use the
 * explicit password fallback.
 */
export async function resolveAdminRequest(options: {
  access: CloudflareAccess;
  adminAuth: AdminAuth | null;
  pool: pg.Pool | null;
  schoolId: string | undefined;
  request: FastifyRequest;
}): Promise<AdminResolution> {
  const { access, adminAuth, pool, schoolId, request } = options;
  if (access.enabled) {
    const verification = await access.verify(request.headers);
    if (verification.status === "unavailable") return { status: "unavailable", principal: null, source: "access", reason: verification.reason };
    if (verification.status === "invalid") return { status: "unauthenticated", principal: null, source: "access", reason: verification.reason };
    if (verification.status === "valid") {
      if (!pool || !schoolId) return { status: "unavailable", principal: null, source: "access", reason: "access_mapping_unavailable" };
      const principal = await getAccessAdminPrincipal(pool, schoolId, verification.email);
      if (!principal) return { status: "forbidden", principal: null, source: "access", reason: "access_identity_not_mapped" };
      if (!principal.authorized) return { status: "forbidden", principal, source: "access", reason: "admin_grant_missing" };
      return { status: "ok", principal, source: "access" };
    }
    if (!access.passwordFallback || !adminAuth) return { status: "unauthenticated", principal: null, source: "access" };
  }
  if (!adminAuth) return { status: "unauthenticated", principal: null, source: null };
  return passwordPrincipal(adminAuth, request);
}

function capabilityHeaders(reply: { header(name: string, value: string): unknown }, access: CloudflareAccess, passwordAvailable: boolean) {
  reply.header("x-admin-access", access.enabled ? (access.ready ? "enabled" : "misconfigured") : "disabled");
  reply.header("x-admin-password-auth", passwordAvailable ? "enabled" : "disabled");
  if (access.logoutUrl) reply.header("x-admin-access-logout", access.logoutUrl);
}

export function registerAdminAccessRoutes(app: FastifyInstance, options: {
  access: CloudflareAccess;
  adminAuth: AdminAuth | null;
  passwordAuthEnabled: boolean;
  pool: pg.Pool | null;
  schoolId: string | undefined;
}) {
  app.get("/api/admin-access/session", async (request, reply) => {
    capabilityHeaders(reply, options.access, options.passwordAuthEnabled && options.adminAuth !== null && options.access.passwordFallback);
    const resolution = await resolveAdminRequest({ ...options, request });
    if (resolution.reason) request.log.warn({ source: resolution.source, reason: resolution.reason }, "Admin access rejected");
    if (resolution.status === "ok") return reply.status(204).send();
    if (resolution.status === "forbidden") return sendProblem(request, reply, 403, "forbidden");
    return sendProblem(request, reply, 401, "unauthenticated");
  });
}
