import { readFile } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { Value } from 'typebox/value';
import { describe, expect, it } from 'vitest';
import { isolatedDatabase } from '../../../scripts/isolated-database.mjs';
import { seedFixture, type SeedFixture } from './seed.js';

describe('stage03 fixture persistence', () => {
  it('keeps a historical snapshot readable after every referenced catalog row is archived', async () => {
    await isolatedDatabase('fixture', async (databaseUrl: string) => {
      const pool = new pg.Pool({ connectionString: databaseUrl });
      try {
        await migrate(drizzle(pool), { migrationsFolder: 'packages/db/migrations' });
        const fixture = JSON.parse(await readFile('fixtures/stage03.json', 'utf8')) as SeedFixture;
        await seedFixture(pool, fixture);
        const preview = JSON.parse(await readFile('fixtures/preview-catalog.json', 'utf8')) as SeedFixture;
        await seedFixture(pool, preview);
        const counts = await pool.query(`SELECT
          (SELECT count(*)::int FROM campuses WHERE school_id='00000000-0000-4000-8000-000000000001' AND enabled AND archived_at IS NULL) campuses,
          (SELECT count(*)::int FROM canteens) canteens,
          (SELECT count(*)::int FROM stalls) stalls,
          (SELECT count(*)::int FROM dishes) dishes,
          (SELECT count(*)::int FROM offerings) offerings,
          (SELECT count(*)::int FROM favorites) favorites`);
        expect(counts.rows[0]).toEqual({ campuses: 3, canteens: 9, stalls: 41, dishes: 105, offerings: 149, favorites: 2 });
        const result = await pool.query(`SELECT ml.*, o.archived_at offering_archived_at, d.archived_at dish_archived_at,
          st.archived_at stall_archived_at, f.archived_at floor_archived_at, c.archived_at canteen_archived_at,
          ca.archived_at campus_archived_at
          FROM meal_logs ml JOIN offerings o ON o.id=ml.offering_id JOIN dishes d ON d.id=o.dish_id
          JOIN stalls st ON st.id=o.stall_id JOIN floors f ON f.id=st.floor_id
          JOIN canteens c ON c.id=f.canteen_id JOIN campuses ca ON ca.id=c.campus_id
          WHERE ml.id='00000000-0000-4000-8000-000000001100'`);
        expect(result.rowCount).toBe(1);
        expect(result.rows[0]).toMatchObject({
          id: '00000000-0000-4000-8000-000000001100',
          source: 'manual',
          acceptance_id: null,
          snapshot: { schemaVersion: 1, priceSource: 'historical', offering: { dishName: '归档前菜品' } },
        });
        expect(result.rows[0].revision).toBeGreaterThanOrEqual(1);
        expect(result.rows[0].occurred_at).toBeInstanceOf(Date);
        expect(result.rows[0].recorded_at).toBeInstanceOf(Date);
        expect(result.rows[0].snapshot.offering.dishName).toBe('归档前菜品');
        expect(result.rows[0].snapshot.priceSource).toBe('historical');
        for (const key of ['offering_archived_at', 'dish_archived_at', 'stall_archived_at', 'floor_archived_at', 'canteen_archived_at', 'campus_archived_at']) {
          expect(result.rows[0][key]).toBeInstanceOf(Date);
        }
      } finally {
        await pool.end();
      }
    });
  });
});
