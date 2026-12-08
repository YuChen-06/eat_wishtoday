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
import { registerDecisionRoutes } from "./decision.js";
import { registerMealRoutes } from "./meals.js";
import { registerFavoriteRoutes } from "./favorites.js";
import { registerRatingRoutes } from "./ratings.js";
import { registerAdminCatalogImportRoutes } from "./admin-catalog-import.js";
import { authConfig, createAuth } from "./auth/server.js";
import { getCurrentPrincipal, requireAuthenticatedUser } from "./auth/access.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { adminWriteOriginAllowed, createAdminAuth, getAdminPrincipal, registerAdminAuthRoutes } from "./auth/admin.js";
import { registerProfileRoutes } from "./profile.js";
import { registerAdminRoutes } from "./admin.js";
import { registerAdminAvailabilityRoutes } from "./admin-availability.js";
import { registerAdminOperationsRoutes } from "./admin-operations.js";
import { registerContributionRoutes } from "./contributions.js";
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
  const resolvedAuthConfig = options.authConfig === undefined ? authConfig() : options.authConfig;
  const auth = pool && resolvedAuthConfig ? createAuth(pool, resolvedAuthConfig) : null;
  const adminAuth = pool ? createAdminAuth(pool, { ...process.env, SCHOOL_ID: configuredSchool }) : null;
  if (pool && !options.pool)
    app.addHook("onClose", async () => {
      await pool.end();
    });
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Eat WishToday API", version: "0.1.0" },
      servers: [{ url: "/" }],
      tags: ["catalog", "decision", "meals", "ratings", "profile", "admin", "media", "submissions", "announcements"].map((name) => ({ name })),
      components: {
        securitySchemes: {
          sessionCookie: { type: "apiKey", in: "cookie", name: "better-auth.session_token" },
          secureSessionCookie: { type: "apiKey", in: "cookie", name: "__Secure-better-auth.session_token" },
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
      if (!testPrincipal && request.routeOptions.url?.startsWith("/api/v1/admin/")) {
        const admin = await getAdminPrincipal(adminAuth, request);
        if (admin?.authorized) {
          if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !adminWriteOriginAllowed(adminAuth, request)) {
            sendProblem(request, reply, 403, "forbidden");
            return null;
          }
          return admin;
        }
        sendProblem(request, reply, admin ? 403 : 401, admin ? "forbidden" : "unauthenticated");
        return null;
      }
      const p = await requireAuthenticatedUser(request, reply, async () =>
        testPrincipal ?? (pool ? getCurrentPrincipal(auth, pool, request.headers) : null),
      );
      if (!p) return null;
      const valid = await db().query(
        "SELECT u.id FROM users u JOIN schools s ON s.id=u.school_id WHERE u.id=$1 AND u.school_id=$2 AND u.enabled=true AND s.enabled=true AND s.archived_at IS NULL",
        [p.id, p.schoolId],
      );
      if (valid.rowCount) return p;
      sendProblem(request, reply, 401, "unauthenticated");
      return null;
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
    registerAuthRoutes(api, auth, resolvedAuthConfig);
    registerAdminAuthRoutes(api, adminAuth);
    registerProfileRoutes(api, { db, user });
    registerAdminRoutes(api, db, user);
    registerAdminCatalogImportRoutes(api, db, user);
    registerAdminAvailabilityRoutes(api, db, user);
    registerAdminOperationsRoutes(api, db, user);
    registerMediaRoutes(api, db, user, mediaStorage, school);
    registerContributionRoutes(api, db, user, mediaStorage, school);
    registerCatalogRoutes(api, db, school, user);
    registerDecisionRoutes(api, { db, user });
    registerMealRoutes(api, { db, user });
    registerFavoriteRoutes(api, { db, user });
    registerRatingRoutes(api, { db, user });
    if (process.env.NODE_ENV !== "production" || process.env.API_DOCS_ENABLED === "true") {
      api.get("/openapi.json", { schema: { hide: true } }, async (_request: any, reply: any) =>
        reply.send(buildOpenApi(api)),
      );
    }
  });
  return app;
}
