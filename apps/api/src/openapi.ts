import type { FastifyInstance } from "fastify";
import { Type } from "typebox";
import { ProblemSchema } from "@eat/contracts";

const publicRoutes = new Set(["GET /api/v1/runtime", "GET /api/v1/bootstrap", "GET /api/v1/offerings", "GET /api/v1/offerings/:offeringId", "GET /api/v1/media/:mediaId", "GET /api/v1/announcements", "GET /api/v1/auth/providers"]);
const etagRoutes = new Map([
  ["GET /api/v1/decision-sessions/:id", [200]],
  ["GET /api/v1/decision-acceptances/:id", [200]],
  ["POST /api/v1/decision-sessions", [201]],
  ["POST /api/v1/decision-sessions/:id/draws", [201]],
  ["POST /api/v1/decision-sessions/:id/acceptance", [201]],
  ["POST /api/v1/decision-acceptances/:id/cancel", [200]],
  ["GET /api/v1/ratings/:offeringId/me", [200]],
  ["PUT /api/v1/ratings/:offeringId", [200, 201]],
  ["PUT /api/v1/admin/announcements/:id", [200]],
  ["POST /api/v1/admin/announcements", [201]],
  ["POST /api/v1/admin/announcements/:id/archive", [200]],
  ["POST /api/v1/admin/announcements/:id/restore", [200]],
]);

function operationId(method: string, url: string) {
  const words = `${method} ${url}`
    .replace(/:([\w]+)/g, " By $1")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/);
  return words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
}

function tag(url: string) {
  const section = url.split("/")[3];
  if (section === "decision-sessions") return "decision";
  if (section === "meal-logs") return "meals";
  if (section === "admin") return "admin";
  if (section === "ratings") return "ratings";
  if (section === "media") return "media";
  if (section === "me") return "profile";
  return "catalog";
}

export function configureOpenApi(app: FastifyInstance) {
  app.addHook("onRoute", (route) => {
    if (!route.url.startsWith("/api/v1/")) {
      route.schema = { ...(route.schema ?? {}), hide: true };
      return;
    }
    const method = Array.isArray(route.method) ? route.method[0]! : route.method;
    const id = operationId(method, route.url);
    const current = (route.schema ?? {}) as Record<string, unknown>;
    const statuses = etagRoutes.get(`${method} ${route.url}`);
    const response = current.response as Record<number, Record<string, unknown>> | undefined;
    route.schema = {
      ...current,
      ...(statuses && response
        ? {
            response: {
              ...response,
              ...Object.fromEntries(statuses.map((status) => [status, {
                ...response[status],
                headers: { ...(response[status]?.headers as object | undefined), ETag: Type.String({ description: "Current resource revision, quoted as an entity tag" }) },
              }])),
            },
          }
        : {}),
      operationId: current.operationId ?? id,
      tags: current.tags ?? [tag(route.url)],
      ...(publicRoutes.has(`${method} ${route.url}`)
        ? {}
        : { security: current.security ?? (route.url.startsWith("/api/v1/admin/")
          ? [{ adminSessionCookie: [] }, { secureAdminSessionCookie: [] }]
          : [{ sessionCookie: [] }, { secureSessionCookie: [] }]) }),
    } as typeof route.schema;
  });
}

const rateLimitedRoutes = new Set(["post /api/v1/me/submissions", "post /api/v1/me/submissions/{id}/media"]);

// Route schemas spread one shared error map; document only the statuses each kind of route can return.
function documentsStatus(method: string, pathName: string, status: number) {
  const route = `${method.toUpperCase()} ${pathName.replace(/\{(\w+)\}/g, ":$1")}`;
  const read = method === "get" || method === "head";
  if (status === 401 || status === 403) return !publicRoutes.has(route);
  if (status === 409 || status === 412 || status === 428) return !read;
  if (status === 429) return rateLimitedRoutes.has(`${method} ${pathName}`);
  if (status === 503) return pathName.includes("/media");
  return true;
}

export function buildOpenApi(app: FastifyInstance) {
  const document = structuredClone(app.swagger()) as any;
  document.components = { ...document.components, schemas: { ...document.components?.schemas, Problem: JSON.parse(JSON.stringify(ProblemSchema)) } };
  for (const [pathName, path] of Object.entries(document.paths ?? {}) as [string, any][]) {
    for (const [method, operation] of Object.entries(path) as [string, any][]) {
      for (const [status, response] of Object.entries(operation.responses ?? {}) as [string, any][]) {
        if (Number(status) < 400) continue;
        if (!documentsStatus(method, pathName, Number(status))) {
          delete operation.responses[status];
          continue;
        }
        if (!response.content?.["application/json"]) continue;
        delete response.content["application/json"];
        response.content["application/problem+json"] = { schema: { $ref: "#/components/schemas/Problem" } };
      }
      if (pathName === "/api/v1/admin/catalog-import/export" && method === "get") {
        const response = operation.responses?.["200"];
        if (response?.content?.["application/json"]) {
          response.content["text/csv"] = response.content["application/json"];
          delete response.content["application/json"];
        }
      }
      if ((pathName === "/api/v1/media/{mediaId}" || pathName === "/api/v1/admin/submissions/{id}/media") && method === "get" && operation.responses?.["200"]?.content?.["application/json"]) {
        operation.responses["200"].content["image/webp"] = operation.responses["200"].content["application/json"];
        delete operation.responses["200"].content["application/json"];
      }
      if (method === "patch" && pathName === "/api/v1/admin/catalog/{resource}/{id}") {
        const ifMatch = operation.parameters?.find((parameter: any) => parameter.in === "header" && parameter.name.toLowerCase() === "if-match");
        if (ifMatch) ifMatch.required = true;
      }
    }
  }
  return document;
}
