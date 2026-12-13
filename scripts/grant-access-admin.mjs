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

const [rawEmail, rawUsername, ...extra] = process.argv.slice(2);
const email = rawEmail ? normalizeEmail(rawEmail) : null;
const username = rawUsername ? normalizeAdminUsername(rawUsername) : null;
const { DATABASE_URL, SCHOOL_ID } = process.env;
if (!DATABASE_URL || !SCHOOL_ID || !email || !username || extra.length) {
  throw new Error('Usage: DATABASE_URL=... SCHOOL_ID=... node scripts/grant-access-admin.mjs <email> <admin-username>');
}

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  const account = await client.query(
    `SELECT u.id FROM auth_user au
     JOIN auth_account aa ON aa.user_id=au.id AND aa.account_id=au.id AND aa.provider_id='credential' AND aa.password IS NOT NULL
     JOIN users u ON u.auth_user_id=au.id
     JOIN schools s ON s.id=u.school_id
     WHERE au.email=$1 AND au.id LIKE 'admin-%' AND u.school_id=$2
       AND u.enabled AND s.enabled AND s.archived_at IS NULL
     FOR SHARE OF au, aa, u`,
    [adminIdentityEmail(username), SCHOOL_ID],
  );
  const user = account.rows[0];
  if (!user) throw new Error('Admin credential is missing for this username and school');
  const grant = await client.query(
    'SELECT 1 FROM admin_grants WHERE user_id=$1 AND school_id=$2 AND revoked_at IS NULL LIMIT 1 FOR SHARE',
    [user.id, SCHOOL_ID],
  );
  if (!grant.rowCount) throw new Error('Admin grant is missing or revoked');
  await client.query(
    `INSERT INTO admin_access_identities(email,school_id,user_id) VALUES($1,$2,$3)
     ON CONFLICT(email) DO UPDATE SET school_id=EXCLUDED.school_id,user_id=EXCLUDED.user_id`,
    [email, SCHOOL_ID, user.id],
  );
  await client.query('COMMIT');
  process.stdout.write(`Granted Cloudflare Access for ${email} to admin ${username}.\n`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
