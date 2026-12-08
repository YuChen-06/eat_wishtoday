import type pg from "pg";
import { authSession, type createAuth } from "./server.js";
import type { Principal } from "../commands.js";
import { sendProblem } from "../problems.js";

type Auth = ReturnType<typeof createAuth>;

export async function getCurrentPrincipal(auth: Auth | null, pool: pg.Pool, headers: Record<string, string | string[] | undefined>): Promise<Principal | null> {
  if (!auth) return null;
  const session = await authSession(auth, headers);
  if (!session) return null;
  const profile = await pool.query(
    "SELECT u.id,u.school_id,EXISTS(SELECT 1 FROM auth_account a WHERE a.user_id=u.auth_user_id AND a.provider_id='henau') AS henau_linked FROM users u JOIN schools s ON s.id=u.school_id WHERE u.auth_user_id=$1 AND u.enabled=true AND s.enabled=true AND s.archived_at IS NULL",
    [session.user.id],
  );
  if (!profile.rowCount || !profile.rows[0].henau_linked) return null;
  return { id: profile.rows[0].id, schoolId: profile.rows[0].school_id };
}

export async function requireAuthenticatedUser(request: any, reply: any, resolve: () => Promise<Principal | null>): Promise<Principal | null> {
  const principal = await resolve();
  if (principal) return principal;
  sendProblem(request, reply, 401, "unauthenticated");
  return null;
}
