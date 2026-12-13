import Fastify, { type FastifyInstance } from "fastify";
import { isIP } from "node:net";
import swagger from "@fastify/swagger";
import rateLimit from "@fastify/rate-limit";
import { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import { Type } from "typebox";
import pg from "pg";
import { databaseTargetFingerprint } from "@eat/db";
import type { Options, Principal } from "./commands.js";
import { errorProblem, sendProblem } from "./problems.js";
import { registerCatalogRoutes } from "./catalog.js";
import { registerAdminCatalogImportRoutes } from "./admin-catalog-import.js";
import { adminWriteOriginAllowed, configuredAdminOrigin, createAdminAuth, registerAdminAuthRoutes } from "./auth/admin.js";
import { createCloudflareAccess, registerAdminAccessRoutes, resolveAdminRequest } from "./auth/cloudflare-access.js";
import { registerAdminRoutes } from "./admin.js";
import { registerAdminAvailabilityRoutes } from "./admin-availability.js";
import { registerAdminOperationsRoutes } from "./admin-operations.js";
import { registerAnnouncementRoutes } from "./announcements.js";
import multipart from "@fastify/multipart";
import { createMediaStorage } from "./infrastructure/media-storage.js";
import { registerMediaRoutes } from "./media.js";
import { buildOpenApi, configureOpenApi } from "./openapi.js";
import { ProblemResponses } from "@eat/contracts";
function isProxyAddress(value: string) {
  if (isIP(value)) return true;
  const parts = value.split('/');
  if (parts.length !== 2 || !parts[1] || !/^\d{1,3}$/.test(parts[1])) return false;
  const family = isIP(parts[0]);
  if (!family) return false;
  return Number(parts[1]) <= (family === 4 ? 32 : 128);
}

export function parseTrustedProxies(value = process.env.TRUSTED_PROXY_IPS ?? '') {
  const addresses = value.split(',').map(item => item.trim()).filter(Boolean);
  if (addresses.some(item => !isProxyAddress(item))) throw new Error('TRUSTED_PROXY_IPS must contain exact IP addresses or CIDR ranges');
  return addresses;
}

export function createApp(options: Options = {}): FastifyInstance {
  const trustedProxyIps = parseTrustedProxies();
  const app = Fastify({
    trustProxy: trustedProxyIps.length ? trustedProxyIps : false,
    logger: {
      level: "warn",
      serializers: {
        req: (request) => ({ method: request.method, url: request.url.split("?")[0], id: request.id }),
      },
    },
  }).withTypeProvider<TypeBoxTypeProvider>();
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  const pool =
    options.pool ??
    (databaseUrl
      ? new pg.Pool({ connectionString: databaseUrl, max: 10 })
      : null);
  const principal = options.resolvePrincipal ?? (() => null);
  const configuredSchool = options.schoolId ?? process.env.SCHOOL_ID;
  const runtimeStartedAt = new Date().toISOString();
  const runtimeDatabaseTarget = process.env.NODE_ENV === "development" && (options.databaseUrl ?? process.env.DATABASE_URL)
    ? databaseTargetFingerprint(options.databaseUrl ?? process.env.DATABASE_URL!, configuredSchool)
    : null;
  const passwordAuthEnabled = options.adminPasswordAuthEnabled ?? process.env.ADMIN_PASSWORD_AUTH_ENABLED !== "false";
  const adminAuth = pool && passwordAuthEnabled ? createAdminAuth(pool, { ...process.env, SCHOOL_ID: configuredSchool }) : null;
  const cloudflareAccess = options.cloudflareAccess ?? createCloudflareAccess(process.env, { passwordAuthEnabled });
  const adminOrigin = adminAuth?.origin ?? configuredAdminOrigin(process.env);
  if (cloudflareAccess.enabled && !cloudflareAccess.ready) app.log.error({ reason: cloudflareAccess.reason }, "Cloudflare Access is enabled but misconfigured; Admin requests will be rejected");
  if (!cloudflareAccess.enabled && !passwordAuthEnabled) app.log.warn("Both Cloudflare Access and Admin password authentication are disabled");
  if (pool && !options.pool)
    app.addHook("onClose", async () => {
      await pool.end();
    });
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Eat WishToday API", version: "0.1.0" },
      servers: [{ url: "/" }],
      tags: ["catalog", "admin", "media", "announcements"].map((name) => ({ name })),
      components: {
        securitySchemes: {
          cfAccessJwt: { type: "apiKey", in: "header", name: "Cf-Access-Jwt-Assertion" },
          adminSessionCookie: { type: "apiKey", in: "cookie", name: "eat-admin.session_token" },
          secureAdminSessionCookie: { type: "apiKey", in: "cookie", name: "__Secure-eat-admin.session_token" },
        },
      },
    },
  });
  app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0 } });
  app.register(rateLimit, { global: false });
  const mediaStorage = createMediaStorage();
  configureOpenApi(app);
  app.setErrorHandler((error: any, request: any, reply: any) => {
    const body = errorProblem(request, error);
    if (body.status >= 500) request.log.error({ errorCode: error.code ?? error.name }, "Request failed");
    reply.status(body.status).type("application/problem+json").send(body);
  });
  app.addHook("onSend", async (_request: any, reply: any) => {
    if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
  });
  const db = () => {
    if (!pool) throw new Error("DATABASE_URL is required");
    return pool;
  };
  const school = async (connection: pg.Pool | pg.PoolClient = db()) => {
    const result = await connection.query(
      "SELECT id,name,timezone,catalog_revision FROM schools WHERE enabled=true AND archived_at IS NULL AND ($1::uuid IS NULL OR id=$1) ORDER BY id LIMIT 1",
      [configuredSchool ?? null],
    );
    if (!result.rowCount) throw new Error("No enabled school");
    return result.rows[0];
  };
  const userResolutions = new WeakMap<object, Promise<Principal | null>>();
  const user = (request: any, reply: any): Promise<Principal | null> => {
    const existing = userResolutions.get(request);
    if (existing) return existing;
    const resolution = (async (): Promise<Principal | null> => {
      const testPrincipal = principal(request);
      if (testPrincipal) return testPrincipal;
      const admin = await resolveAdminRequest({ access: cloudflareAccess, adminAuth, pool, schoolId: configuredSchool, request });
      if (admin.status === "unavailable") request.log.error({ source: admin.source, reason: admin.reason }, "Admin authentication is unavailable");
      else if (admin.reason) request.log.warn({ source: admin.source, reason: admin.reason }, "Admin authentication rejected");
      if (admin.status !== "ok" || !admin.principal) {
        sendProblem(request, reply, admin.status === "forbidden" ? 403 : 401, admin.status === "forbidden" ? "forbidden" : "unauthenticated");
        return null;
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !adminWriteOriginAllowed(adminOrigin, request)) {
        sendProblem(request, reply, 403, "forbidden");
        return null;
      }
      return admin.principal;
    })();
    userResolutions.set(request, resolution);
    return resolution;
  };
  app.register(async (api) => {
    api.get("/api/v1/runtime", {
      schema: {
        response: {
          200: Type.Object({
            buildRevision: Type.Union([Type.String(), Type.Null()]),
            databaseTarget: Type.Union([Type.String(), Type.Null()]),
            startedAt: Type.String({ format: "date-time" }),
          }),
          ...ProblemResponses,
        },
      },
    }, async () => ({
      buildRevision: process.env.BUILD_REVISION ?? null,
      databaseTarget: runtimeDatabaseTarget,
      startedAt: runtimeStartedAt,
    }));
    registerAdminAccessRoutes(api, { access: cloudflareAccess, adminAuth, passwordAuthEnabled, pool, schoolId: configuredSchool });
    if (passwordAuthEnabled) registerAdminAuthRoutes(api, adminAuth);
    registerAdminRoutes(api, db, user);
    registerAdminCatalogImportRoutes(api, db, user);
    registerAdminAvailabilityRoutes(api, db, user);
    registerAdminOperationsRoutes(api, db, user);
    registerMediaRoutes(api, db, user, mediaStorage, school);
    registerAnnouncementRoutes(api, db, user, school);
    registerCatalogRoutes(api, db, school);
    if (process.env.NODE_ENV !== "production" || process.env.API_DOCS_ENABLED === "true") {
      api.get("/openapi.json", { schema: { hide: true } }, async (_request: any, reply: any) =>
        reply.send(buildOpenApi(api)),
      );
    }
  });
  return app;
}
