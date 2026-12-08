import type pg from "pg";
import type { Principal } from "../commands.js";

type Database = pg.Pool | pg.PoolClient;
export type Path = { campusId: string | null; canteenId: string | null; stallId: string | null };

/**
 * SQL `EXISTS(...)` that is true when `user` holds `permission` in `school`.
 * `user`, `school`, and scope values are SQL expressions (bind placeholders or column references).
 * With `scope`, school-wide grants always match and narrower grants must match their column.
 * `schoolWide` accepts only school-scoped grants. Omitting `permission` accepts any permission.
 */
export function grantExists(options: {
  user: string;
  school: string;
  permission?: string;
  scope?: { campus: string; canteen: string; stall: string };
  schoolWide?: boolean;
}) {
  const { user, school, permission, scope, schoolWide } = options;
  if (permission !== undefined && !/^[a-z][a-z._]*$/.test(permission)) throw new Error("Invalid permission code");
  const conditions = [`ag.user_id=${user}`, `ag.school_id=${school}`, "ag.revoked_at IS NULL"];
  if (permission !== undefined) conditions.push(`ap.code='${permission}'`);
  if (schoolWide) conditions.push("ag.scope_kind='school'");
  else if (scope)
    conditions.push(
      `(ag.scope_kind='school' OR (ag.scope_kind='campus' AND ag.campus_id=${scope.campus}) OR (ag.scope_kind='canteen' AND ag.canteen_id=${scope.canteen}) OR (ag.scope_kind='stall' AND ag.stall_id=${scope.stall}))`,
    );
  return `EXISTS(SELECT 1 FROM admin_grants ag JOIN role_permissions arp ON arp.role_id=ag.role_id JOIN permissions ap ON ap.id=arp.permission_id WHERE ${conditions.join(" AND ")})`;
}

async function check(db: Database, sql: string, values: unknown[]) {
  const { rows } = await db.query(`SELECT ${sql} AS ok`, values);
  return Boolean(rows[0]?.ok);
}

/**
 * The principal holds `permission` at `path` (school grants cover every path).
 * The matching grant row is share-locked, so inside a transaction a concurrent revoke waits for the commit.
 */
export async function allowed(db: Database, user: Principal, permission: string, path: Path) {
  const exists = grantExists({ user: "$1", school: "$2", permission, scope: { campus: "$3::uuid", canteen: "$4::uuid", stall: "$5::uuid" } });
  const { rowCount } = await db.query(`${exists.slice("EXISTS(".length, -1)} LIMIT 1 FOR SHARE OF ag`, [user.id, user.schoolId, path.campusId, path.canteenId, path.stallId]);
  return Boolean(rowCount);
}

/** The principal holds `permission` at any scope. */
export function hasPermission(db: Database, user: Principal, permission: string) {
  return check(db, grantExists({ user: "$1", school: "$2", permission }), [user.id, user.schoolId]);
}

/** The principal holds `permission` through a school-wide grant. */
export function hasSchoolPermission(db: Database, user: Principal, permission: string) {
  return check(db, grantExists({ user: "$1", school: "$2", permission, schoolWide: true }), [user.id, user.schoolId]);
}
