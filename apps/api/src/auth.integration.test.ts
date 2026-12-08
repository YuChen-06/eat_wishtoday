import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { verifyPassword } from "better-auth/crypto";
import pg from "pg";
import { createApp } from "./app.js";
import { adminIdentityEmail } from "./auth/admin-credentials.js";
import { henauLocalIdentityEmail } from "./auth/henau-provider.js";
import { authConfig } from "./auth/server.js";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required");
const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
const schoolA = randomUUID();
const schoolB = randomUUID();
const campusA = randomUUID();
const campusB = randomUUID();
const canteenA = randomUUID();
const floorA = randomUUID();
const stallA = randomUUID();
const dishA = randomUUID();
const offeringA = randomUUID();
const canteenB = randomUUID();
const floorB = randomUUID();
const stallB = randomUUID();
const dishB = randomUUID();
const offeringB = randomUUID();
const prefix = randomUUID();
const baseURL = "http://localhost:58366";
const henauSubject = `henau-${prefix}`;
const sessionEnv = { BETTER_AUTH_SECRET: "isolated-integration-session-secret-32-bytes", BETTER_AUTH_URL: baseURL, AUTH_TRUSTED_ORIGINS: baseURL };
const adminRenewalEnv = { HENAU_ADMIN_SIGN_IN: "true", HENAU_CLIENT_ID: "mock-client", HENAU_CLIENT_SECRET: "mock-secret" };
let app: ReturnType<typeof createApp>;
let legacyConfig: ReturnType<typeof authConfig>;

async function existingHenauUser(subject: string, admin: boolean) {
  const authUserId = randomUUID();
  const userId = randomUUID();
  await pool.query("INSERT INTO auth_user(id,name,email) VALUES($1,'HENAU Diner',$2)", [authUserId, henauLocalIdentityEmail(subject)]);
  await pool.query("INSERT INTO auth_account(id,account_id,provider_id,user_id) VALUES($1,$2,'henau',$3)", [randomUUID(), subject, authUserId]);
  await pool.query("INSERT INTO users(id,school_id,nickname,auth_user_id) VALUES($1,$2,'HENAU Diner',$3)", [userId, schoolA, authUserId]);
  if (admin) await pool.query("INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind) SELECT $1,id,$2,'school' FROM roles WHERE code='catalog_manager'", [userId, schoolA]);
  return userId;
}

