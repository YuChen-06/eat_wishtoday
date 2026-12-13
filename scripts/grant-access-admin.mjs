import { createHash } from 'node:crypto';
import pg from 'pg';

// Keep normalization and the synthetic identity email in sync with
// apps/api/src/auth/admin-credentials.ts.
function normalizeAdminUsername(input) {
  const username = input.normalize('NFKC').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,63}$/.test(username) ? username : null;
}

function adminIdentityEmail(username) {
  return `admin-${createHash('sha256').update(username).digest('hex')}@identity.invalid`;
}

function normalizeEmail(value) {
  const email = value.trim().toLowerCase();
  return email.length >= 3 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function normalizeDisplayName(value) {
  const name = value.normalize('NFKC').trim();
  return name.length >= 1 && name.length <= 80 && !/[\0\r\n]/.test(name) ? name : null;
}

const [command, ...args] = process.argv.slice(2);
const { DATABASE_URL, SCHOOL_ID } = process.env;
const usage = `Usage:
  node scripts/grant-access-admin.mjs list
  node scripts/grant-access-admin.mjs grant <email> <admin-username>
  node scripts/grant-access-admin.mjs grant <email> <display-name> --create
  node scripts/grant-access-admin.mjs revoke <email> [--grants]

DATABASE_URL and SCHOOL_ID must be set. --create makes an Access-only admin
without a password credential. --grants also revokes live grants on revoke.`;

if (!DATABASE_URL || !SCHOOL_ID) throw new Error(usage);

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

async function liveGrant(userId) {
  const result = await client.query(
    'SELECT 1 FROM admin_grants WHERE user_id=$1 AND school_id=$2 AND revoked_at IS NULL LIMIT 1 FOR SHARE',
    [userId, SCHOOL_ID],
  );
  return result.rowCount > 0;
}

async function passwordAdmin(username) {
  const result = await client.query(
    `SELECT u.id FROM auth_user au
     JOIN auth_account aa ON aa.user_id=au.id AND aa.account_id=au.id AND aa.provider_id='credential' AND aa.password IS NOT NULL
     JOIN users u ON u.auth_user_id=au.id
     JOIN schools s ON s.id=u.school_id
     WHERE au.email=$1 AND au.id LIKE 'admin-%' AND u.school_id=$2
       AND u.enabled AND s.enabled AND s.archived_at IS NULL
     FOR SHARE OF au, aa, u`,
    [adminIdentityEmail(username), SCHOOL_ID],
  );
  return result.rows[0] ?? null;
}

try {
  await client.query('BEGIN');
  const school = await client.query('SELECT id,name FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL FOR SHARE', [SCHOOL_ID]);
  if (!school.rowCount) throw new Error('Configured SCHOOL_ID is missing, disabled or archived');
  const schoolName = school.rows[0].name;

  if (command === 'list') {
    if (args.length) throw new Error(usage);
    const rows = await client.query(
      `SELECT ai.email,u.id AS "userId",u.nickname,
              EXISTS(SELECT 1 FROM admin_grants g WHERE g.user_id=u.id AND g.school_id=ai.school_id AND g.revoked_at IS NULL) AS "liveGrant"
       FROM admin_access_identities ai JOIN users u ON u.id=ai.user_id AND u.school_id=ai.school_id
       WHERE ai.school_id=$1 ORDER BY ai.email`,
      [SCHOOL_ID],
    );
    if (!rows.rowCount) process.stdout.write(`No Cloudflare Access admins mapped for ${schoolName}.\n`);
    for (const row of rows.rows) process.stdout.write(`${row.email}\t${row.nickname}\t${row.userId}\tlive-grant=${row.liveGrant}\n`);
  } else if (command === 'grant') {
    const grants = args.filter(value => value === '--create');
    const positional = args.filter(value => value !== '--create');
    if (positional.length !== 2 || grants.length > 1) throw new Error(usage);
    const email = normalizeEmail(positional[0]);
    if (!email) throw new Error('Invalid email address');
    let user;
    if (grants.length) {
      const displayName = normalizeDisplayName(positional[1]);
      if (!displayName) throw new Error('Invalid display name');
      const existing = await client.query(
        'SELECT u.id FROM admin_access_identities ai JOIN users u ON u.id=ai.user_id AND u.school_id=ai.school_id WHERE ai.email=$1 AND ai.school_id=$2 FOR SHARE OF u',
        [email, SCHOOL_ID],
      );
      if (existing.rowCount) {
        user = existing.rows[0];
      } else {
        const created = await client.query(
          'INSERT INTO users(school_id,nickname) SELECT id,$2 FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL RETURNING id',
          [SCHOOL_ID, displayName],
        );
        if (!created.rowCount) throw new Error('School is unavailable');
        user = created.rows[0];
      }
      if (!(await liveGrant(user.id))) {
        const inserted = await client.query(
          "INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind) SELECT $1,id,$2,'school' FROM roles WHERE code='catalog_manager' RETURNING id",
          [user.id, SCHOOL_ID],
        );
        if (!inserted.rowCount) throw new Error('Catalog manager role is missing');
      }
      await client.query(
        `INSERT INTO admin_access_identities(email,school_id,user_id) VALUES($1,$2,$3)
         ON CONFLICT(email) DO UPDATE SET school_id=EXCLUDED.school_id,user_id=EXCLUDED.user_id`,
        [email, SCHOOL_ID, user.id],
      );
      process.stdout.write(`Created or reused Access-only admin ${positional[1]} for ${email} in ${schoolName}.\n`);
    } else {
      const username = normalizeAdminUsername(positional[1]);
      if (!username) throw new Error('Invalid admin username');
      user = await passwordAdmin(username);
      if (!user) throw new Error('Admin credential is missing for this username and school; use --create for an Access-only admin');
      if (!(await liveGrant(user.id))) throw new Error('Admin grant is missing or revoked');
      await client.query(
        `INSERT INTO admin_access_identities(email,school_id,user_id) VALUES($1,$2,$3)
         ON CONFLICT(email) DO UPDATE SET school_id=EXCLUDED.school_id,user_id=EXCLUDED.user_id`,
        [email, SCHOOL_ID, user.id],
      );
      process.stdout.write(`Granted Cloudflare Access for ${email} to admin ${username}.\n`);
    }
  } else if (command === 'revoke') {
    const revokeGrants = args.includes('--grants');
    const positional = args.filter(value => value !== '--grants');
    const email = positional.length === 1 ? normalizeEmail(positional[0]) : null;
    if (!email) throw new Error(usage);
    const mapping = await client.query(
      'DELETE FROM admin_access_identities WHERE email=$1 AND school_id=$2 RETURNING user_id',
      [email, SCHOOL_ID],
    );
    if (!mapping.rowCount) throw new Error('No Access admin is mapped to this email');
    if (revokeGrants) {
      await client.query(
        'UPDATE admin_grants SET revoked_at=now() WHERE user_id=$1 AND school_id=$2 AND revoked_at IS NULL',
        [mapping.rows[0].user_id, SCHOOL_ID],
      );
    }
    process.stdout.write(`Revoked Cloudflare Access for ${email} in ${schoolName}${revokeGrants ? ' and its live grants' : ''}.\n`);
  } else {
    throw new Error(usage);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
