import { createHash } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';
export function createDb(databaseUrl:string) {
  const pool = new pg.Pool({connectionString:databaseUrl,max:10});
  return {db:drizzle(pool,{schema}),pool};
}
export { schema };
export function databaseTargetFingerprint(databaseUrl: string, schoolId: string | undefined) {
  const target = new URL(databaseUrl);
  return createHash('sha256').update(JSON.stringify({ host: target.hostname, port: target.port, database: target.pathname, schoolId: schoolId ?? null })).digest('hex').slice(0, 20);
}
export * from './schema.js';
