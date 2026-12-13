import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { createApp } from "../app.js";
import { createCloudflareAccess } from "./cloudflare-access.js";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required");

const origin = "https://admin.example.test";
const issuerDomain = "team.cloudflareaccess.com";
const issuer = `https://${issuerDomain}`;
const audience = "test-access-audience";
const schoolId = randomUUID();
const username = `access-${randomUUID()}`;
const password = randomBytes(32).toString("base64url");
const email = `Operator-${randomUUID()}@Example.Test`;
const normalizedEmail = email.toLowerCase();
const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "integration-key", alg: "RS256", use: "sig" };
const jwks = createLocalJWKSet({ keys: [jwk] });
const access = createCloudflareAccess({
  CF_ACCESS_ENABLED: "true",
  CF_ACCESS_TEAM_DOMAIN: issuerDomain,
  CF_ACCESS_AUD: audience,
}, { jwks, passwordAuthEnabled: true });
let app: ReturnType<typeof createApp>;
let adminUserId = "";

function run(file: string, args: string[], input?: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [...(file.endsWith(".ts") ? ["--import", "tsx"] : []), file, ...args], {
      env: { ...process.env, DATABASE_URL: databaseUrl, SCHOOL_ID: schoolId },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", chunk => stdout += chunk);
    child.stderr.setEncoding("utf8").on("data", chunk => stderr += chunk);
    child.once("error", reject);
    child.once("close", code => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

async function signAccessToken(value: string, overrides: { audience?: string; issuer?: string } = {}) {
  return new SignJWT({ email: value })
    .setProtectedHeader({ alg: "RS256", kid: "integration-key" })
    .setIssuer(overrides.issuer ?? issuer)
    .setAudience(overrides.audience ?? audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

function sessionCookie(response: { headers: Record<string, string | string[] | undefined> }) {
  const values = response.headers["set-cookie"];
  const cookies = Array.isArray(values) ? values : values ? [values] : [];
  const session = cookies.find(value => /session_token=/.test(value));
  if (!session) throw new Error("Admin session cookie missing");
  return session.split(";", 1)[0]!;
}

describe("Cloudflare Access Admin identity", () => {
  beforeAll(async () => {
    await pool.query("INSERT INTO schools(id,code,name,timezone) VALUES($1,$1::uuid::text,'Access test','Asia/Shanghai')", [schoolId]);
    vi.stubEnv("ADMIN_AUTH_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("BETTER_AUTH_URL", origin);
    vi.stubEnv("NODE_ENV", "production");
    const creation = await run("apps/api/src/auth/admin-credential-command.ts", ["create", username], `${password}\n`);
    expect(creation.code, creation.stderr).toBe(0);
    const grant = await run("scripts/grant-access-admin.mjs", ["grant", email, ` ${username.toUpperCase()} `]);
    expect(grant.code, grant.stderr).toBe(0);
    expect(grant.stdout).toContain(normalizedEmail);
    const user = await pool.query<{ id: string }>(
      "SELECT u.id FROM users u JOIN auth_user au ON au.id=u.auth_user_id WHERE u.school_id=$1 AND au.email LIKE 'admin-%'",
      [schoolId],
    );
    adminUserId = user.rows[0]!.id;
    app = createApp({ pool, schoolId, cloudflareAccess: access, adminPasswordAuthEnabled: true });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    const authIds = (await pool.query<{ auth_user_id: string }>("SELECT auth_user_id FROM users WHERE school_id=$1", [schoolId])).rows.map(row => row.auth_user_id);
    await pool.query("DELETE FROM admin_access_identities WHERE school_id=$1", [schoolId]);
    await pool.query("DELETE FROM admin_audit_events WHERE school_id=$1", [schoolId]);
    await pool.query("DELETE FROM admin_grants WHERE school_id=$1", [schoolId]);
    await pool.query("DELETE FROM dishes WHERE school_id=$1", [schoolId]);
    await pool.query("DELETE FROM auth_session WHERE user_id=ANY($1::text[])", [authIds]);
    await pool.query("DELETE FROM auth_account WHERE user_id=ANY($1::text[])", [authIds]);
    await pool.query("DELETE FROM users WHERE school_id=$1", [schoolId]);
    await pool.query("DELETE FROM auth_user WHERE id=ANY($1::text[])", [authIds]);
    await pool.query("DELETE FROM schools WHERE id=$1", [schoolId]);
    await pool.end();
    vi.unstubAllEnvs();
  });

  it("maps a verified email to the existing admin and audits that user", async () => {
    const mapping = await pool.query("SELECT email,school_id,user_id FROM admin_access_identities WHERE email=$1", [normalizedEmail]);
    expect(mapping.rows).toEqual([{ email: normalizedEmail, school_id: schoolId, user_id: adminUserId }]);

    const token = await signAccessToken(email);
    const session = await app.inject({ url: "/api/admin-access/session", headers: { "cf-access-jwt-assertion": token } });
    expect(session.statusCode, session.body).toBe(204);
    expect(session.headers["x-admin-access"]).toBe("enabled");
    expect(session.headers["x-admin-password-auth"]).toBe("enabled");
    expect(session.headers["x-admin-access-logout"]).toBe(`https://${issuerDomain}/cdn-cgi/access/logout`);

    const list = await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: { "cf-access-jwt-assertion": token } });
    expect(list.statusCode, list.body).toBe(200);

    const dish = `Access dish ${randomUUID()}`;
    const created = await app.inject({
      method: "POST", url: "/api/v1/admin/catalog/dishes",
      headers: { "cf-access-jwt-assertion": token, origin, "content-type": "application/json" },
      payload: { name: dish },
    });
    expect(created.statusCode, created.body).toBe(201);
    const audit = await pool.query("SELECT actor_user_id,action FROM admin_audit_events WHERE resource_id=$1", [created.json().id]);
    expect(audit.rows).toEqual([{ actor_user_id: adminUserId, action: "create" }]);

    const student = await app.inject({ url: "/api/v1/me", headers: { "cf-access-jwt-assertion": token } });
    expect(student.statusCode).toBe(404);
  });

  it("rejects forged edge headers and identities without a mapping or live grant", async () => {
    const forged = {
      "cf-access-authenticated-user-email": normalizedEmail,
      "cf-access-jwt-assertion": "forged",
    };
    expect((await app.inject({ url: "/api/admin-access/session", headers: forged })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: forged })).statusCode).toBe(401);

    const unknown = await signAccessToken(`unknown-${randomUUID()}@example.test`);
    expect((await app.inject({ url: "/api/admin-access/session", headers: { "cf-access-jwt-assertion": unknown } })).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: { "cf-access-jwt-assertion": unknown } })).statusCode).toBe(403);

    const noGrantAuthId = `admin-${randomUUID()}`;
    const noGrantUserId = randomUUID();
    const noGrantEmail = `no-grant-${randomUUID()}@example.test`;
    await pool.query("INSERT INTO auth_user(id,name,email) VALUES($1,'Access test',$2)", [noGrantAuthId, `${noGrantAuthId}@identity.invalid`]);
    await pool.query("INSERT INTO users(id,school_id,nickname,auth_user_id) VALUES($1,$2,'Access test',$3)", [noGrantUserId, schoolId, noGrantAuthId]);
    await pool.query("INSERT INTO admin_access_identities(email,school_id,user_id) VALUES($1,$2,$3)", [noGrantEmail, schoolId, noGrantUserId]);
    const validWithoutGrant = await signAccessToken(noGrantEmail);
    expect((await app.inject({ url: "/api/admin-access/session", headers: { "cf-access-jwt-assertion": validWithoutGrant } })).statusCode).toBe(403);
    expect((await app.inject({
      method: "POST", url: "/api/v1/admin/catalog/dishes",
      headers: { "cf-access-jwt-assertion": validWithoutGrant, origin, "content-type": "application/json" },
      payload: { name: "Denied access dish" },
    })).statusCode).toBe(403);

    await pool.query("UPDATE admin_grants SET revoked_at=now() WHERE user_id=$1", [adminUserId]);
    try {
      const token = await signAccessToken(email);
      expect((await app.inject({ url: "/api/admin-access/session", headers: { "cf-access-jwt-assertion": token } })).statusCode).toBe(403);
      expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: { "cf-access-jwt-assertion": token } })).statusCode).toBe(403);
    } finally {
      await pool.query("UPDATE admin_grants SET revoked_at=NULL WHERE user_id=$1", [adminUserId]);
    }
  });

  it("keeps the password fallback while never accepting an invalid Access JWT", async () => {
    const login = await app.inject({
      method: "POST", url: "/api/admin-auth/sign-in",
      headers: { origin, "content-type": "application/json" },
      payload: { username, password },
    });
    expect(login.statusCode, login.body).toBe(204);
    const cookie = sessionCookie(login);

    expect((await app.inject({ url: "/api/admin-auth/session", headers: { cookie } })).statusCode).toBe(204);
    expect((await app.inject({ url: "/api/admin-access/session", headers: { cookie } })).statusCode).toBe(204);
    expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: { cookie } })).statusCode).toBe(200);

    const invalid = await app.inject({
      url: "/api/admin-access/session",
      headers: { cookie, "cf-access-jwt-assertion": "invalid" },
    });
    expect(invalid.statusCode).toBe(401);
    expect((await app.inject({ url: "/api/v1/admin/catalog/campuses", headers: { cookie, "cf-access-jwt-assertion": "invalid" } })).statusCode).toBe(401);
    expect((await app.inject({
      method: "POST", url: "/api/v1/admin/catalog/dishes",
      headers: { cookie, "cf-access-jwt-assertion": "invalid", origin, "content-type": "application/json" },
      payload: { name: "Invalid Access dish" },
    })).statusCode).toBe(401);
  });

  it("hides password routes when the fallback flag is disabled and keeps Access working", async () => {
    const accessOnly = createCloudflareAccess({
      CF_ACCESS_ENABLED: "true",
      CF_ACCESS_TEAM_DOMAIN: issuerDomain,
      CF_ACCESS_AUD: audience,
    }, { jwks, passwordAuthEnabled: false });
    const accessOnlyApp = createApp({ pool, schoolId, cloudflareAccess: accessOnly, adminPasswordAuthEnabled: false });
    try {
      await accessOnlyApp.ready();
      expect((await accessOnlyApp.inject({ url: "/api/admin-auth/session" })).statusCode).toBe(404);
      expect((await accessOnlyApp.inject({ url: "/api/admin-auth/sign-in", method: "POST" })).statusCode).toBe(404);
      const session = await accessOnlyApp.inject({ url: "/api/admin-access/session" });
      expect(session.statusCode).toBe(401);
      expect(session.headers["x-admin-password-auth"]).toBe("disabled");
      const token = await signAccessToken(email);
      expect((await accessOnlyApp.inject({ url: "/api/admin-access/session", headers: { "cf-access-jwt-assertion": token } })).statusCode).toBe(204);
      expect((await accessOnlyApp.inject({ url: "/api/v1/admin/catalog/campuses", headers: { "cf-access-jwt-assertion": token } })).statusCode).toBe(200);
    } finally {
      await accessOnlyApp.close();
    }
  });

  it("fails closed on invalid Access configuration instead of falling back", async () => {
    const misconfigured = createCloudflareAccess({ CF_ACCESS_ENABLED: "true", CF_ACCESS_TEAM_DOMAIN: issuerDomain }, { jwks, passwordAuthEnabled: true });
    expect(misconfigured).toMatchObject({ enabled: true, ready: false, reason: "invalid_audience" });
    const brokenApp = createApp({ pool, schoolId, cloudflareAccess: misconfigured, adminPasswordAuthEnabled: true });
    try {
      await brokenApp.ready();
      const login = await brokenApp.inject({
        method: "POST", url: "/api/admin-auth/sign-in",
        headers: { origin, "content-type": "application/json" },
        payload: { username, password },
      });
      expect(login.statusCode, login.body).toBe(204);
      const cookie = sessionCookie(login);
      const session = await brokenApp.inject({ url: "/api/admin-access/session", headers: { cookie } });
      expect(session.statusCode).toBe(401);
      expect(session.headers["x-admin-access"]).toBe("misconfigured");
      expect((await brokenApp.inject({ url: "/api/v1/admin/catalog/campuses", headers: { cookie } })).statusCode).toBe(401);
    } finally {
      await brokenApp.close();
    }
  });

  it("creates and revokes an Access-only admin without a password credential", async () => {
    const email = `access-only-${randomUUID()}@example.test`;
    const create = await run("scripts/grant-access-admin.mjs", ["grant", email, "访问管理员", "--create"]);
    expect(create.code, create.stderr).toBe(0);
    const created = await pool.query(
      `SELECT u.auth_user_id, EXISTS(SELECT 1 FROM admin_grants g WHERE g.user_id=u.id AND g.revoked_at IS NULL) AS "liveGrant"
       FROM admin_access_identities ai JOIN users u ON u.id=ai.user_id WHERE ai.email=$1`,
      [email],
    );
    expect(created.rows).toEqual([{ auth_user_id: null, liveGrant: true }]);
    const revoke = await run("scripts/grant-access-admin.mjs", ["revoke", email, "--grants"]);
    expect(revoke.code, revoke.stderr).toBe(0);
    const after = await pool.query(
      `SELECT (SELECT count(*)::int FROM admin_access_identities WHERE email=$1) AS mapped,
              (SELECT count(*)::int FROM admin_grants g JOIN users u ON u.id=g.user_id WHERE u.nickname='访问管理员' AND g.revoked_at IS NULL) AS grants`,
      [email],
    );
    expect(after.rows[0]).toEqual({ mapped: 0, grants: 0 });
  });

  it("refuses to grant Access to an unknown admin username", async () => {
    const result = await run("scripts/grant-access-admin.mjs", ["grant", `unknown-${randomUUID()}@example.test`, `missing-${randomUUID()}`]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Admin credential is missing");
  });
});
