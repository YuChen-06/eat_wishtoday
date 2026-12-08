import { describe, expect, it, vi } from "vitest";
import { createHenauProvider, exchangeHenauCode, fetchHenauProfile, henauLocalIdentityEmail, henauProviderConfig } from "./henau-provider.js";

describe("HENAU Native Style provider contract", () => {
  it("is disabled without credentials and rejects a partial configuration", () => {
    expect(henauProviderConfig({})).toBeNull();
    expect(() => henauProviderConfig({ HENAU_CLIENT_ID: "client-only" })).toThrow(/configured together/);
    expect(henauProviderConfig({ HENAU_CLIENT_ID: " client ", HENAU_CLIENT_SECRET: " secret " })).toEqual({ clientId: "client", clientSecret: "secret" });
  });

  it("uses only the documented Native Style endpoints, scope and immutable subject", () => {
    const provider = createHenauProvider({ clientId: "client", clientSecret: "secret" });
    expect(provider).toMatchObject({
      providerId: "henau",
      authorizationUrl: "https://oauth.henau.edu.cn/oauth2_qr_connect/login",
      tokenUrl: "https://oauth.henau.edu.cn/oauth2_server/open_access_token",
      userInfoUrl: "https://oauth.henau.edu.cn/oauth2_server/open_userinfo",
      scopes: ["henauapi_login"],
      pkce: false,
      tokenEndpointAuth: { method: "client_secret_post" },
    });
    expect(provider.accountSubject({ tokens: { raw: { henau_openid: "opaque-Hn-ID" } }, profile: { henau_openid: "opaque-Hn-ID", sub: "untrusted-sub" } })).toBe("opaque-Hn-ID");
    expect(() => provider.accountSubject({ tokens: { raw: { henau_openid: "subject" } }, profile: { sub: "not-a-HENAU-subject" } })).toThrow(/henau_openid/);
    expect(() => provider.accountSubject({ tokens: { raw: { henau_openid: "subject-A" } }, profile: { henau_openid: "subject-B" } })).toThrow(/do not match/);
  });

  it("sends exactly the documented token fields and validates the token identity and expiry", async () => {
    let request: RequestInit | undefined;
    const token = await exchangeHenauCode("single-use-code", { clientId: "client", clientSecret: "secret" }, async (_url, init) => {
      request = init;
      return Response.json({ access_token: "opaque-token", expires_in: 7200, henau_openid: "stable-subject", scope: "henauapi_login" });
    });
    const form = new URLSearchParams(String(request?.body));
    expect(request?.method).toBe("POST");
    expect(new Headers(request?.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
    expect([...form.entries()]).toEqual([
      ["client_id", "client"], ["client_secret", "secret"], ["code", "single-use-code"], ["grant_type", "authorization_code"],
    ]);
    expect(token).toMatchObject({ accessToken: "opaque-token", scopes: ["henauapi_login"], raw: { henau_openid: "stable-subject" } });
    expect(token.accessTokenExpiresAt.getTime()).toBeGreaterThan(Date.now());
    for (const payload of [
      { expires_in: 7200, henau_openid: "subject" },
      { access_token: "token", expires_in: 0, henau_openid: "subject" },
      { access_token: "token", expires_in: 7200 },
    ]) {
      await expect(exchangeHenauCode("code", { clientId: "client", clientSecret: "secret" }, async () => Response.json(payload))).rejects.toThrow();
    }
    await expect(exchangeHenauCode("code", { clientId: "client", clientSecret: "secret" }, async () => new Response(null, { status: 400 }))).rejects.toThrow("HENAU token exchange failed");
  });

  it("POSTs Bearer userinfo, normalizes aliases and rejects missing subject or provider errors", async () => {
    const fetcher = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json({
      henau_openid: "stable-app-subject", user_name: "HENAU Name", id: "compatibility-id", name: "compatibility-name", user_number: "123", user_status: 0,
    }));
    const profile = await fetchHenauProfile("opaque-token", fetcher as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith("https://oauth.henau.edu.cn/oauth2_server/open_userinfo", expect.objectContaining({
      method: "POST", redirect: "error", headers: { authorization: "Bearer opaque-token", accept: "application/json" },
    }));
    expect(profile).toMatchObject({ id: "stable-app-subject", name: "HENAU Name", henau_openid: "stable-app-subject" });
    await expect(fetchHenauProfile("token", (async () => Response.json({ user_name: "No subject" })) as typeof fetch)).rejects.toThrow(/henau_openid/);
    expect(await fetchHenauProfile("token", (async () => new Response(null, { status: 401 })) as typeof fetch)).toBeNull();
    expect(await fetchHenauProfile("", fetcher as typeof fetch)).toBeNull();
  });

  it("uses an opaque, deterministic, non-routable internal email without verifying it", () => {
    const email = henauLocalIdentityEmail("henau_openid-secret-value");
    expect(email).toMatch(/^henau-[a-f0-9]{64}@identity\.invalid$/);
    expect(email).not.toContain("henau_openid-secret-value");
    expect(henauLocalIdentityEmail("henau_openid-secret-value")).toBe(email);
    expect(createHenauProvider({ clientId: "client", clientSecret: "secret" }).mapProfileToUser?.({ henau_openid: "subject", user_name: "Name" })).toMatchObject({ name: "Name", email: henauLocalIdentityEmail("subject"), emailVerified: false });
  });
});