async function request(path: string, body?: unknown, cookie?: string, origin = baseURL) {
  const response = await app.inject({
    method: body === undefined ? "GET" : "POST",
    url: path,
    headers: {
      origin,
      ...(origin === "https://attacker.invalid" ? { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
  return response;
}

function sessionCookie(response: { headers: Record<string, string | string[] | undefined> }) {
  const values = response.headers["set-cookie"];
  const cookies = Array.isArray(values) ? values : values ? [values] : [];
  const session = cookies.find((value) => /session_token=/.test(value));
  if (!session) throw new Error("Better Auth session cookie missing");
  return session.split(";", 1)[0]!;
}

function stateCookie(response: { headers: Record<string, string | string[] | undefined> }) {
  const values = response.headers["set-cookie"];
  const cookies = Array.isArray(values) ? values : values ? [values] : [];
  const state = cookies.find((value) => /(?:^|,\s*)[^=;,]*state=/.test(value));
  if (!state) throw new Error("Better Auth OAuth state cookie missing");
  return state.split(";")[0]!;
}

function mockHenauProvider(subject: string) {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/oauth2_server/open_access_token")) {
      return Response.json({ access_token: "mock-access-token", expires_in: 7200, henau_openid: subject, scope: "henauapi_login" });
    }
    if (url.endsWith("/oauth2_server/open_userinfo")) {
      return Response.json({ henau_openid: subject, user_name: "HENAU Diner", user_number: "20260001", user_section: "Food", user_status: 0 });
    }
    throw new Error(`Unexpected provider URL: ${url}`);
  });
}

async function henauFlow(instance: ReturnType<typeof createApp>, origin = baseURL) {
  const start = await instance.inject({
    method: "POST", url: "/api/auth/sign-in/social",
    headers: { origin, "content-type": "application/json" },
    payload: { provider: "henau", callbackURL: "/admin" },
  });
  expect(start.statusCode, start.body).toBe(200);
  const authorization = new URL(start.json().url);
  const state = authorization.searchParams.get("state");
  expect(state).toBeTruthy();
  const callback = await instance.inject({
    method: "GET", url: `/api/auth/callback/henau?code=single-use-code&state=${encodeURIComponent(state!)}`,
    headers: { cookie: stateCookie(start) },
  });
  expect([302, 303], callback.body).toContain(callback.statusCode);
  return { authorization, callback, start };
}

describe("HENAU school identity", () => {
  beforeAll(async () => {
    await pool.query("INSERT INTO schools(id,code,name,timezone) VALUES ($1,$2,'Auth School A','Asia/Shanghai'),($3,$4,'Auth School B','Asia/Shanghai')", [schoolA, `auth-a-${prefix}`, schoolB, `auth-b-${prefix}`]);
    await pool.query("INSERT INTO campuses(id,school_id,slug,name) VALUES ($1,$2,'main','Campus A'),($3,$4,'main','Campus B')", [campusA, schoolA, campusB, schoolB]);
    await pool.query("INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,'auth','Auth Canteen')", [canteenA, schoolA, campusA]);
    await pool.query("INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,'1F')", [floorA, schoolA, canteenA]);
    await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,'auth','Auth Stall')", [stallA, schoolA, floorA]);
    await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Auth Dish')", [dishA, schoolA]);
    await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)", [offeringA, schoolA, dishA, stallA]);
    await pool.query("INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,'auth','Other Canteen')", [canteenB, schoolB, campusB]);
    await pool.query("INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,'1F')", [floorB, schoolB, canteenB]);
    await pool.query("INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,'auth','Other Stall')", [stallB, schoolB, floorB]);
    await pool.query("INSERT INTO dishes(id,school_id,name) VALUES($1,$2,'Other Dish')", [dishB, schoolB]);
    await pool.query("INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)", [offeringB, schoolB, dishB, stallB]);
    await existingHenauUser(henauSubject, true);
    const config = authConfig({ ...sessionEnv, ...adminRenewalEnv });
    if (!config) throw new Error("HENAU-backed auth configuration is required for this suite");
    legacyConfig = config;
    app = createApp({ pool, authConfig: config, schoolId: schoolA });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("renews a linked admin session, scopes personal data to its school and strips HENAU tokens", async () => {
    mockHenauProvider(henauSubject);
    try {
      for (const callbackURL of ["https://evil.example/path", "https://unexpected.example/path", "//evil.example/path", "javascript:alert(1)", "%2f%2fevil.example/path"]) {
        const unsafe = await request("/api/auth/sign-in/social", { provider: "henau", callbackURL });
        expect(unsafe.statusCode).not.toBe(200);
        expect(String(unsafe.headers.location ?? unsafe.body)).not.toContain("evil.example");
      }
      const { authorization, callback } = await henauFlow(app);
      expect(authorization.origin + authorization.pathname).toBe("https://oauth.henau.edu.cn/oauth2_qr_connect/login");
      expect(Object.fromEntries(authorization.searchParams)).toMatchObject({
        client_id: "mock-client", redirect_uri: `${baseURL}/api/auth/callback/henau`, response_type: "code", scope: "henauapi_login",
      });
      expect(authorization.searchParams.has("code_challenge")).toBe(false);
      const destination = new URL(String(callback.headers.location), baseURL);
      expect(destination.origin + destination.pathname).toBe(`${baseURL}/admin`);
      const account = await pool.query("SELECT account_id,access_token,refresh_token,id_token FROM auth_account WHERE provider_id='henau' AND account_id=$1", [henauSubject]);
      expect(account.rowCount).toBe(1);
      expect(account.rows[0]).toMatchObject({ account_id: henauSubject, access_token: null, refresh_token: null, id_token: null });
      const user = await pool.query("SELECT id,email,email_verified FROM auth_user WHERE email LIKE 'henau-%@identity.invalid' AND id=(SELECT user_id FROM auth_account WHERE provider_id='henau' AND account_id=$1)", [henauSubject]);
      expect(user.rows[0].email_verified).toBe(false);
      expect(user.rows[0].email).not.toContain(henauSubject);
      const linkedProfile = await pool.query("SELECT school_id FROM users WHERE auth_user_id=$1", [user.rows[0].id]);
      expect(linkedProfile.rows[0]).toMatchObject({ school_id: schoolA });
      const cookieA = sessionCookie(callback);
      expect(String(callback.headers["set-cookie"])).toMatch(/HttpOnly/i);
      expect(String(callback.headers["set-cookie"])).toMatch(/SameSite=Lax/i);
      expect(String(callback.headers["set-cookie"])).not.toMatch(/; Secure/i);

      const me = await app.inject({ url: "/api/v1/me", headers: { cookie: cookieA } });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toMatchObject({ nickname: "HENAU Diner", schoolId: schoolA, defaultCampusId: null, schoolIdentityProvider: "henau", adminAccess: true });

      const ownRating = await app.inject({
        method: "PUT", url: "/api/v1/ratings/" + offeringA,
        headers: { cookie: cookieA, "content-type": "application/json", "idempotency-key": "auth-own-rating-1", "if-none-match": "*" },
        payload: { score: 5 },
      });
      expect(ownRating.statusCode).toBe(201);
      const crossSchoolRating = await app.inject({
        method: "PUT", url: "/api/v1/ratings/" + offeringB,
        headers: { cookie: cookieA, "content-type": "application/json", "idempotency-key": "auth-foreign-rating-1", "if-none-match": "*" },
        payload: { score: 1 },
      });
      expect(crossSchoolRating.statusCode).toBe(404);

      const favoriteUrl = `/api/v1/me/favorites/${offeringA}`;
      const favorite = await app.inject({ method: "PUT", url: favoriteUrl, headers: { cookie: cookieA } });
      expect(favorite.statusCode).toBe(200);
      const favoriteImport = () => app.inject({ method: "POST", url: "/api/v1/me/favorites/import", headers: { cookie: cookieA }, payload: { items: [{ id: offeringA, offeringId: offeringA }] } });
      expect((await favoriteImport()).json()).toEqual({ imported: 0, duplicates: 1 });
      const persistedFavorites = await app.inject({ url: "/api/v1/me/favorites", headers: { cookie: cookieA } });
      expect(persistedFavorites.json().items).toEqual([favorite.json()]);
      expect((await app.inject({ method: "PUT", url: `/api/v1/me/favorites/${offeringB}`, headers: { cookie: cookieA } })).statusCode).toBe(404);
      for (let attempt = 0; attempt < 2; attempt++) expect((await app.inject({ method: "DELETE", url: favoriteUrl, headers: { cookie: cookieA } })).statusCode).toBe(204);
      expect((await favoriteImport()).json()).toEqual({ imported: 1, duplicates: 0 });
      expect((await favoriteImport()).json()).toEqual({ imported: 0, duplicates: 1 });

      await pool.query("UPDATE offerings SET pricing_mode='variable' WHERE id=$1", [offeringA]);
      const localMeal = { id: randomUUID(), occurredAt: new Date().toISOString(), snapshot: {
        id: offeringA, schoolId: schoolA, dishId: dishA, dishName: "Auth Dish", stallId: stallA,
        stallName: "Auth Stall", campusId: campusA, campusName: "Campus A", canteenId: canteenA,
        canteenName: "Auth Canteen", floorId: floorA, floorLabel: "1F", pricingMode: "variable", price: null, currency: "CNY", availability: "unknown", imageUrl: "/api/v1/media/00000000-0000-4000-8000-000000000099",
      } };
      const importHistory = () => app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [localMeal] } });
      expect((await importHistory()).json()).toEqual({ imported: 1, duplicates: 0 });
      expect((await importHistory()).json()).toEqual({ imported: 0, duplicates: 1 });
      const cloudHistory = await app.inject({ url: "/api/v1/meal-logs", headers: { cookie: cookieA } });
      expect(cloudHistory.statusCode, cloudHistory.body).toBe(200);
      expect(cloudHistory.json().items).toMatchObject([{ source: "anonymous-import", snapshot: { priceSource: "anonymous-import", label: "Auth Dish", offering: { pricingMode: "variable", imageUrl: "/api/v1/media/00000000-0000-4000-8000-000000000099" } } }]);
      const badSchoolImport = await app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [{ ...localMeal, snapshot: { ...localMeal.snapshot, schoolId: schoolB } }] } });
      expect(badSchoolImport.statusCode).toBe(422);
      expect(badSchoolImport.headers["content-type"]).toContain("application/problem+json");
      expect(badSchoolImport.json()).toMatchObject({ status: 422, code: "invalid_import" });
      expect((await app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [{ ...localMeal, id: randomUUID(), snapshot: { ...localMeal.snapshot, dishId: randomUUID() } }] } })).statusCode).toBe(422);
      const tooLongLabel = await app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [{ ...localMeal, id: randomUUID(), snapshot: { ...localMeal.snapshot, dishName: "x".repeat(201) } }] } });
      expect(tooLongLabel.statusCode).toBe(422);
      expect(tooLongLabel.json().code).toBe("invalid_import");
      const badImage = await app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [{ ...localMeal, id: randomUUID(), snapshot: { ...localMeal.snapshot, imageUrl: "javascript:alert(1)" } }] } });
      expect(badImage.statusCode).toBe(422);
      expect(badImage.json().code).toBe("invalid_import");
      const backslashImage = await app.inject({ method: "POST", url: "/api/v1/meal-logs/import", headers: { cookie: cookieA, "content-type": "application/json" }, payload: { items: [{ ...localMeal, id: randomUUID(), snapshot: { ...localMeal.snapshot, imageUrl: "/\\attacker.invalid/pixel" } }] } });
      expect(backslashImage.statusCode).toBe(422);
      expect(backslashImage.json().code).toBe("invalid_import");
      const rejectedOrigin = await request("/api/auth/sign-out", {}, cookieA, "https://attacker.invalid");
      expect(rejectedOrigin.statusCode).toBe(403);
      expect((await request("/api/auth/get-session", undefined, cookieA)).json().user.id).toBe(user.rows[0].id);

      let principalResolutions = 0;
      let enabledChecks = 0;
      const countedPool = new Proxy(pool, { get(target, property) {
        if (property === "query") return (...args: any[]) => {
          if (String(args[0]).includes("SELECT u.id FROM users u JOIN schools")) enabledChecks++;
          return (target.query as any)(...args);
        };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      }});
      const countedApp = createApp({ pool: countedPool, schoolId: schoolA, authConfig: null, resolvePrincipal: () => {
        principalResolutions++;
        return { id: me.json().id, schoolId: schoolA };
      }});
      try {
        const createdMeal = await countedApp.inject({ method: "POST", url: "/api/v1/meal-logs", headers: { "idempotency-key": `guard-${prefix}`, "content-type": "application/json" }, payload: { source: "manual", label: "Guard check", occurredAt: new Date().toISOString() } });
        expect(createdMeal.statusCode, createdMeal.body).toBe(201);
        expect(principalResolutions).toBe(1);
        expect(enabledChecks).toBe(1);
      } finally { await countedApp.close(); }
      const rejectCrossSchool = await app.inject({
        method: "PATCH", url: "/api/v1/me",
        headers: { cookie: cookieA, "content-type": "application/json" },
        payload: { defaultCampusId: campusB },
      });
      expect(rejectCrossSchool.statusCode).toBe(422);
      const setCampus = await app.inject({
        method: "PATCH", url: "/api/v1/me",
        headers: { cookie: cookieA, "content-type": "application/json" },
        payload: { defaultCampusId: campusA },
      });
      expect(setCampus.json().defaultCampusId).toBe(campusA);

      const logout = await request("/api/auth/sign-out", {}, cookieA);
      expect(logout.statusCode).toBe(200);
      expect((await request("/api/auth/get-session", undefined, cookieA)).json()).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps anonymous catalog and existing user sessions while OAuth and legacy Admin writes are paused", async () => {
    const legacyEnv = { ...sessionEnv, HENAU_CLIENT_ID: "unused-old-client", HENAU_CLIENT_SECRET: "unused-old-secret" };
    expect(authConfig(sessionEnv)?.henau).toBeNull();
    expect(authConfig({ ...sessionEnv, HENAU_CLIENT_ID: "old-partial-config" })?.henau).toBeNull();
    expect(authConfig(legacyEnv)?.henau).toBeNull();
    const disabledApp = createApp({ pool, authConfig: authConfig(legacyEnv), schoolId: schoolA });
    mockHenauProvider(henauSubject);
    try {
      await disabledApp.ready();
      const providers = await disabledApp.inject({ method: "GET", url: "/api/v1/auth/providers" });
      expect(providers.json()).toEqual({ henau: false });
      const catalog = await disabledApp.inject({ url: `/api/v1/offerings?campusId=${campusA}` });
      expect(catalog.statusCode).toBe(200);
      expect(catalog.json().items).toEqual(expect.arrayContaining([expect.objectContaining({ id: offeringA })]));
      expect((await disabledApp.inject({ url: "/api/auth/get-session" })).json()).toBeNull();
      const start = await disabledApp.inject({ method: "POST", url: "/api/auth/sign-in/social", payload: { provider: "henau" } });
      const callback = await disabledApp.inject({ url: "/api/auth/callback/henau?code=unused&state=unused" });
      for (const response of [start, callback]) {
        expect(response.statusCode).toBe(404);
        expect(response.headers.location).toBeUndefined();
      }
      const { callback: signedIn } = await henauFlow(app);
      const cookie = sessionCookie(signedIn);
      const createdCampus = () => disabledApp.inject({ method: "POST", url: "/api/v1/admin/catalog/campuses", headers: { cookie }, payload: { name: "Auth new campus", slug: "auth-new-campus" } });
      expect((await disabledApp.inject({ url: "/api/v1/me", headers: { cookie } })).json()).toMatchObject({ adminAccess: true });
      expect((await createdCampus()).statusCode).toBe(401);
      await pool.query("UPDATE admin_grants SET revoked_at=now() WHERE user_id=(SELECT u.id FROM users u JOIN auth_account a ON a.user_id=u.auth_user_id WHERE a.provider_id='henau' AND a.account_id=$1)", [henauSubject]);
      expect((await disabledApp.inject({ url: "/api/v1/me", headers: { cookie } })).json()).toMatchObject({ adminAccess: false });
      expect((await createdCampus()).statusCode).toBe(401);
    } finally { await disabledApp.close(); vi.unstubAllGlobals(); }
  });

  it("rejects anonymous and forged admin headers and leaves email endpoints closed", async () => {
    const forged = {
      "cf-access-authenticated-user-email": henauLocalIdentityEmail(henauSubject), "cf-access-jwt-assertion": "invalid",
      "x-forwarded-user": henauSubject, "x-user-id": henauSubject, cookie: "better-auth.session_token=invalid",
    };
    for (const headers of [{}, forged]) {
      expect((await app.inject({ url: "/api/v1/me", headers })).statusCode).toBe(401);
      expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers })).statusCode).toBe(401);
      expect((await app.inject({ method: "POST", url: "/api/v1/admin/catalog/campuses", headers, payload: { name: "Denied campus", slug: "denied-campus" } })).statusCode).toBe(401);
      expect((await app.inject({ method: "POST", url: "/api/v1/admin/catalog-import/commit", headers: { ...headers, "if-match": '"1"', "x-import-digest": "a".repeat(64) } })).statusCode).toBe(401);
    }
    for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email", "/api/auth/request-password-reset"]) {
      const response = await app.inject({ method: "POST", url: path, headers: { origin: baseURL, "content-type": "application/json" }, payload: { email: "someone@example.test", password: "password123" } });
      expect(response.statusCode, path).toBe(404);
    }
  });

  it("refuses an ordinary linked user and an unknown HENAU subject even with admin renewal configured", async () => {
    const linked = `linked-${henauSubject}`;
    await existingHenauUser(linked, false);
    for (const subject of [linked, `unknown-${henauSubject}`]) {
      mockHenauProvider(subject);
      try {
        const { callback } = await henauFlow(app);
        expect(new URL(String(callback.headers.location), baseURL).searchParams.has("error")).toBe(true);
        expect(String(callback.headers["set-cookie"])).not.toContain("session_token=");
      } finally { vi.unstubAllGlobals(); }
    }
  });

  it("requires HTTPS and no loopback origins in production, and marks production cookies Secure", async () => {
    const productionConfig = authConfig({
      ...sessionEnv, ...adminRenewalEnv,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://eat.example.test",
      AUTH_TRUSTED_ORIGINS: "https://eat.example.test",
      SCHOOL_ID: schoolA,
      TRUSTED_PROXY_IPS: "127.0.0.1",
      HENAU_CLIENT_ID: "mock-client",
      HENAU_CLIENT_SECRET: "mock-secret",
    });
    expect(productionConfig?.trustedProxies).toEqual(["127.0.0.1"]);
    expect(() => authConfig({
      ...sessionEnv,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://eat.example.test",
      AUTH_TRUSTED_ORIGINS: "https://eat.example.test,http://localhost:58366",
      SCHOOL_ID: schoolA,
      HENAU_CLIENT_ID: "mock-client",
      HENAU_CLIENT_SECRET: "mock-secret",
    })).toThrow("Production AUTH_TRUSTED_ORIGINS must use HTTPS and exclude loopback origins");
    expect(() => authConfig({
      ...sessionEnv,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "http://eat.example.test",
      SCHOOL_ID: schoolA,
      HENAU_CLIENT_ID: "mock-client",
      HENAU_CLIENT_SECRET: "mock-secret",
    })).toThrow("BETTER_AUTH_URL must use HTTPS in production");

    const productionSubject = `prod-${henauSubject}`;
    await existingHenauUser(productionSubject, true);
    mockHenauProvider(productionSubject);
    try {
      const productionApp = createApp({ pool, authConfig: productionConfig });
      try {
        await productionApp.ready();
        const rejected = await productionApp.inject({
          method: "POST", url: "/api/auth/sign-in/social",
          headers: { origin: "https://attacker.invalid", cookie: "probe=1", "content-type": "application/json" },
          payload: { provider: "henau", callbackURL: "/account" },
        });
        expect(rejected.statusCode).toBe(403);
        const { callback } = await henauFlow(productionApp, "https://eat.example.test");
        expect(String(callback.headers["set-cookie"])).toMatch(/; Secure/i);
      } finally { await productionApp.close(); }
    } finally { vi.unstubAllGlobals(); }
  });

  it("preserves an existing HENAU identity, grant and session across Admin rollout while requiring a password for Admin", async () => {
    const subject = `legacy-${henauSubject}`;
    const authId = randomUUID();
    const userId = randomUUID();
    await pool.query("INSERT INTO auth_user(id,name,email) VALUES($1,'Legacy user',$2)", [authId, henauLocalIdentityEmail(subject)]);
    await pool.query("INSERT INTO auth_account(id,account_id,provider_id,user_id) VALUES($1,$2,'henau',$3)", [randomUUID(), subject, authId]);
    await pool.query("INSERT INTO users(id,school_id,nickname,auth_user_id) VALUES($1,$2,'Legacy user',$3)", [userId, schoolA, authId]);
    await pool.query("INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind) SELECT $1,id,$2,'school' FROM roles WHERE code='catalog_manager'", [userId, schoolA]);
    mockHenauProvider(subject);
    try {
      const { callback } = await henauFlow(app);
      const cookie = sessionCookie(callback);
      const legacyRecords = async () => (await pool.query(`SELECT to_jsonb(au) AS identity,to_jsonb(aa) AS account,to_jsonb(s) AS session,to_jsonb(ag) AS grant
        FROM users u JOIN auth_user au ON au.id=u.auth_user_id JOIN auth_account aa ON aa.user_id=au.id
        JOIN auth_session s ON s.user_id=au.id JOIN admin_grants ag ON ag.user_id=u.id WHERE u.id=$1`, [userId])).rows;
      const before = await legacyRecords();
      expect(before).toHaveLength(1);
      vi.stubEnv("ADMIN_AUTH_SECRET", randomBytes(32).toString("hex"));
      vi.stubEnv("BETTER_AUTH_URL", baseURL);
      const upgraded = createApp({ pool, schoolId: schoolA, authConfig: legacyConfig });
      try {
        const headers = { cookie, origin: baseURL };
        expect((await upgraded.inject({ url: "/api/v1/me", headers })).statusCode).toBe(200);
        expect((await upgraded.inject({ url: "/api/admin-auth/session", headers })).statusCode).toBe(401);
        expect((await upgraded.inject({ method: "POST", url: "/api/v1/admin/catalog/dishes", headers, payload: { name: "Denied legacy write" } })).statusCode).toBe(401);
        expect(isDeepStrictEqual(await legacyRecords(), before)).toBe(true);
      } finally { await upgraded.close(); }
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });
});

