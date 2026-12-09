import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";
import { buildOpenApi } from "./openapi.js";

const schoolA = "00000000-0000-4000-8000-000000000001";
const campusA = "00000000-0000-4000-8000-000000000011";
const canteenA = "00000000-0000-4000-8000-000000000021";
const floorA = "00000000-0000-4000-8000-000000000031";
const stallA = "00000000-0000-4000-8000-000000000041";
const dishA = "00000000-0000-4000-8000-000000000051";
const offeringA = "00000000-0000-4000-8000-000000000061";
const userA = "00000000-0000-4000-8000-000000000071";
const schoolB = "00000000-0000-4000-8000-000000000002";
const campusB = "00000000-0000-4000-8000-000000000012";
const userB = "00000000-0000-4000-8000-000000000072";
const userC = "00000000-0000-4000-8000-000000000073";

const fixture = async (pool: pg.Pool) => {
  await pool.query(
    "TRUNCATE decision_events, command_receipts, meal_logs, decision_acceptances, decision_sessions, ratings, price_history, availability_exceptions, offering_schedules, offerings, dishes, stalls, floors, canteens, campuses, users, schools CASCADE",
  );
  await pool.query(
    `INSERT INTO schools(id,code,name,timezone) VALUES ($1,'school-a','示范校园','Asia/Shanghai'),($2,'school-b','另一所学校','Asia/Shanghai')`,
    [schoolA, schoolB],
  );
  await pool.query(
    `INSERT INTO campuses(id,school_id,slug,name) VALUES ($1,$2,'main','主校区'),($3,$4,'main','另一校区')`,
    [campusA, schoolA, campusB, schoolB],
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
  await pool.query(
    `INSERT INTO users(id,school_id,nickname) VALUES ($1,$2,'测试用户A'),($3,$4,'测试用户B'),($5,$2,'测试用户C')`,
    [userA, schoolA, userB, schoolB, userC],
  );
};

describe("Stage 03 API vertical slice", () => {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url)
    throw new Error(
      "TEST_DATABASE_URL or DATABASE_URL is required for API integration tests",
    );
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => {
    await fixture(pool);
    app = createApp({
      pool,
      resolvePrincipal: (request) =>
        request.headers["x-test-principal"] === "user-a"
          ? { id: userA, schoolId: schoolA }
          : request.headers["x-test-principal"] === "user-b"
            ? { id: userB, schoolId: schoolB }
            : request.headers["x-test-principal"] === "user-c"
              ? { id: userC, schoolId: schoolA }
              : null,
    });
    await app.ready();
  });
  beforeEach(async () => {
    await pool.query(
      "TRUNCATE favorites, decision_events, command_receipts, meal_logs, decision_acceptances, decision_sessions, ratings CASCADE;",
    );
    await pool.query("UPDATE offerings SET enabled=true,archived_at=NULL WHERE id=$1", [offeringA]);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });
  const authA = { "x-test-principal": "user-a" };
  let commandNumber = 0;
  const command = (extra: Record<string, string> = {}) => ({
    ...authA,
    "idempotency-key": `command-${++commandNumber}`,
    ...extra,
  });

  it("keeps Offering favorites unique, school-bound and retry-safe with explicit import", async () => {
    const url = `/api/v1/me/favorites/${offeringA}`;
    expect((await app.inject({ method: "PUT", url })).statusCode).toBe(401);
    const first = await app.inject({ method: "PUT", url, headers: authA });
    expect(first.statusCode).toBe(200);
    const retry = await app.inject({ method: "PUT", url, headers: authA });
    expect(retry.json()).toEqual(first.json());
    const concurrent = await Promise.all(Array.from({ length: 4 }, () => app.inject({ method: "PUT", url, headers: authA })));
    expect(concurrent.map(response => response.json().id)).toEqual(Array(4).fill(first.json().id));
    expect((await pool.query("SELECT count(*)::int count FROM decision_events WHERE user_id=$1 AND type='favorited'", [userA])).rows[0].count).toBe(1);
    expect((await app.inject({ method: "PUT", url, headers: { "x-test-principal": "user-b" } })).statusCode).toBe(404);
    const items = [{ id: campusA, offeringId: offeringA }, { id: campusB, offeringId: offeringA }];
    expect((await app.inject({ method: "POST", url: "/api/v1/me/favorites/import", headers: authA, payload: { items } })).json()).toEqual({ imported: 0, duplicates: 2 });
    expect((await app.inject({ method: "POST", url: "/api/v1/me/favorites/import", headers: { "x-test-principal": "user-b" }, payload: { items } })).statusCode).toBe(422);
    await pool.query("UPDATE offerings SET archived_at=now() WHERE id=$1", [offeringA]);
    try {
      const list = await app.inject({ method: "GET", url: "/api/v1/me/favorites?limit=1", headers: authA });
      expect(list.json().items).toEqual([{ ...first.json(), active: false, offering: { ...first.json().offering, enabled: false, availability: "unavailable" } }]);
      expect((await pool.query("SELECT count(*)::int AS count FROM favorites WHERE user_id=$1", [userA])).rows[0].count).toBe(1);
    } finally { await pool.query("UPDATE offerings SET archived_at=NULL WHERE id=$1", [offeringA]); }
    for (let i = 0; i < 2; i++) expect((await app.inject({ method: "DELETE", url, headers: authA })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/api/v1/me/favorites", headers: authA })).json().items).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/api/v1/me/favorites?cursor=bad", headers: authA })).statusCode).toBe(400);
  });

  it("paginates favorites without duplicates and rejects another user's cursor", async () => {
    const extraDish = randomUUID(), extraOffering = randomUUID();
    await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'第二道菜')", [extraDish, schoolA]);
    await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)", [extraOffering, schoolA, extraDish, stallA]);
    try {
      const payload = { items: [{ id: offeringA, offeringId: offeringA }, { id: extraOffering, offeringId: extraOffering }] };
      const imports = await Promise.all(Array.from({ length: 3 }, () => app.inject({ method: "POST", url: "/api/v1/me/favorites/import", headers: authA, payload })));
      expect(imports.reduce((sum, response) => sum + response.json().imported, 0)).toBe(2);
      expect((await pool.query("SELECT count(*)::int count FROM decision_events WHERE user_id=$1 AND type='favorited'", [userA])).rows[0].count).toBe(2);
      const first = (await app.inject({ url: "/api/v1/me/favorites?limit=1", headers: authA })).json();
      expect(first.items).toHaveLength(1);
      expect(first.nextCursor).toBeTypeOf("string");
      const second = (await app.inject({ url: `/api/v1/me/favorites?limit=1&cursor=${first.nextCursor}`, headers: authA })).json();
      expect(second.items).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      expect(new Set([...first.items, ...second.items].map(item => item.offeringId))).toEqual(new Set([offeringA, extraOffering]));
      expect((await app.inject({ url: `/api/v1/me/favorites?cursor=${first.nextCursor}`, headers: { "x-test-principal": "user-b" } })).statusCode).toBe(400);
    } finally {
      await pool.query("DELETE FROM favorites WHERE offering_id=$1", [extraOffering]);
      await pool.query("DELETE FROM offerings WHERE id=$1", [extraOffering]);
      await pool.query("DELETE FROM dishes WHERE id=$1", [extraDish]);
    }
  });

  it("never falls back from favorites and respects exclusions and disabled catalog entries", async () => {
    const draw = async (excludedDishIds: string[] = [], excludedStallIds: string[] = []) => {
      const session = await app.inject({ method: "POST", url: "/api/v1/decision-sessions", headers: command(), payload: { campusId: campusA, filters: { scope: "favorites", canteenId: canteenA, stallId: stallA }, excludedDishIds, excludedStallIds } });
      expect(session.statusCode).toBe(201);
      return app.inject({ method: "POST", url: `/api/v1/decision-sessions/${session.json().id}/draws`, headers: command({ "if-match": session.headers.etag as string }), payload: {} });
    };
    expect((await draw()).statusCode).toBe(409);
    await app.inject({ method: "PUT", url: `/api/v1/me/favorites/${offeringA}`, headers: authA });
    expect((await draw()).json().candidateSnapshot.id).toBe(offeringA);
    expect((await draw([dishA])).statusCode).toBe(409);
    expect((await draw([], [stallA])).statusCode).toBe(409);
    await pool.query("UPDATE offerings SET enabled=false WHERE id=$1", [offeringA]);
    try { expect((await draw()).statusCode).toBe(409); }
    finally { await pool.query("UPDATE offerings SET enabled=true WHERE id=$1", [offeringA]); }
    await pool.query("UPDATE offerings SET archived_at=now() WHERE id=$1", [offeringA]);
    try { expect((await draw()).statusCode).toBe(409); }
    finally { await pool.query("UPDATE offerings SET archived_at=NULL WHERE id=$1", [offeringA]); }
    await pool.query("INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES($1,(now() AT TIME ZONE 'Asia/Shanghai')::date,0,1440,'closed')", [offeringA]);
    try { expect((await draw()).statusCode).toBe(409); }
    finally { await pool.query("DELETE FROM availability_exceptions WHERE offering_id=$1", [offeringA]); }
  });

  it("draws and saves unknown availability, rechecking closures on reroll and acceptance", async () => {
    await pool.query("UPDATE offering_schedules SET effective_from=(now() AT TIME ZONE 'Asia/Shanghai')::date+1 WHERE offering_id=$1", [offeringA]);
    try {
      const session = await app.inject({ method: "POST", url: "/api/v1/decision-sessions", headers: command(), payload: { campusId: campusA } });
      const base = `/api/v1/decision-sessions/${session.json().id}`;
      const draw = (etag: string) => app.inject({ method: "POST", url: `${base}/draws`, headers: command({ "if-match": etag }) });
      expect((await draw(session.headers.etag!)).statusCode).toBe(409);
      await pool.query("DELETE FROM offering_schedules WHERE offering_id=$1", [offeringA]);
      const first = await draw(session.headers.etag!);
      expect(first.statusCode).toBe(201);
      expect(first.json().candidateSnapshot).toMatchObject({ id: offeringA, availability: "unknown" });
      const reroll = await draw(first.headers.etag!);
      expect(reroll.statusCode).toBe(201);
      expect(reroll.json().candidateSnapshot).toEqual(first.json().candidateSnapshot);
      expect(reroll.json().drawId).not.toBe(first.json().drawId);
      const accept = () => app.inject({ method: "POST", url: `${base}/acceptance`, headers: command({ "if-match": reroll.headers.etag! }), payload: { drawId: reroll.json().drawId } });
      await pool.query("INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES($1,(now() AT TIME ZONE 'Asia/Shanghai')::date,0,1440,'closed')", [offeringA]);
      expect((await draw(reroll.headers.etag!)).statusCode).toBe(409);
      const blocked = await accept();
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().code).toBe("offering_unavailable");
      await pool.query("DELETE FROM availability_exceptions WHERE offering_id=$1", [offeringA]);
      const accepted = await accept();
      expect(accepted.statusCode).toBe(201);
      const saved = await app.inject({ url: `/api/v1/decision-acceptances/${accepted.json().acceptanceId}`, headers: authA });
      expect(saved.json().snapshot).toEqual(reroll.json().candidateSnapshot);
      const live = await app.inject({ url: `/api/v1/offerings?campusId=${campusA}&available=true` });
      expect(live.json().items).toEqual([]);
      const listing = await app.inject({ url: `/api/v1/offerings?campusId=${campusA}&available=false` });
      expect(listing.json().items.find((item: any) => item.id === offeringA).availability).toBe("unknown");

      const foreign = { "x-test-principal": "user-b" };
      const foreignSession = await app.inject({ method: "POST", url: "/api/v1/decision-sessions", headers: command(foreign), payload: {} });
      expect(foreignSession.statusCode).toBe(201);
      const foreignDraw = await app.inject({ method: "POST", url: `/api/v1/decision-sessions/${foreignSession.json().id}/draws`, headers: command({ ...foreign, "if-match": foreignSession.headers.etag! }) });
      expect(foreignDraw.statusCode).toBe(409);
    } finally {
      await pool.query("DELETE FROM availability_exceptions WHERE offering_id=$1", [offeringA]);
      await pool.query("DELETE FROM offering_schedules WHERE offering_id=$1", [offeringA]);
      await pool.query("INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight) SELECT $1,day,0,1440,false FROM generate_series(0,6) day", [offeringA]);
    }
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

  it("returns only aggregate public metrics and owner-scoped personal meal data", async () => {
    const secondUser = randomUUID();
    await pool.query('INSERT INTO users(id,school_id,nickname) VALUES($1,$2,$3)', [secondUser, schoolA, '另一个测试用户']);
    await pool.query("INSERT INTO ratings(school_id,user_id,offering_id,score,status) VALUES($1,$2,$3,5,'active'),($1,$4,$3,1,'active')", [schoolA, userA, offeringA, secondUser]);
    const snapshot = JSON.stringify({ schemaVersion: 1, schoolId: schoolA, offering: null, label: '测试菜', price: null, currency: 'CNY', priceSource: 'user-entered', timezone: 'Asia/Shanghai', localDate: '2026-10-10' });
    await pool.query("INSERT INTO meal_logs(school_id,user_id,offering_id,source,snapshot,occurred_at) VALUES($1,$2,$3,'manual',$4,now()-interval '1 day'),($1,$2,$3,'manual',$4,now()-interval '2 days')", [schoolA, userA, offeringA, snapshot]);
    const publicResponse = await app.inject({ url: `/api/v1/offerings/${offeringA}` });
    expect(publicResponse.statusCode).toBe(200);
    expect(publicResponse.json().ratingSummary).toEqual({ average: 3, count: 2, distribution: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 1 } });
    expect(publicResponse.json().mealsLast30Days).toBe(2);
    expect(JSON.stringify(publicResponse.json())).not.toContain(userA);
    const personal = await app.inject({ url: `/api/v1/offerings/${offeringA}/me`, headers: authA });
    expect(personal.json()).toEqual({ mealCount: 2, lastMealAt: expect.any(String), rating: { score: 5, status: 'active' } });
    expect((await app.inject({ url: `/api/v1/offerings/${offeringA}/me` })).statusCode).toBe(401);
    expect((await app.inject({ url: `/api/v1/offerings/${offeringA}/me`, headers: { 'x-test-principal': 'user-b' } })).statusCode).toBe(404);
    await pool.query('DELETE FROM ratings WHERE user_id=$1', [secondUser]);
    await pool.query('DELETE FROM users WHERE id=$1', [secondUser]);
  });

  it("generates unique OpenAPI 3.1 operations with session security and problem responses", async () => {
    const spec = buildOpenApi(app) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/bootstrap"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/offerings/{offeringId}"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/media/{mediaId}"].get.security).toBeUndefined();
    expect(spec.paths["/api/v1/media/{mediaId}"].get.responses["200"].content["image/webp"]).toBeDefined();
    expect(spec.paths["/api/v1/admin/catalog/{resource}/{id}/media"].post.security).toEqual([{ adminSessionCookie: [] }, { secureAdminSessionCookie: [] }]);
    expect(spec.components.securitySchemes.secureAdminSessionCookie.name).toBe("__Secure-eat-admin.session_token");
    expect(spec.paths["/api/v1/decision-sessions"].post.security).toEqual([{ sessionCookie: [] }, { secureSessionCookie: [] }]);
    expect(spec.components.securitySchemes.sessionCookie).toMatchObject({ type: "apiKey", in: "cookie" });
    expect(spec.paths["/api/v1/me"].get.responses["401"].content["application/problem+json"]).toBeDefined();
    expect(spec.paths["/api/v1/decision-sessions/{id}"].get.responses["200"].headers.ETag.schema.type).toBe("string");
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
    expect(spec.paths["/api/v1/me"].get.security).toEqual([{ sessionCookie: [] }, { secureSessionCookie: [] }]);
  });

  it("keeps the raw OpenAPI route disabled in production unless explicitly enabled", async () => {
    const nodeEnv = process.env.NODE_ENV;
    const docsEnabled = process.env.API_DOCS_ENABLED;
    process.env.NODE_ENV = "production";
    delete process.env.API_DOCS_ENABLED;
    const productionApp = createApp({ pool, authConfig: null });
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

  it("rejects cloud mutations without principal", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      payload: { campusId: campusA },
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
  });

  it("runs session, draw, acceptance, meal log, and history", async () => {
    const session = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: command(),
      payload: { campusId: campusA },
    });
    expect(session.statusCode).toBe(201);
    const sessionId = session.json().id as string;
    const draw = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${sessionId}/draws`,
      headers: command({ "if-match": session.headers.etag! }),
    });
    expect(draw.statusCode).toBe(201);
    expect(draw.json().candidateSnapshot.id).toBe(offeringA);
    const acceptance = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${sessionId}/acceptance`,
      headers: command({ "if-match": draw.headers.etag! }),
      payload: { drawId: draw.json().drawId },
    });
    expect(acceptance.statusCode).toBe(201);
    const meal = await app.inject({
      method: "POST",
      url: "/api/v1/meal-logs",
      headers: command(),
      payload: {
        source: "acceptance",
        acceptanceId: acceptance.json().acceptanceId,
        occurredAt: new Date().toISOString(),
      },
    });
    expect(meal.statusCode).toBe(201);
    expect(meal.json().snapshot.price).toBe("8.50");
    const history = await app.inject({
      method: "GET",
      url: "/api/v1/meal-logs",
      headers: authA,
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().items).toHaveLength(1);
  });
  it("keeps variable pricing semantics in decisions and acceptance-linked MealLogs", async () => {
    await pool.query("UPDATE offerings SET pricing_mode='variable' WHERE id=$1", [offeringA]);
    await pool.query("UPDATE price_history SET valid_until=now() WHERE offering_id=$1 AND valid_until IS NULL", [offeringA]);
    try {
      const session = await app.inject({ method: "POST", url: "/api/v1/decision-sessions", headers: command(), payload: { campusId: campusA } });
      const draw = await app.inject({ method: "POST", url: `/api/v1/decision-sessions/${session.json().id}/draws`, headers: command({ "if-match": session.headers.etag! }) });
      expect(draw.json().candidateSnapshot).toMatchObject({ id: offeringA, pricingMode: "variable", price: null });
      const acceptance = await app.inject({ method: "POST", url: `/api/v1/decision-sessions/${session.json().id}/acceptance`, headers: command({ "if-match": draw.headers.etag! }), payload: { drawId: draw.json().drawId } });
      expect(acceptance.json().snapshot).toMatchObject({ pricingMode: "variable", price: null });
      const meal = await app.inject({ method: "POST", url: "/api/v1/meal-logs", headers: command(), payload: { source: "acceptance", acceptanceId: acceptance.json().acceptanceId, occurredAt: new Date().toISOString() } });
      expect(meal.json().snapshot).toMatchObject({ price: null, offering: { pricingMode: "variable" } });
    } finally {
      await pool.query("UPDATE offerings SET pricing_mode='fixed' WHERE id=$1", [offeringA]);
      await pool.query("UPDATE price_history SET valid_until=NULL WHERE offering_id=$1", [offeringA]);
    }
  });

  it("replays idempotent mutations without duplicating business rows or events", async () => {
    const sessionHeaders = { ...authA, "idempotency-key": "session-key-1" };
    const firstSession = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: sessionHeaders,
      payload: { campusId: campusA },
    });
    const replayedSession = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: sessionHeaders,
      payload: { campusId: campusA },
    });
    expect(firstSession.statusCode).toBe(201);
    expect(replayedSession.statusCode).toBe(201);
    expect(replayedSession.json().id).toBe(firstSession.json().id);
    const sessionId = firstSession.json().id as string;
    const drawHeaders = {
      ...authA,
      "idempotency-key": "draw-key-1",
      "if-match": firstSession.headers.etag!,
    };
    const firstDraw = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${sessionId}/draws`,
      headers: drawHeaders,
    });
    const replayedDraw = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${sessionId}/draws`,
      headers: drawHeaders,
    });
    expect(firstDraw.statusCode).toBe(201);
    expect(replayedDraw.json().drawId).toBe(firstDraw.json().drawId);
    const counts = await pool.query(
      "SELECT type, count(*)::int AS count FROM decision_events WHERE session_id=$1 GROUP BY type ORDER BY type",
      [sessionId],
    );
    expect(counts.rows).toEqual([
      { type: "candidate_drawn", count: 1 },
      { type: "session_started", count: 1 },
    ]);
    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: sessionHeaders,
      payload: { campusId: campusB },
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json().code).toBe("idempotency_key_reused");
  });

  it("keeps school boundaries and one rating per user/offering", async () => {
    const foreign = await app.inject({
      method: "PUT",
      url: `/api/v1/ratings/${offeringA}`,
      headers: {
        "x-test-principal": "user-b",
        "idempotency-key": "foreign-rating",
        "if-none-match": "*",
      },
      payload: { score: 5 },
    });
    expect(foreign.statusCode).toBe(404);
    const created = await app.inject({
      method: "PUT",
      url: `/api/v1/ratings/${offeringA}`,
      headers: command({ "if-none-match": "*" }),
      payload: { score: 4, comment: "不错" },
    });
    expect(created.statusCode).toBe(201);
    const updated = await app.inject({
      method: "PUT",
      url: `/api/v1/ratings/${offeringA}`,
      headers: command({ "if-match": created.headers.etag! }),
      payload: { score: 5 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().revision).toBe(2);
    const revoked = await app.inject({
      method: "DELETE",
      url: `/api/v1/ratings/${offeringA}`,
      headers: command({ "if-match": updated.headers.etag! }),
    });
    expect(revoked.statusCode).toBe(204);
    const current = await app.inject({
      method: "GET",
      url: `/api/v1/ratings/${offeringA}/me`,
      headers: authA,
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().status).toBe("revoked");
  });
  async function flow() {
    const session = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: command(),
      payload: { campusId: campusA },
    });
    const draw = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${session.json().id}/draws`,
      headers: command({ "if-match": session.headers.etag! }),
    });
    const accept = await app.inject({
      method: "POST",
      url: `/api/v1/decision-sessions/${session.json().id}/acceptance`,
      headers: command({ "if-match": draw.headers.etag! }),
      payload: { drawId: draw.json().drawId },
    });
    expect(accept.statusCode).toBe(201);
    return { session, draw, accept };
  }
  it("requires keys and strong revisions, replays concurrent commands exactly", async () => {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/decision-sessions",
          headers: authA,
          payload: {},
        })
      ).statusCode,
    ).toBe(422);
    const headers = command();
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () =>
        app.inject({
          method: "POST",
          url: "/api/v1/decision-sessions",
          headers,
          payload: { campusId: campusA, filters: { canteenId: canteenA } },
        }),
      ),
    );
    expect(attempts.map((r) => r.statusCode)).toEqual(Array(6).fill(201));
    expect(new Set(attempts.map((r) => r.json().id)).size).toBe(1);
    const reordered = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers,
      payload: { filters: { canteenId: canteenA }, campusId: campusA },
    });
    expect(reordered.json()).toEqual(attempts[0]!.json());
    expect(reordered.headers.etag).toBe('"1"');
    const url = `/api/v1/decision-sessions/${attempts[0]!.json().id}/draws`;
    expect(
      (await app.inject({ method: "POST", url, headers: command() }))
        .statusCode,
    ).toBe(428);
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers: command({ "if-match": "1" }),
        })
      ).statusCode,
    ).toBe(412);
    const draws = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: "POST",
          url,
          headers: command({ "if-match": '"1"' }),
        }),
      ),
    );
    expect(draws.map((r) => r.statusCode).sort()).toEqual([201, 412]);
  });
  it("serializes acceptance and meal retry, records atomic lifecycle events", async () => {
    const session = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: command(),
      payload: { campusId: campusA },
    });
    const url = `/api/v1/decision-sessions/${session.json().id}`;
    const draw = await app.inject({
      method: "POST",
      url: url + "/draws",
      headers: command({ "if-match": session.headers.etag! }),
    });
    const acceptRequest = {
      method: "POST" as const,
      url: url + "/acceptance",
      headers: command({ "if-match": draw.headers.etag! }),
      payload: { drawId: draw.json().drawId },
    };
    const accepts = await Promise.all([
      app.inject(acceptRequest),
      app.inject(acceptRequest),
    ]);
    expect(accepts[0]!.json()).toEqual(accepts[1]!.json());
    expect(accepts[0]!.headers.etag).toBe('"3"');
    const reroll = await app.inject({
      method: "POST",
      url: url + "/draws",
      headers: command({ "if-match": accepts[0]!.headers.etag! }),
    });
    expect(reroll.statusCode).toBe(201);
    const stillActive = await app.inject({
      method: "GET",
      url: `/api/v1/decision-acceptances/${accepts[0]!.json().acceptanceId}`,
      headers: authA,
    });
    expect(stillActive.json().status).toBe("active");
    const mealRequest = {
      method: "POST" as const,
      url: "/api/v1/meal-logs",
      headers: command(),
      payload: {
        source: "acceptance",
        acceptanceId: accepts[0]!.json().acceptanceId,
        occurredAt: new Date().toISOString(),
      },
    };
    const meals = await Promise.all([
      app.inject(mealRequest),
      app.inject(mealRequest),
    ]);
    expect(meals[0]!.statusCode).toBe(201);
    expect(meals[0]!.json()).toEqual(meals[1]!.json());
    expect(meals[0]!.json().snapshot.priceSource).toBe("historical");
    expect(
      (await app.inject({ ...mealRequest, headers: command() })).statusCode,
    ).toBe(409);
    const closed = await app.inject({ method: "GET", url, headers: authA });
    expect(closed.json().status).toBe("closed");
    expect(
      (
        await app.inject({
          method: "POST",
          url: url + "/draws",
          headers: command({ "if-match": closed.headers.etag! }),
        })
      ).statusCode,
    ).toBe(409);
    const events = await pool.query(
      "SELECT type,count(*)::int AS count FROM decision_events WHERE session_id=$1 GROUP BY type",
      [session.json().id],
    );
    expect(
      Object.fromEntries(events.rows.map((r) => [r.type, r.count])),
    ).toEqual({
      session_started: 1,
      candidate_drawn: 2,
      rerolled: 1,
      accepted: 1,
      meal_logged: 1,
    });
  });
  it("rejects foreign targets and revalidates disabled offerings at acceptance", async () => {
    const foreign = await app.inject({
      method: "POST",
      url: "/api/v1/decision-sessions",
      headers: command(),
      payload: { campusId: campusB },
    });
    expect(foreign.statusCode).toBe(404);
    const { session, draw } = await flow();
    const url = `/api/v1/decision-sessions/${session.json().id}`;
    const foreignRead = await app.inject({
      method: "GET",
      url,
      headers: { "x-test-principal": "user-b" },
    });
    expect(foreignRead.statusCode).toBe(404);
    const latest = await app.inject({ method: "GET", url, headers: authA });
    await pool.query("UPDATE offerings SET enabled=false WHERE id=$1", [
      offeringA,
    ]);
    try {
      expect(
        (
          await app.inject({
            method: "POST",
            url: url + "/acceptance",
            headers: command({ "if-match": latest.headers.etag! }),
            payload: { drawId: draw.json().drawId },
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      await pool.query("UPDATE offerings SET enabled=true WHERE id=$1", [
        offeringA,
      ]);
    }
  });
  it("enforces rating create/update conditions and retry-safe restore events", async () => {
    const url = `/api/v1/ratings/${offeringA}`;
    expect(
      (
        await app.inject({
          method: "PUT",
          url,
          headers: command(),
          payload: { score: 3 },
        })
      ).statusCode,
    ).toBe(428);
    const creates = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: "PUT",
          url,
          headers: command({ "if-none-match": "*" }),
          payload: { score: 3 },
        }),
      ),
    );
    expect(creates.map((r) => r.statusCode).sort()).toEqual([201, 412]);
    const created = creates.find((r) => r.statusCode === 201)!;
    expect(
      (
        await app.inject({
          method: "PUT",
          url,
          headers: command(),
          payload: { score: 4 },
        })
      ).statusCode,
    ).toBe(428);
    const request = {
      method: "PUT" as const,
      url,
      headers: command({ "if-match": created.headers.etag! }),
      payload: { score: 4 },
    };
    const updates = await Promise.all([
      app.inject(request),
      app.inject(request),
    ]);
    expect(updates[0]!.json()).toEqual(updates[1]!.json());
    expect(updates[0]!.json().revision).toBe(2);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url,
          headers: command({ "if-match": created.headers.etag! }),
        })
      ).statusCode,
    ).toBe(412);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url,
          headers: command({ "if-match": updates[0]!.headers.etag! }),
        })
      ).statusCode,
    ).toBe(204);
    const revoked = await app.inject({
      method: "GET",
      url: url + "/me",
      headers: authA,
    });
    expect(revoked.headers.etag).toBe('"3"');
    const restored = await app.inject({
      method: "PUT",
      url,
      headers: command({ "if-match": revoked.headers.etag! }),
      payload: { score: 5 },
    });
    expect(restored.json().revision).toBe(4);
    const events = await pool.query(
      "SELECT payload->>'transition' AS transition FROM decision_events WHERE type='rating_updated' ORDER BY received_at DESC LIMIT 1",
    );
    expect(events.rows[0].transition).toBe("restored");
  });
  it("keeps meal history pages stable and rejects cross-owner cursors", async () => {
    for (let i = 0; i < 3; i++)
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/meal-logs",
            headers: command(),
            payload: {
              source: "manual",
              label: `记录${i}`,
              occurredAt: "2026-10-09T04:00:00Z",
            },
          })
        ).statusCode,
      ).toBe(201);
    const first = await app.inject({
      method: "GET",
      url: "/api/v1/meal-logs?limit=2",
      headers: authA,
    });
    const second = await app.inject({
      method: "GET",
      url: "/api/v1/meal-logs?limit=2&cursor=" + first.json().nextCursor,
      headers: authA,
    });
    expect(second.json().items).toHaveLength(1);
    expect(second.json().nextCursor).toBeNull();
    expect(
      new Set(
        [...first.json().items, ...second.json().items].map((r: any) => r.id),
      ).size,
    ).toBe(3);
    const foreign = await app.inject({
      method: "GET",
      url: "/api/v1/meal-logs?cursor=" + first.json().nextCursor,
      headers: { "x-test-principal": "user-b" },
    });
    expect(foreign.statusCode).toBe(400);
  });
  it("rejects a future manual meal without creating a log", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/meal-logs",
      headers: command(),
      payload: { source: "manual", label: "未来的午餐", occurredAt: "2099-01-01T04:00:00.000Z" },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().detail).toContain("不能晚于现在");
    const history = await app.inject({ url: "/api/v1/meal-logs?limit=100", headers: authA });
    expect(history.json().items.some((item: any) => item.snapshot.label === "未来的午餐")).toBe(false);
  });
  it("corrects only an owned manual meal and deletes its personal snapshots atomically", async () => {
    const created = await app.inject({method:"POST",url:"/api/v1/meal-logs",headers:command(),payload:{source:"manual",offeringId:offeringA,occurredAt:new Date().toISOString()}});
    expect(created.statusCode).toBe(201);expect(created.json().revision).toBe(1);
    const id=created.json().id as string;
    const changed=await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${id}`,headers:{...authA,"if-match":created.headers.etag!},payload:{occurredAt:"2001-01-01T04:00:00.000Z"}});
    expect(changed.statusCode).toBe(200);expect(changed.json()).toMatchObject({source:"manual",revision:2,occurredAt:"2001-01-01T04:00:00.000Z",snapshot:{price:null,priceSource:"historical",localDate:"2001-01-01"}});
    expect((await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${id}`,headers:{...authA,"if-match":created.headers.etag!},payload:{occurredAt:"2001-01-02T04:00:00.000Z"}})).statusCode).toBe(412);
    expect((await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${id}`,headers:{...authA,"if-match":changed.headers.etag!},payload:{offeringId:offeringA}})).statusCode).toBe(200);
    const deletionTarget=await app.inject({method:"POST",url:"/api/v1/meal-logs",headers:command(),payload:{source:"manual",offeringId:offeringA,occurredAt:new Date().toISOString()}});
    expect((await app.inject({url:`/api/v1/offerings/${offeringA}`})).json().mealsLast30Days).toBe(1);
    expect((await app.inject({method:"DELETE",url:`/api/v1/meal-logs/${deletionTarget.json().id}`,headers:{...authA,"if-match":deletionTarget.headers.etag!}})).statusCode).toBe(204);
    expect((await app.inject({url:`/api/v1/meal-logs/${deletionTarget.json().id}`,headers:authA})).statusCode).toBe(404);
    expect((await app.inject({url:`/api/v1/offerings/${offeringA}`})).json().mealsLast30Days).toBe(0);
    const current=await app.inject({url:`/api/v1/meal-logs/${id}`,headers:authA});
    expect((await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${id}`,headers:{...{"x-test-principal":"user-b"},"if-match":current.headers.etag!},payload:{occurredAt:"2001-01-03T04:00:00.000Z"}})).statusCode).toBe(404);
    expect((await app.inject({method:"DELETE",url:`/api/v1/meal-logs/${id}`,headers:{...{"x-test-principal":"user-b"},"if-match":current.headers.etag!}})).statusCode).toBe(204);
    expect((await app.inject({url:`/api/v1/meal-logs/${id}`,headers:authA})).statusCode).toBe(200);
    expect((await app.inject({method:"DELETE",url:`/api/v1/meal-logs/${id}`,headers:{...authA,"if-match":current.headers.etag!}})).statusCode).toBe(204);
    expect((await app.inject({url:`/api/v1/meal-logs/${id}`,headers:authA})).statusCode).toBe(404);
    expect((await pool.query("SELECT count(*)::int AS n FROM decision_events WHERE operation_id=$1 AND type='meal_logged'",[id])).rows[0].n).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS n FROM command_receipts WHERE operation='meal.create' AND response->>'id'=$1",[id])).rows[0].n).toBe(0);
  });
  it("allows time correction but not Offering replacement for an accepted meal", async()=>{
    const session=await app.inject({method:"POST",url:"/api/v1/decision-sessions",headers:command(),payload:{campusId:campusA}});
    const draw=await app.inject({method:"POST",url:`/api/v1/decision-sessions/${session.json().id}/draws`,headers:command({"if-match":session.headers.etag!})});
    const accepted=await app.inject({method:"POST",url:`/api/v1/decision-sessions/${session.json().id}/acceptance`,headers:command({"if-match":draw.headers.etag!}),payload:{drawId:draw.json().drawId}});
    const meal=await app.inject({method:"POST",url:"/api/v1/meal-logs",headers:command(),payload:{source:"acceptance",acceptanceId:accepted.json().acceptanceId,occurredAt:new Date().toISOString()}});
    expect(meal.statusCode).toBe(201);
    expect((await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${meal.json().id}`,headers:{...authA,"if-match":meal.headers.etag!},payload:{offeringId:offeringA}})).statusCode).toBe(422);
    const corrected=await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${meal.json().id}`,headers:{...authA,"if-match":meal.headers.etag!},payload:{occurredAt:"2026-10-09T04:00:00.000Z"}});
    expect(corrected.statusCode).toBe(200);expect(corrected.json().acceptanceId).toBe(accepted.json().acceptanceId);
    expect((await pool.query("SELECT status FROM decision_acceptances WHERE id=$1",[accepted.json().acceptanceId])).rows[0].status).toBe("fulfilled");
    expect((await app.inject({method:"DELETE",url:`/api/v1/meal-logs/${meal.json().id}`,headers:{...authA,"if-match":corrected.headers.etag!}})).statusCode).toBe(204);
    expect((await pool.query("SELECT status FROM decision_acceptances WHERE id=$1",[accepted.json().acceptanceId])).rows[0].status).toBe("fulfilled");
  });
  it("replaces a manual meal snapshot and re-resolves price at the corrected time", async()=>{
    const dish="00000000-0000-4000-8000-000000000052",offering="00000000-0000-4000-8000-000000000062";
    await pool.query("INSERT INTO dishes(id,school_id,name,canonical_key) VALUES($1,$2,'牛肉面更正项','correction-target')",[dish,schoolA]);
    await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)",[offering,schoolA,dish,stallA]);
    try {
      await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) VALUES($1,4.25,'CNY','2000-01-01T00:00:00Z','2010-01-01T00:00:00Z')",[offering]);
      const meal=await app.inject({method:"POST",url:"/api/v1/meal-logs",headers:command(),payload:{source:"manual",label:"误记的文字",occurredAt:new Date().toISOString()}});
      const corrected=await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${meal.json().id}`,headers:{...authA,"if-match":meal.headers.etag!},payload:{offeringId:offering,occurredAt:"2005-01-01T04:00:00.000Z"}});
      expect(corrected.statusCode).toBe(200);expect(corrected.json().snapshot).toMatchObject({label:"牛肉面更正项",price:"4.25",priceSource:"historical",offering:{id:offering,dishName:"牛肉面更正项"}});
      const noKnownPrice=await app.inject({method:"PATCH",url:`/api/v1/meal-logs/${meal.json().id}`,headers:{...authA,"if-match":corrected.headers.etag!},payload:{occurredAt:"1999-01-01T04:00:00.000Z"}});
      expect(noKnownPrice.json().snapshot.price).toBeNull();
    } finally {
      await pool.query("UPDATE offerings SET archived_at=now() WHERE id=$1", [offering]);
    }
  });
  it("rolls back business rows and receipts when required event insertion fails", async () => {
    await pool.query(
      "CREATE FUNCTION fail_required_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test event failure'; END $$; CREATE TRIGGER fail_required_event BEFORE INSERT ON decision_events FOR EACH ROW EXECUTE FUNCTION fail_required_event();",
    );
    try {
      const result = await app.inject({
        method: "POST",
        url: "/api/v1/decision-sessions",
        headers: command(),
        payload: {},
      });
      expect(result.statusCode).toBe(500);
      expect(result.json().detail).toBe("请求失败，请稍后重试");
      expect(
        (
          await pool.query(
            "SELECT count(*)::int AS count FROM decision_sessions",
          )
        ).rows[0].count,
      ).toBe(0);
      expect(
        (
          await pool.query(
            "SELECT count(*)::int AS count FROM command_receipts",
          )
        ).rows[0].count,
      ).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER fail_required_event ON decision_events; DROP FUNCTION fail_required_event();",
      );
    }
  });
  it("supersedes acceptance, supports terminal cancellation and replay", async () => {
    const { session, accept } = await flow();
    const url = `/api/v1/decision-sessions/${session.json().id}`;
    const reroll = await app.inject({
      method: "POST",
      url: url + "/draws",
      headers: command({ "if-match": accept.headers.etag! }),
    });
    const next = await app.inject({
      method: "POST",
      url: url + "/acceptance",
      headers: command({ "if-match": reroll.headers.etag! }),
      payload: { drawId: reroll.json().drawId },
    });
    expect(next.statusCode).toBe(201);
    const prior = await app.inject({
      method: "GET",
      url: `/api/v1/decision-acceptances/${accept.json().acceptanceId}`,
      headers: authA,
    });
    expect(prior.json().status).toBe("superseded");
    const latest = await app.inject({
      method: "GET",
      url: `/api/v1/decision-acceptances/${next.json().acceptanceId}`,
      headers: authA,
    });
    const cancel = {
      method: "POST" as const,
      url: `/api/v1/decision-acceptances/${next.json().acceptanceId}/cancel`,
      headers: command({ "if-match": latest.headers.etag! }),
      payload: {},
    };
    const cancelled = await app.inject(cancel);
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().status).toBe("cancelled");
    expect((await app.inject(cancel)).json()).toEqual(cancelled.json());
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/meal-logs",
          headers: command(),
          payload: {
            source: "acceptance",
            acceptanceId: next.json().acceptanceId,
            occurredAt: new Date().toISOString(),
          },
        })
      ).statusCode,
    ).toBe(409);
  });
  it("preserves sub-millisecond timestamp ordering in history cursor", async () => {
    for (const fraction of ["123456", "123200", "123000"])
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/meal-logs",
            headers: command(),
            payload: {
              source: "manual",
              label: fraction,
              occurredAt: `2026-10-09T04:00:00.${fraction}Z`,
            },
          })
        ).statusCode,
      ).toBe(201);
    const labels: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 3; i++) {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/meal-logs?limit=1" + (cursor ? "&cursor=" + cursor : ""),
        headers: authA,
      });
      expect(response.json().items).toHaveLength(1);
      labels.push(response.json().items[0].snapshot.label);
      cursor = response.json().nextCursor;
    }
    expect(labels).toEqual(["123456", "123200", "123000"]);
    expect(cursor).toBeNull();
  });
  it("rejects malformed cursor timestamps before PostgreSQL casts", async () => {
    const scope = JSON.stringify(["meals", schoolA, userA]);
    for (const occurredAt of ["1", "2026-02-31T04:00:00.123456Z"]) {
      const cursor = Buffer.from(
        JSON.stringify({
          version: 1,
          scope,
          position: { id: offeringA, occurredAt },
        }),
      ).toString("base64url");
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/meal-logs?cursor=" + cursor,
        headers: authA,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe("invalid_cursor");
    }
  });
  it("keeps recently eaten dish eligible with soft weighting", async () => {
    const { accept } = await flow();
    const meal = await app.inject({
      method: "POST",
      url: "/api/v1/meal-logs",
      headers: command(),
      payload: {
        source: "acceptance",
        acceptanceId: accept.json().acceptanceId,
        occurredAt: new Date().toISOString(),
      },
    });
    expect(meal.statusCode).toBe(201);
    const next = await flow();
    expect(next.draw.json().candidateSnapshot.dishId).toBe(dishA);
  });
  it("publishes required mutation command headers in generated OpenAPI", async () => {
    const response = await app.inject({ method: "GET", url: "/openapi.json" });
    expect(response.statusCode).toBe(200);
    const paths = response.json().paths;
    const commands = [
      ["/api/v1/decision-sessions", "post"],
      ["/api/v1/decision-sessions/{id}/draws", "post"],
      ["/api/v1/decision-sessions/{id}/acceptance", "post"],
      ["/api/v1/decision-acceptances/{id}/cancel", "post"],
      ["/api/v1/meal-logs", "post"],
      ["/api/v1/ratings/{offeringId}", "put"],
      ["/api/v1/ratings/{offeringId}", "delete"],
    ];
    for (const [path, method] of commands) {
      expect(paths[path][method].parameters).toContainEqual(
        expect.objectContaining({ in: "header", name: "idempotency-key", required: true }),
      );
    }
    expect(paths["/api/v1/me/favorites"].get.security).toEqual([{ sessionCookie: [] }, { secureSessionCookie: [] }]);
    expect(paths["/api/v1/offerings"].get.security).toBeUndefined();
    expect(paths["/api/v1/ratings/{offeringId}"].put.parameters).toContainEqual(
      expect.objectContaining({ in: "header", name: "if-none-match", required: false }),
    );
  });
});
