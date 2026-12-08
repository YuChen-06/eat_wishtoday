import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

export default async function setup() {
  const configured = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!configured) throw new Error('TEST_DATABASE_URL or DATABASE_URL is required for integration tests');
  const database = `eat_integration_${randomUUID().replaceAll('-', '')}`;
  const target = new URL(configured);
  const adminUrl = new URL(configured);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Pool({ connectionString: adminUrl.href });
  let created = false;
  const cleanup = async () => {
    try { if (created) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`); }
    finally { await admin.end(); }
  };
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    target.pathname = `/${database}`;
    const pool = new pg.Pool({ connectionString: target.href });
    try { await migrate(drizzle(pool), { migrationsFolder: 'packages/db/migrations' }); }
    finally { await pool.end(); }
    process.env.TEST_DATABASE_URL = target.href;
    return cleanup;
  } catch (error) { await cleanup(); throw error; }
}
