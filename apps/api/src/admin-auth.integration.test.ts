import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { verifyPassword } from "better-auth/crypto";
import pg from "pg";
import { createApp } from "./app.js";
import { adminIdentityEmail } from "./auth/admin-credentials.js";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required");

function sessionCookie(response: { headers: Record<string, string | string[] | undefined> }) {
  const values = response.headers["set-cookie"];
  const cookies = Array.isArray(values) ? values : values ? [values] : [];
  const session = cookies.find((value) => /session_token=/.test(value));
  if (!session) throw new Error("Admin session cookie missing");
  return session.split(";", 1)[0]!;
}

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
    adminApp = createApp({ pool: adminPool, schoolId });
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
