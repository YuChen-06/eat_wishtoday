import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { fromNodeHeaders } from "better-auth/node";
import type pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { auth_account, auth_session, auth_user, auth_verification } from "@eat/db";
import { createHenauProvider, henauProviderConfig } from "./henau-provider.js";
import { grantExists } from "./permissions.js";

export type AuthConfig = NonNullable<ReturnType<typeof authConfig>>;

export function authConfig(env: NodeJS.ProcessEnv = process.env) {
  const henau = env.HENAU_ADMIN_SIGN_IN === "true" ? henauProviderConfig(env) : null;
  const secret = env.BETTER_AUTH_SECRET;
  const baseURL = env.BETTER_AUTH_URL;
  if (!secret || secret.length < 32 || !baseURL) return null;
  const parsedURL = new URL(baseURL);
  const production = env.NODE_ENV === "production";
  if (production && parsedURL.protocol !== "https:") throw new Error("BETTER_AUTH_URL must use HTTPS in production");
  const trustedOrigins = (env.AUTH_TRUSTED_ORIGINS ?? parsedURL.origin).split(",").map((value) => {
    const origin = new URL(value.trim());
    if (origin.origin !== value.trim() || !["http:", "https:"].includes(origin.protocol)) throw new Error("AUTH_TRUSTED_ORIGINS must contain exact HTTP(S) origins");
    return origin.origin;
  });
  if (production && trustedOrigins.some((value) => {
    const origin = new URL(value);
    return origin.protocol !== "https:" || origin.hostname === "localhost" || origin.hostname.endsWith(".localhost") || origin.hostname === "127.0.0.1" || origin.hostname === "[::1]";
  })) throw new Error("Production AUTH_TRUSTED_ORIGINS must use HTTPS and exclude loopback origins");
  if (!trustedOrigins.includes(parsedURL.origin)) trustedOrigins.push(parsedURL.origin);
  const secureCookies = production || parsedURL.protocol === "https:" || trustedOrigins.some(value => new URL(value).protocol === "https:");
  const trustedProxies = (env.TRUSTED_PROXY_IPS ?? "").split(",").map(value => value.trim()).filter(Boolean);
  return { secret, baseURL: parsedURL.origin, secureCookies, trustedOrigins, trustedProxies, henau };
}

export function createAuth(pool: pg.Pool, config: AuthConfig) {
  const database = drizzle(pool);
  const stripHenauTokens = (account: { providerId?: string; accessToken?: string | null; refreshToken?: string | null; idToken?: string | null }) =>
    account.providerId === "henau" ? { data: { ...account, accessToken: null, refreshToken: null, idToken: null } } : undefined;

  return betterAuth({
    appName: "Eat WishToday",
    baseURL: config.baseURL,
    basePath: "/api/auth",
    secret: config.secret,
    trustedOrigins: config.trustedOrigins,
    database: drizzleAdapter(database, {
      provider: "pg",
      schema: { auth_user, auth_session, auth_account, auth_verification },
    }),
    user: {
      modelName: "auth_user",
      validateUserInfo: async ({ user, source }) => {
        if (source.action === "sign-in" && source.oauth?.providerId === "henau" && user.id) {
          const result = await pool.query(
            `SELECT 1 FROM users u JOIN schools s ON s.id=u.school_id WHERE u.auth_user_id=$1 AND u.enabled=true AND s.enabled=true AND s.archived_at IS NULL AND ${grantExists({ user: "u.id", school: "u.school_id" })}`,
            [user.id],
          );
          if (result.rowCount) return;
        }
        return { error: "admin_access_required" };
      },
    },
    session: { modelName: "auth_session", expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    account: { modelName: "auth_account", accountLinking: { disableImplicitLinking: true } },
    verification: { modelName: "auth_verification" },
    onAPIError: { errorURL: `${config.baseURL}/admin` },
    advanced: {
      disableOriginCheck: false,
      ...(config.trustedProxies.length ? { ipAddress: { trustedProxies: config.trustedProxies } } : {}),
      useSecureCookies: config.secureCookies,
      defaultCookieAttributes: { sameSite: "lax", httpOnly: true, secure: config.secureCookies, path: "/" },
    },
    databaseHooks: {
      account: {
        create: { before: async (account) => stripHenauTokens(account) },
        update: { before: async (account) => stripHenauTokens(account) },
      },
    },
    plugins: config.henau ? [genericOAuth({ config: [{ ...createHenauProvider(config.henau), disableSignUp: true }] })] : [],
  });
}

export async function authSession(auth: ReturnType<typeof createAuth>, headers: Record<string, string | string[] | undefined>) {
  return auth.api.getSession({ headers: fromNodeHeaders(headers) });
}
