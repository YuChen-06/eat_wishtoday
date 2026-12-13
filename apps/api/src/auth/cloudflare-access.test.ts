import { describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createCloudflareAccess } from "./cloudflare-access.js";

const teamDomain = "team.cloudflareaccess.com";
const audience = "access-audience";
const issuer = `https://${teamDomain}`;
const { privateKey, publicKey } = await generateKeyPair("RS256");
const { privateKey: otherPrivateKey } = await generateKeyPair("RS256");
const publicJwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
const jwks = createLocalJWKSet({ keys: [publicJwk] });
const env = {
  CF_ACCESS_ENABLED: "true",
  CF_ACCESS_TEAM_DOMAIN: teamDomain,
  CF_ACCESS_AUD: audience,
};
const access = createCloudflareAccess(env, { jwks, passwordAuthEnabled: true });

function token(options: { email?: string | null; audience?: string; issuer?: string; expires?: string; notBefore?: string; key?: CryptoKey } = {}) {
  const payload: Record<string, unknown> = {};
  if (options.email !== null) payload.email = options.email ?? "Operator@Example.Test";
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(options.issuer ?? issuer)
    .setAudience(options.audience ?? audience)
    .setIssuedAt()
    .setExpirationTime(options.expires ?? "5m")
    .setNotBefore(options.notBefore ?? "0s")
    .sign(options.key ?? privateKey);
}

describe("Cloudflare Access verification", () => {
  it("accepts a signed token and normalizes its email claim", async () => {
    await expect(access.verify({ "cf-access-jwt-assertion": await token() })).resolves.toEqual({ status: "valid", email: "operator@example.test" });
  });

  it("rejects missing, malformed, expired, mis-scoped and incorrectly signed tokens", async () => {
    await expect(access.verify({})).resolves.toEqual({ status: "missing" });
    await expect(access.verify({ "cf-access-jwt-assertion": "not-a-jwt" })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ expires: "-10s" }) })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ notBefore: "30s" }) })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ audience: "other-audience" }) })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ issuer: "https://other.cloudflareaccess.com" }) })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ key: otherPrivateKey }) })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-jwt-assertion": await token({ email: null }) })).resolves.toMatchObject({ status: "invalid" });
  });

  it("does not trust forged identity headers", async () => {
    await expect(access.verify({
      "cf-access-authenticated-user-email": "operator@example.test",
      "cf-access-jwt-assertion": "forged",
    })).resolves.toMatchObject({ status: "invalid" });
    await expect(access.verify({ "cf-access-authenticated-user-email": "operator@example.test" })).resolves.toEqual({ status: "missing" });
  });

  it("fails closed when enabled configuration is incomplete or invalid", async () => {
    for (const broken of [
      { ...env, CF_ACCESS_ENABLED: "yes" },
      { ...env, CF_ACCESS_TEAM_DOMAIN: "" },
      { ...env, CF_ACCESS_AUD: "" },
      { ...env, CF_ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com/path" },
      { ...env, CF_ACCESS_TEAM_DOMAIN: "team cloudflareaccess com" },
      { ...env, CF_ACCESS_AUD: "not a valid audience" },
      { ...env, CF_ACCESS_JWKS_URL: "file:///tmp/jwks.json" },
      { ...env, NODE_ENV: "production", CF_ACCESS_JWKS_URL: "https://attacker.example/certs" },
      { ...env, NODE_ENV: "production", CF_ACCESS_JWKS_URL: "http://team.cloudflareaccess.com/cdn-cgi/access/certs" },
    ]) {
      const brokenAccess = createCloudflareAccess(broken, { jwks, passwordAuthEnabled: true });
      expect(brokenAccess.enabled).toBe(true);
      expect(brokenAccess.ready).toBe(false);
      expect(brokenAccess.reason).toBeTruthy();
      await expect(brokenAccess.verify({ "cf-access-jwt-assertion": await token() })).resolves.toMatchObject({ status: "unavailable" });
    }
    expect(createCloudflareAccess({ ...env, CF_ACCESS_ENABLED: "false" }, { jwks }).enabled).toBe(false);
  });

  it("accepts the official JWKS URL in production and rejects any other override", () => {
    const official = `https://${teamDomain}/cdn-cgi/access/certs`;
    expect(createCloudflareAccess({ ...env, NODE_ENV: "production", CF_ACCESS_JWKS_URL: official }, { jwks })).toMatchObject({ ready: true });
  });

  it("accepts an explicit JWKS URL override outside production", () => {
    const configured = createCloudflareAccess({ ...env, CF_ACCESS_JWKS_URL: "http://127.0.0.1:8787/certs" }, { jwks });
    expect(configured).toMatchObject({
      enabled: true,
      ready: true,
      logoutUrl: `https://${teamDomain}/cdn-cgi/access/logout`,
      passwordFallback: true,
    });
  });
});
