import { beforeAll, afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { createApp } from "./app.js";
import { buildOpenApi } from "./openapi.js";

const schoolA = "00000000-0000-4000-8000-000000000001";
const campusA = "00000000-0000-4000-8000-000000000011";
const canteenA = "00000000-0000-4000-8000-000000000021";
const floorA = "00000000-0000-4000-8000-000000000031";
const stallA = "00000000-0000-4000-8000-000000000041";
const dishA = "00000000-0000-4000-8000-000000000051";
const offeringA = "00000000-0000-4000-8000-000000000061";

const fixture = async (pool: pg.Pool) => {
  await pool.query(
    "TRUNCATE decision_events, command_receipts, meal_logs, decision_acceptances, decision_sessions, ratings, favorites, price_history, availability_exceptions, offering_schedules, offerings, dishes, stalls, floors, canteens, campuses, users, schools CASCADE",
  );
  await pool.query(
    `INSERT INTO schools(id,code,name,timezone) VALUES ($1,'school-a','示范校园','Asia/Shanghai')`,
    [schoolA],
  );
  await pool.query(
    `INSERT INTO campuses(id,school_id,slug,name) VALUES ($1,$2,'main','主校区')`,
    [campusA, schoolA],
  );
  await pool.query(
    `INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES ($1,$2,$3,'one','一号食堂')`,
    [canteenA, schoolA, campusA],
  );
  await pool.query(
    `INSERT INTO floors(id,school_id,canteen_id,label) VALUES ($1,$2,$3,'1层')`,
    [floorA, schoolA, canteenA],
  );
  await pool.query(
    `INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES ($1,$2,$3,'home','家常小炒')`,
    [stallA, schoolA, floorA],
  );
  await pool.query(
    `INSERT INTO dishes(id,school_id,name,canonical_key) VALUES ($1,$2,'番茄炒蛋','tomato-egg')`,
    [dishA, schoolA],
  );
  await pool.query(
    `INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES ($1,$2,$3,$4)`,
    [offeringA, schoolA, dishA, stallA],
  );
  await pool.query(
    `INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight) SELECT $1,day,0,1440,false FROM generate_series(0,6) day`,
    [offeringA],
  );
  await pool.query(
    `INSERT INTO price_history(offering_id,amount,currency,valid_from) VALUES ($1,8.50,'CNY',now()-interval '1 day')`,
    [offeringA],
  );
};

describe("public API vertical slice", () => {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url)
    throw new Error(
      "TEST_DATABASE_URL or DATABASE_URL is required for API integration tests",
    );
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => {
    await fixture(pool);
    app = createApp({ pool });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("serves public bootstrap and current offerings", async () => {
    const bootstrap = await app.inject({
      method: "GET",
      url: "/api/v1/bootstrap",
    });
    expect(bootstrap.statusCode).toBe(200);
    expect(bootstrap.json().campuses).toHaveLength(1);
    const catalog = await app.inject({
      method: "GET",
      url: `/api/v1/offerings?campusId=${campusA}`,
    });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json().items[0]).toMatchObject({
      id: offeringA,
      dishName: "番茄炒蛋",
      price: "8.50",
    });
  });

  it("serves public detail media without personal aggregates", async () => {
    const detail = await app.inject({ url: `/api/v1/offerings/${offeringA}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().offering).toMatchObject({ id: offeringA, dishName: "番茄炒蛋" });
    expect(detail.json().media).toEqual({ offering: [], dish: [], stall: [] });
    expect(detail.json()).not.toHaveProperty("ratingSummary");
    expect(detail.json()).not.toHaveProperty("mealsLast30Days");
  });

  it("generates unique OpenAPI 3.1 operations with Admin security and problem responses", async () => {
    const spec = buildOpenApi(app) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/bootstrap"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/offerings/{offeringId}"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/media/{mediaId}"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/media/{mediaId}"].get.responses["200"].content["image/webp"]).toBeDefined();
    expect(spec.paths["/api/v1/admin/catalog/{resource}/{id}/media"].post.security).toEqual([{ cfAccessJwt: [] }, { adminSessionCookie: [] }, { secureAdminSessionCookie: [] }]);
    expect(spec.components.securitySchemes.cfAccessJwt).toMatchObject({ type: "apiKey", in: "header", name: "Cf-Access-Jwt-Assertion" });
    expect(spec.components.securitySchemes.secureAdminSessionCookie.name).toBe("__Secure-eat-admin.session_token");
    expect(spec.components.securitySchemes.sessionCookie).toBeUndefined();
    expect(spec.paths["/api/v1/me"]).toBeUndefined();
    expect(spec.paths["/api/v1/decision-sessions"]).toBeUndefined();
    expect(spec.paths["/api/v1/ratings/{offeringId}"]).toBeUndefined();
    expect(spec.paths["/api/v1/meal-logs"]).toBeUndefined();
    expect(spec.paths["/api/v1/auth/providers"]).toBeUndefined();
    expect(spec.paths["/api/v1/admin/catalog/{resource}"].get.parameters).toContainEqual(expect.objectContaining({ in: "query", name: "cursor" }));
    expect(spec.paths["/api/v1/admin/catalog/{resource}"].get.responses["403"].content["application/problem+json"]).toBeDefined();
    expect(spec.paths["/api/v1/admin/catalog/{resource}"].post.requestBody.content["application/json"].schema).toBeDefined();
    expect(spec.paths["/api/v1/admin/catalog/{resource}"].post.responses["201"].headers.ETag.schema.type).toBe("string");
    expect(spec.paths["/api/v1/admin/catalog/{resource}/{id}"].patch.parameters).toContainEqual(expect.objectContaining({ in: "header", name: "if-match", required: true }));
    const operationIds = Object.values(spec.paths).flatMap((path: any) =>
      Object.values(path).filter((operation: any) => operation.operationId).map((operation: any) => operation.operationId),
    );
    expect(new Set(operationIds).size).toBe(operationIds.length);
    expect(spec.paths["/api/auth/*"]).toBeUndefined();
  });

  it("keeps the raw OpenAPI route disabled in production unless explicitly enabled", async () => {
    const nodeEnv = process.env.NODE_ENV;
    const docsEnabled = process.env.API_DOCS_ENABLED;
    process.env.NODE_ENV = "production";
    delete process.env.API_DOCS_ENABLED;
    const productionApp = createApp({ pool });
    try {
      await productionApp.ready();
      expect((await productionApp.inject("/openapi.json")).statusCode).toBe(404);
    } finally {
      await productionApp.close();
      if (nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = nodeEnv;
      if (docsEnabled === undefined) delete process.env.API_DOCS_ENABLED;
      else process.env.API_DOCS_ENABLED = docsEnabled;
    }
  });

  it("evaluates dated exceptions and available filter at requested instant", async () => {
    await pool.query(
      "INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES ($1,'2026-10-08',0,1440,'closed')",
      [offeringA],
    );
    const catalog = await app.inject({
      method: "GET",
      url:
        "/api/v1/offerings?campusId=" +
        campusA +
        "&at=2026-10-08T04:00:00Z&available=true",
    });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json().items).toEqual([]);
  });

  it("does not expose removed student account, favorite, rating, decision or meal routes", async () => {
    const removed = [
      ["GET", "/api/v1/me"],
      ["PATCH", "/api/v1/me"],
      ["GET", "/api/v1/me/favorites"],
      ["PUT", `/api/v1/me/favorites/${offeringA}`],
      ["DELETE", `/api/v1/me/favorites/${offeringA}`],
      ["POST", "/api/v1/me/favorites/import"],
      ["GET", `/api/v1/ratings/${offeringA}/me`],
      ["PUT", `/api/v1/ratings/${offeringA}`],
      ["DELETE", `/api/v1/ratings/${offeringA}`],
      ["POST", "/api/v1/decision-sessions"],
      ["POST", "/api/v1/meal-logs"],
      ["POST", "/api/v1/meal-logs/import"],
      ["GET", `/api/v1/offerings/${offeringA}/me`],
      ["GET", "/api/v1/auth/providers"],
    ] as const;
    for (const [method, path] of removed) {
      const response = await app.inject({ method, url: path, payload: method === "GET" || method === "DELETE" ? undefined : {} });
      expect(response.statusCode, `${method} ${path}`).toBe(404);
    }
  });
});
