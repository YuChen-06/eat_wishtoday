import type pg from "pg";
export type Principal = { id: string; schoolId: string };
export type Options = {
  databaseUrl?: string;
  pool?: pg.Pool;
  resolvePrincipal?: (request: any) => Principal | null;
  schoolId?: string;
  cloudflareAccess?: import("./auth/cloudflare-access.js").CloudflareAccess;
  adminPasswordAuthEnabled?: boolean;
};
export const problem = (
  request: any,
  status: number,
  title: string,
  detail: string,
  code: string,
  extra: Record<string, unknown> = {},
) => ({
  ...extra,
  type: "about:blank",
  title,
  status,
  detail,
  instance: request.url,
  requestId: request.id,
  code,
});
export function failure(
  statusCode: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return Object.assign(new Error(message), { statusCode, code, extra });
}
/** Runs `fn` in one transaction: commits on return, rolls back on throw, always releases the client. */
export async function withTx<T>(
  db: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
  options: { isolation?: "REPEATABLE READ" | "SERIALIZABLE"; readOnly?: boolean } = {},
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query(`BEGIN${options.isolation ? ` ISOLATION LEVEL ${options.isolation}` : ""}${options.readOnly ? " READ ONLY" : ""}`);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
export async function lock(client: any, scope: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    scope,
  ]);
}
export function etag(revision: number) {
  return `"${revision}"`;
}
export function checkIfMatch(request: any, current: number) {
  requireIfMatch(request);
  if (request.headers["if-match"] !== etag(current))
    throw failure(412, "revision_mismatch", "Revision precondition failed");
}
function requireIfMatch(request: any) {
  if (!request.headers["if-match"])
    throw failure(428, "if_match_required", "If-Match is required");
}
export type RouteContext = {
  db: () => pg.Pool;
  user: (request: any, reply: any) => Promise<Principal | null>;
};
