import { randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import pg from 'pg';

try { loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }

/** Create and drop only the unique database owned by this invocation. */
export async function isolatedDatabase(label, action) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const name = `stage03_${label}_${randomUUID().replaceAll('-', '')}`;
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('Invalid test database name');
  const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${name}`;
    return await action(url.toString());
  } finally {
    try { if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); }
    finally { await admin.end(); }
  }
}
