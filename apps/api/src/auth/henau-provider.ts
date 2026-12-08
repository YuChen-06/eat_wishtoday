import { createHash } from "node:crypto";
import type { GenericOAuthConfig, GenericOAuthUserInfo } from "better-auth/plugins/generic-oauth";
import { requireHenauOpenId } from "./henau.js";

type HenauProviderConfig = { clientId: string; clientSecret: string };

export function henauProviderConfig(env: NodeJS.ProcessEnv = process.env): HenauProviderConfig | null {
  const clientId = env.HENAU_CLIENT_ID?.trim();
  const clientSecret = env.HENAU_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) throw new Error("HENAU_CLIENT_ID and HENAU_CLIENT_SECRET must be configured together");
  return { clientId, clientSecret };
}

export function henauLocalIdentityEmail(subject: string): string {
  const digest = createHash("sha256").update(subject, "utf8").digest("hex");
  return `henau-${digest}@identity.invalid`;
}

export async function exchangeHenauCode(code: string, config: HenauProviderConfig, fetcher: typeof fetch = fetch) {
  const response = await fetcher("https://oauth.henau.edu.cn/oauth2_server/open_access_token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code, grant_type: "authorization_code" }),
    redirect: "error",
  }).catch(() => null);
  if (!response?.ok) throw new Error("HENAU token exchange failed");
  const token: unknown = await response.json().catch(() => null);
  if (!token || typeof token !== "object" || Array.isArray(token)) throw new Error("HENAU token response is invalid");
  const record = token as Record<string, unknown>;
  if (typeof record.access_token !== "string" || !record.access_token.trim() || typeof record.expires_in !== "number" || !Number.isSafeInteger(record.expires_in) || record.expires_in <= 0) {
    throw new Error("HENAU token response is invalid");
  }
  const subject = requireHenauOpenId(record);
  const accessTokenExpiresAt = new Date(Date.now() + record.expires_in * 1000);
  if (!Number.isFinite(accessTokenExpiresAt.getTime())) throw new Error("HENAU token response is invalid");
  return {
    accessToken: record.access_token,
    accessTokenExpiresAt,
    scopes: typeof record.scope === "string" ? record.scope.trim().split(/\s+/).filter(Boolean) : [],
    raw: { henau_openid: subject },
  };
}

export async function fetchHenauProfile(accessToken: string, fetcher: typeof fetch = fetch): Promise<GenericOAuthUserInfo | null> {
  if (!accessToken) return null;
  const response = await fetcher("https://oauth.henau.edu.cn/oauth2_server/open_userinfo", {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    redirect: "error",
  });
  if (!response.ok) return null;
  const profile: unknown = await response.json().catch(() => null);
  const subject = requireHenauOpenId(profile);
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const record = profile as Record<string, unknown>;
  if (typeof record.user_name !== "string" || !record.user_name.trim()) return null;
  return { ...record, id: subject, name: record.user_name.trim(), emailVerified: false };
}

export function createHenauProvider(config: HenauProviderConfig): GenericOAuthConfig<"henau"> {
  return {
    providerId: "henau",
    name: "河南农业大学统一授权系统",
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    tokenEndpointAuth: { method: "client_secret_post" },
    authorizationUrl: "https://oauth.henau.edu.cn/oauth2_qr_connect/login",
    tokenUrl: "https://oauth.henau.edu.cn/oauth2_server/open_access_token",
    userInfoUrl: "https://oauth.henau.edu.cn/oauth2_server/open_userinfo",
    scopes: ["henauapi_login"],
    pkce: false,
    disableProviderLogout: true,
    getToken: ({ code }) => exchangeHenauCode(code, config),
    accountSubject: ({ tokens, profile }) => {
      const tokenSubject = requireHenauOpenId(tokens.raw);
      const profileSubject = requireHenauOpenId(profile);
      if (tokenSubject !== profileSubject) throw new Error("HENAU token and userinfo subjects do not match");
      return profileSubject;
    },
    getUserInfo: (tokens) => fetchHenauProfile(tokens.accessToken ?? ""),
    mapProfileToUser: (profile) => ({
      name: typeof profile.user_name === "string" ? profile.user_name.trim() : "",
      email: henauLocalIdentityEmail(requireHenauOpenId(profile)),
      emailVerified: false,
    }),
  };
}