describe("independent Admin password authentication", () => {
  const origin = "https://admin.example.test";
  const schoolId = randomUUID();
  const username = `operator-${randomUUID()}`;
  const email = adminIdentityEmail(username);
  const password = randomBytes(32).toString("base64url");
  const rotated = randomBytes(32).toString("base64url");
  let adminPool: pg.Pool;
  let adminApp: ReturnType<typeof createApp>;

  function operate(command: string, input?: string) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", "apps/api/src/auth/admin-credential-command.ts", command, username], {
        env: { ...process.env, DATABASE_URL: databaseUrl, SCHOOL_ID: schoolId }, stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "", stderr = "";
      child.stdout.setEncoding("utf8").on("data", chunk => stdout += chunk);
      child.stderr.setEncoding("utf8").on("data", chunk => stderr += chunk);
      child.once("error", reject);
      child.once("close", code => resolve({ code, stdout, stderr }));
      child.stdin.end(input ? `${input}\n` : undefined);
    });
  }

  function signIn(input: string, candidate: string, ip = "127.0.0.10", headers: Record<string, string> = { origin }) {
    return adminApp.inject({ method: "POST", url: "/api/admin-auth/sign-in", remoteAddress: ip, headers, payload: { username: input, password: candidate } });
  }

  function session(cookie?: string) {
    return adminApp.inject({ url: "/api/admin-auth/session", headers: cookie ? { cookie } : {} });
  }

  async function credential() {
    const result = await adminPool.query<{ password: string | null; auth_id: string; user_id: string }>(`SELECT aa.password,au.id AS auth_id,u.id AS user_id
      FROM auth_user au JOIN auth_account aa ON aa.user_id=au.id JOIN users u ON u.auth_user_id=au.id WHERE au.email=$1`, [email]);
    return result.rows[0]!;
  }

  beforeAll(async () => {
    adminPool = new pg.Pool({ connectionString: databaseUrl });
    await adminPool.query("INSERT INTO schools(id,code,name,timezone) VALUES($1,$1::uuid::text,'Admin test','Asia/Shanghai')", [schoolId]);
    vi.stubEnv("ADMIN_AUTH_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("BETTER_AUTH_URL", origin);
    vi.stubEnv("NODE_ENV", "production");
    adminApp = createApp({ pool: adminPool, schoolId, authConfig: null });
    await adminApp.ready();
    const creation = await operate("create", password);
    expect(creation.code).toBe(0);
    expect(creation.stdout.includes(password) || creation.stderr.includes(password)).toBe(false);
  });

  afterAll(async () => {
    await adminApp?.close();
    await adminPool?.end();
    vi.unstubAllEnvs();
  });

  it("rejects spoofed identity, enforces an admin session and RBAC, and audits authorized writes", async () => {
    const fake = { "cf-access-authenticated-user-email": email, "cf-access-jwt-assertion": "spoofed", "x-forwarded-user": username, "x-user-id": randomUUID() };
    const write = (headers: Record<string, string>) => adminApp.inject({ method: "POST", url: "/api/v1/admin/catalog/dishes", headers, payload: { name: "Admin test dish" } });
    expect((await session()).statusCode).toBe(401);
    expect((await write({})).statusCode).toBe(401);
    expect((await write({ ...fake, origin })).statusCode).toBe(401);
    expect((await adminApp.inject({ url: "/api/admin-auth/session", headers: fake })).statusCode).toBe(401);
    expect((await adminApp.inject({ method: "POST", url: "/api/admin-auth/sign-in", headers: { origin }, payload: { username } })).statusCode).toBe(422);
    const stored = await credential();
    expect(Boolean(stored.password && stored.password !== password && await verifyPassword({ hash: stored.password, password }))).toBe(true);
    expect((await operate("create", password)).code).toBe(1);

    const wrong = await signIn(username, rotated);
    const unknown = await signIn(`${username}-unknown`, rotated);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ code: "invalid_admin_credentials" });
    expect(unknown.json().detail).toEqual(wrong.json().detail);
    expect(wrong.headers["set-cookie"]).toBeUndefined();
    expect((await signIn(username, password, "127.0.0.11", {})).statusCode).toBe(403);
    expect((await signIn(username, password, "127.0.0.11", { origin: "https://attacker.example" })).statusCode).toBe(403);
    expect((await signIn(username, password, "127.0.0.11", { origin, "sec-fetch-site": "cross-site" })).statusCode).toBe(403);

    const login = await signIn(` ${username.toUpperCase()} `, password);
    expect(login.statusCode).toBe(204);
    expect(login.body).toBe("");
    const cookie = sessionCookie(login);
    const attributes = String(login.headers["set-cookie"]).replace(/=[^;]*;/, "=;");
    for (const attribute of ["__Secure-eat-admin.session_token", "Secure", "HttpOnly", "SameSite=Strict", "Path=/api/"]) expect(attributes).toContain(attribute);
    expect((await session(cookie)).statusCode).toBe(204);
    expect((await adminApp.inject({ url: "/api/v1/me", headers: { cookie } })).statusCode).toBe(401);
    expect((await adminApp.inject({ url: "/api/v1/auth/providers", headers: { cookie } })).json()).toEqual({ henau: false });
    for (const path of ["sign-up/email", "sign-in/email", "get-session", "change-password", "request-password-reset"]) {
      expect((await adminApp.inject({ method: "POST", url: `/api/admin-auth/${path}`, headers: { cookie }, payload: {} })).statusCode).toBe(404);
    }
    expect((await session(cookie.replace(/.$/, cookie.endsWith("0") ? "1" : "0"))).statusCode).toBe(401);
    expect((await write({ cookie })).statusCode).toBe(403);
    expect((await write({ cookie, origin: "https://attacker.example" })).statusCode).toBe(403);
    expect((await write({ cookie, origin, "sec-fetch-site": "cross-site" })).statusCode).toBe(403);
    const created = await write({ cookie, origin });
    expect(created.statusCode).toBe(201);
    const { rows } = await adminPool.query("SELECT actor_user_id,action FROM admin_audit_events WHERE resource_id=$1", [created.json().id]);
    expect(rows).toEqual([{ actor_user_id: stored.user_id, action: "create" }]);

    await adminPool.query("UPDATE admin_grants SET revoked_at=now() WHERE user_id=$1", [stored.user_id]);
    try {
      expect((await session(cookie)).statusCode).toBe(403);
      expect((await write({ cookie, origin })).statusCode).toBe(403);
      expect((await signIn(username, password)).statusCode).toBe(401);
    } finally { await adminPool.query("UPDATE admin_grants SET revoked_at=NULL WHERE user_id=$1", [stored.user_id]); }

    const signOut = (headers: Record<string, string>) => adminApp.inject({ method: "POST", url: "/api/admin-auth/sign-out", headers });
    expect((await signOut({ cookie })).statusCode).toBe(403);
    expect((await session(cookie)).statusCode).toBe(204);
    const loggedOut = await signOut({ origin, cookie });
    expect(loggedOut.statusCode).toBe(204);
    expect(String(loggedOut.headers["set-cookie"]).includes("Max-Age=0")).toBe(true);
    expect((await session(cookie)).statusCode).toBe(401);
    expect((await adminPool.query("SELECT 1 FROM auth_session WHERE user_id=$1", [stored.auth_id])).rowCount).toBe(0);
  });

  it("limits login attempts and rotates, revokes and recovers credentials in PostgreSQL", async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      expect((await signIn(username, rotated, "127.0.0.20", { origin, "x-forwarded-for": `198.51.100.${attempt}` })).statusCode).toBe(401);
    }
    const throttled = await signIn(username, password, "127.0.0.20");
    expect(throttled.statusCode).toBe(429);
    expect(throttled.headers["retry-after"]).toBeDefined();

    const login = await signIn(username, password, "127.0.0.21");
    expect(login.statusCode).toBe(204);
    const oldCookie = sessionCookie(login);
    const original = await credential();
    const rotation = await operate("rotate", rotated);
    expect(rotation.code).toBe(0);
    expect(rotation.stdout.includes(rotated) || rotation.stderr.includes(rotated)).toBe(false);
    const stored = await credential();
    expect(stored.auth_id).toBe(original.auth_id);
    expect(Boolean(stored.password && stored.password !== original.password && stored.password !== rotated && await verifyPassword({ hash: stored.password, password: rotated }))).toBe(true);
    expect((await session(oldCookie)).statusCode).toBe(401);
    expect((await signIn(username, password, "127.0.0.21")).statusCode).toBe(401);
    const renewal = await signIn(username, rotated, "127.0.0.21");
    expect(renewal.statusCode).toBe(204);
    const newCookie = sessionCookie(renewal);

    expect((await operate("revoke")).code).toBe(0);
    expect((await credential()).password === null).toBe(true);
    expect((await session(newCookie)).statusCode).toBe(401);
    expect((await signIn(username, rotated, "127.0.0.21")).statusCode).toBe(401);
    expect((await adminPool.query("SELECT 1 FROM auth_session WHERE user_id=$1", [stored.auth_id])).rowCount).toBe(0);
    expect((await operate("rotate", password)).code).toBe(0);
    expect((await signIn(username, password, "127.0.0.21")).statusCode).toBe(204);
  });

  it("bounds attempts against the same normalized account across different clients", async () => {
    for (let attempt = 0; attempt < 24; attempt++) {
      const name = attempt % 2 === 0 ? 'account-quota-check' : ' ACCOUNT-QUOTA-CHECK ';
      expect((await signIn(name, rotated, `198.51.100.${attempt + 1}`)).statusCode).toBe(401);
    }
    const throttled = await signIn('account-quota-check', rotated, '198.51.100.25');
    expect(throttled.statusCode).toBe(429);
    expect(throttled.headers['retry-after']).toBeDefined();
    expect((await signIn('another-account', rotated, '198.51.100.25')).statusCode).toBe(401);
  });
});
