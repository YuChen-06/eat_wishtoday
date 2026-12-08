import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import pg from 'pg';
import { createApp } from '../apps/api/src/app.js';
import { seedFixture } from '../packages/db/src/seed.js';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from '../packages/db/src/index.js';
import { isolatedDatabase } from './isolated-database.mjs';

const schoolId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000001000';
const campusId = '00000000-0000-4000-8000-000000000011';
const at = '2026-10-12T04:00:00Z';
const samples = 20;
async function main() {
  await isolatedDatabase('benchmark', async (databaseUrl: string) => {
    const { db, pool } = createDb(databaseUrl);
    let app: ReturnType<typeof createApp> | undefined;
    try {
      await migrate(db, { migrationsFolder: 'packages/db/migrations' });
      await seedFixture(pool, JSON.parse(await readFile('fixtures/stage03.json', 'utf8')));
      // Disposable synthetic history exercises pagination without changing development business data.
      await pool.query(`INSERT INTO meal_logs(school_id,user_id,source,snapshot,occurred_at) SELECT $1,$2,'manual',$3::jsonb,'2026-10-12T04:00:00Z'::timestamptz - n * interval '1 minute' FROM generate_series(1,120) n`, [schoolId, userId, JSON.stringify({ schemaVersion: 1, schoolId, offering: null, label: 'Benchmark meal', price: '8.50', currency: 'CNY', priceSource: 'user-entered', timezone: 'Asia/Shanghai', localDate: '2026-10-12' })]);
      let queries = 0;
      let statements: Array<{ sql: string; parameters: any[] }> = [];
      const measuredStatements: Record<string, { sql: string; parameters: any[] }> = {};
      const countedPool = new Proxy(pool, { get(target, property) {
        if (property === 'query') return (...args: any[]) => { queries++; statements.push({ sql: args[0], parameters: args[1] ?? [] }); return (target.query as any)(...args); };
        const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value;
      }});
      app = createApp({ pool: countedPool, schoolId, resolvePrincipal: () => ({ id: userId, schoolId }) });
      const origin = await app.listen({ host: '127.0.0.1', port: 0 });
      async function measure(path: string) {
        const timings: number[] = []; let bytes = 0; let count = 0; let body: any;
        for (let n = 0; n <= samples; n++) {
          queries = 0; statements = []; const start = performance.now(); const response = await fetch(origin + path);
          const payload = await response.text(); const elapsed = performance.now() - start;
          if (!response.ok) throw new Error(`Benchmark ${path} failed: ${response.status}`);
          body = JSON.parse(payload); bytes = Buffer.byteLength(payload); count = queries;
          if (n > 0) timings.push(elapsed);
        }
        measuredStatements[path] = statements[statements.length - 1];
        timings.sort((a, b) => a - b);
        return { samples, p50Ms: timings[9], p95Ms: timings[18], maxMs: timings[19], payloadBytes: bytes, queryCount: count, items: body.items?.length, nextCursor: body.nextCursor };
      }
      const bootstrap = await measure('/api/v1/bootstrap');
      const catalog = await measure(`/api/v1/offerings?campusId=${campusId}&at=${at}`);
      const available = await measure(`/api/v1/offerings?campusId=${campusId}&available=true&at=${at}`);
      const historyFirst = await measure('/api/v1/meal-logs?limit=50');
      const historyNext = await measure(`/api/v1/meal-logs?limit=50&cursor=${encodeURIComponent(historyFirst.nextCursor)}`);
      const insertTimings: number[] = [];
      for (let n = 0; n < samples; n++) {
        const start = performance.now();
        await pool.query(`INSERT INTO decision_events(school_id,user_id,operation_id,type,payload) VALUES($1,$2,$3,'candidate_drawn',$4)`, [schoolId, userId, randomUUID(), JSON.stringify({ benchmark: true })]);
        insertTimings.push(performance.now() - start);
      }
      insertTimings.sort((a,b) => a-b);
      const explains: Record<string, string[]> = {};
      for (const [name, path] of [
        ['catalog', `/api/v1/offerings?campusId=${campusId}&at=${at}`],
        ['available', `/api/v1/offerings?campusId=${campusId}&available=true&at=${at}`],
        ['historyFirst', '/api/v1/meal-logs?limit=50'],
        ['historyNext', `/api/v1/meal-logs?limit=50&cursor=${encodeURIComponent(historyFirst.nextCursor)}`],
      ]) {
        const { sql, parameters } = measuredStatements[path];
        const result = await pool.query('EXPLAIN (ANALYZE, BUFFERS) ' + sql, parameters);
        explains[name] = result.rows.map(row => row['QUERY PLAN']);
      }
      const chunks = [];
      for (const name of await readdir('apps/web/dist/assets')) {
        const path = `apps/web/dist/assets/${name}`;
        chunks.push({ name, bytes: (await stat(path)).size, gzipBytes: gzipSync(await readFile(path)).length });
      }
      const version = (await pool.query('SELECT version() AS version')).rows[0].version;
      const fixture = (await pool.query('SELECT (SELECT count(*)::int FROM schools) schools,(SELECT count(*)::int FROM campuses) campuses,(SELECT count(*)::int FROM dishes) dishes,(SELECT count(*)::int FROM offerings) offerings,(SELECT count(*)::int FROM meal_logs) meals')).rows[0];
      console.log(JSON.stringify({ generatedAt: new Date().toISOString(), scope: 'Development machine measurements; no production capacity claim. Loopback HTTP, 1 warmup + 20 sequential samples; queryCount counts PostgreSQL statements, not plan subqueries.', environment: { node: process.version, postgres: version, cpu: os.cpus()[0]?.model, cores: os.cpus().length, memoryGiB: Number((os.totalmem()/2**30).toFixed(2)), fixture }, measurements: { bootstrap, catalog, available, historyFirst, historyNext, eventInsert: { samples, p50Ms: insertTimings[9], p95Ms: insertTimings[18], maxMs: insertTimings[19], transaction: 'one committed INSERT per sample' }, chunks }, explains }, null, 2));
    } finally { if (app) await app.close(); await pool.end(); }
  });
}
void main().catch(error => { console.error(error.message); process.exitCode = 1; });
