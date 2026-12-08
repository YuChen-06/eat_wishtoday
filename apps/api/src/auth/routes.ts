import type { FastifyInstance, RouteHandlerMethod } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { ProblemResponses } from "@eat/contracts";
import { Type } from "typebox";
import type { AuthConfig, createAuth } from "./server.js";

type Auth = ReturnType<typeof createAuth>;

export function registerAuthRoutes(app: FastifyInstance, auth: Auth | null, config: AuthConfig | null) {
  app.get("/api/v1/auth/providers", {
    schema: { description: "Availability of HENAU session renewal for existing administrators.", response: { 200: Type.Object({ henau: Type.Boolean() }, { additionalProperties: false }), ...ProblemResponses } },
  }, async () => ({ henau: Boolean(auth && config?.henau) }));

  if (!auth || !config) {
    app.route({ method: ["GET", "POST"], url: "/api/auth/get-session", handler: async (_request, reply) => reply.type("application/json").send("null") });
    return;
  }

  const handler: RouteHandlerMethod = async (request, reply) => {
    try {
      const url = new URL(request.url, config.baseURL);
      const headers = fromNodeHeaders(request.headers);
      const response = await auth.handler(new Request(url, {
        method: request.method,
        headers,
        ...(["GET", "HEAD"].includes(request.method) || request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      }));
      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header("set-cookie", cookies);
      return reply.send(response.body ? await response.text() : null);
    } catch {
      return reply.status(500).type("application/problem+json").send(
        { type: "about:blank", title: "Authentication failed", status: 500, detail: "Authentication request failed", instance: "/api/auth", requestId: request.id, code: "auth_failure" },
      );
    }
  };
  app.route({ method: ["GET", "POST"], url: "/api/auth/get-session", handler });
  app.post("/api/auth/sign-out", handler);
  if (config.henau) {
    app.post("/api/auth/sign-in/social", handler);
    app.route({ method: ["GET", "POST"], url: "/api/auth/callback/henau", handler });
  }
}
