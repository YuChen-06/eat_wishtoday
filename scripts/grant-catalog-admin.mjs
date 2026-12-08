import pg from 'pg';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const [target, scope = 'school', resourceId] = process.argv.slice(2);
const { DATABASE_URL, SCHOOL_ID } = process.env;
const list = target === '--list';
if (!DATABASE_URL || !SCHOOL_ID || (!list && (!uuid.test(target ?? '') || !['school', 'campus', 'canteen', 'stall'].includes(scope) || (scope !== 'school' && !resourceId)))) {
  throw new Error('Usage: DATABASE_URL=... SCHOOL_ID=... node scripts/grant-catalog-admin.mjs --list | <user-id> [school|campus|canteen|stall] [resource-id]');
}
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  if (list) {
    const users = await client.query(
      `SELECT u.id,u.nickname FROM users u JOIN auth_account a ON a.user_id=u.auth_user_id
       WHERE a.provider_id='henau' AND u.school_id=$1 AND u.enabled=true ORDER BY u.nickname,u.id`,
      [SCHOOL_ID],
    );
    for (const user of users.rows) process.stdout.write(`${user.id}  ${user.nickname ?? '(无昵称)'}\n`);
    if (!users.rowCount) process.stdout.write('No HENAU-linked application users for this school\n');
  } else {
    await client.query('BEGIN');
    const user = await client.query(
      `SELECT u.id FROM users u
       WHERE u.id=$1 AND u.school_id=$2 AND u.enabled=true
         AND EXISTS (SELECT 1 FROM auth_account a WHERE a.user_id=u.auth_user_id AND a.provider_id='henau')
       FOR UPDATE`,
      [target, SCHOOL_ID],
    );
    if (!user.rowCount) throw new Error('No active HENAU-linked application user for this school');
    const scopeColumns = { campus: 'campus_id', canteen: 'canteen_id', stall: 'stall_id' };
    const scopeTables = { campus: 'campuses', canteen: 'canteens', stall: 'stalls' };
    const fields = { campus_id: null, canteen_id: null, stall_id: null };
    if (scope !== 'school') {
      const table = scopeTables[scope];
      const found = await client.query(`SELECT id FROM ${table} WHERE id=$1 AND school_id=$2`, [resourceId, SCHOOL_ID]);
      if (!found.rowCount) throw new Error('Scope resource does not exist in configured school');
      fields[scopeColumns[scope]] = resourceId;
    }
    await client.query(
      `INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind,campus_id,canteen_id,stall_id)
       SELECT $1,r.id,$2,$3,$4,$5,$6 FROM roles r WHERE r.code='catalog_manager'
       ON CONFLICT DO NOTHING`,
      [target, SCHOOL_ID, scope, fields.campus_id, fields.canteen_id, fields.stall_id],
    );
    await client.query('COMMIT');
    process.stdout.write(`Granted ${scope} catalog access to ${target}\n`);
  }
} catch (error) {
  if (!list) await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
