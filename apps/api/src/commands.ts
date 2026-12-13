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
export function commandKey(request: any) {
  const key = request.headers["idempotency-key"];
  if (typeof key !== "string" || key.length < 8 || key.length > 128)
    throw failure(
      422,
      "idempotency_key_required",
      "Idempotency-Key must contain 8..128 characters",
    );
  return key;
}
export function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}
export function commandPayload(request: any) {
  return JSON.stringify(
    canonical({
      params: request.params ?? {},
      query: request.query ?? {},
      body: request.body ?? {},
      ifMatch: request.headers["if-match"] ?? null,
      ifNoneMatch: request.headers["if-none-match"] ?? null,
    }),
  );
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
export async function replayCommand(
  client: any,
  p: Principal,
  operation: string,
  key: string,
  digest: string,
) {
  await lock(client, JSON.stringify([p.schoolId, p.id, operation, key]));
  const r = await client.query(
    "SELECT digest,status_code,response,headers FROM command_receipts WHERE school_id=$1 AND user_id=$2 AND operation=$3 AND key=$4",
    [p.schoolId, p.id, operation, key],
  );
  if (!r.rowCount) return null;
  if (r.rows[0].digest !== digest)
    throw failure(
      409,
      "idempotency_key_reused",
      "Idempotency key reused with different payload",
    );
  return r.rows[0];
}
export async function saveCommand(
  client: any,
  p: Principal,
  operation: string,
  key: string,
  digest: string,
  statusCode: number,
  response: any,
  headers: Record<string, string> = {},
) {
  await client.query(
    "INSERT INTO command_receipts(school_id,user_id,operation,key,digest,status_code,response,headers) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      p.schoolId,
      p.id,
      operation,
      key,
      digest,
      statusCode,
      JSON.stringify(response ?? null),
      JSON.stringify(headers),
    ],
  );
}
export function replayReply(reply: any, receipt: any) {
  return reply
    .headers(receipt.headers)
    .status(receipt.status_code)
    .send(receipt.response);
}
export function etag(revision: number) {
  return `"${revision}"`;
}
export async function saveEvent(
  client: any,
  p: Principal,
  sessionId: string | undefined,
  operationId: string,
  type: string,
  payload: any,
) {
  await client.query(
    "INSERT INTO decision_events(school_id,user_id,session_id,operation_id,type,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (operation_id,type) DO NOTHING",
    [
      p.schoolId,
      p.id,
      sessionId ?? null,
      operationId,
      type,
      JSON.stringify(payload),
    ],
  );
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
