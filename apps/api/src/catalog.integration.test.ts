import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from './app.js';

// This suite creates and removes only its own catalog, never truncates a shared database.
describe('catalog cursor, availability and historical prices', () => {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL });
  const schoolId = randomUUID(), campusId = randomUUID(), canteenId = randomUUID(), floorId = randomUUID(), stallId = randomUUID();
  const offerings = Array.from({ length: 4 }, () => `f0000000${randomUUID().slice(8)}`).sort();
  const dishes = offerings.map(() => randomUUID());
  const at = '2026-10-08T04:00:00.000Z';
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => {
    await pool.query('INSERT INTO schools(id,code,name,timezone) VALUES($1,$2,$3,$4)', [schoolId, schoolId, 'Catalog test', 'Asia/Shanghai']);
    await pool.query('INSERT INTO campuses(id,school_id,slug,name) VALUES($1,$2,$3,$4)', [campusId, schoolId, 'test', 'Test campus']);
    await pool.query('INSERT INTO canteens(id,school_id,campus_id,slug,name) VALUES($1,$2,$3,$4,$5)', [canteenId, schoolId, campusId, 'test', 'Test canteen']);
    await pool.query('INSERT INTO floors(id,school_id,canteen_id,label) VALUES($1,$2,$3,$4)', [floorId, schoolId, canteenId, '1']);
    await pool.query('INSERT INTO stalls(id,school_id,floor_id,slug,name) VALUES($1,$2,$3,$4,$5)', [stallId, schoolId, floorId, 'test', 'Test stall']);
    for (let i = 0; i < offerings.length; i++) {
      await pool.query('INSERT INTO dishes(id,school_id,name,canonical_key) VALUES($1,$2,$3,$4)', [dishes[i], schoolId, `Dish ${i}`, `dish-${i}`]);
      await pool.query('INSERT INTO offerings(id,school_id,dish_id,stall_id) VALUES($1,$2,$3,$4)', [offerings[i], schoolId, dishes[i], stallId]);
      // First row closed, two open, last has unknown schedule.
      if (i < 3) await pool.query('INSERT INTO offering_schedules(offering_id,weekday,start_minute,end_minute,overnight) VALUES($1,4,0,1440,false)', [offerings[i]]);
    }
    await pool.query("INSERT INTO availability_exceptions(offering_id,local_date,start_minute,end_minute,kind) VALUES($1,'2026-10-08',0,1440,'closed')", [offerings[0]]);
    await pool.query("INSERT INTO price_history(offering_id,amount,currency,valid_from,valid_until) VALUES($1,8.50,'CNY','2026-01-01','2026-10-08T04:00:00Z'),($1,9.50,'CNY','2026-10-08T04:00:00Z','2026-10-09')", [offerings[1]]);
    app = createApp({ pool, schoolId });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await pool.query('DELETE FROM price_history WHERE offering_id=ANY($1::uuid[])', [offerings]);
    await pool.query('DELETE FROM availability_exceptions WHERE offering_id=ANY($1::uuid[])', [offerings]);
    await pool.query('DELETE FROM offering_schedules WHERE offering_id=ANY($1::uuid[])', [offerings]);
    await pool.query('DELETE FROM offerings WHERE school_id=$1', [schoolId]);
    await pool.query('DELETE FROM dishes WHERE school_id=$1', [schoolId]);
    for (const table of ['stalls', 'floors', 'canteens', 'campuses']) await pool.query(`DELETE FROM ${table} WHERE school_id=$1`, [schoolId]);
    await pool.query('DELETE FROM schools WHERE id=$1', [schoolId]);
    await pool.end();
  });
  const catalog = async (query: string) => app.inject({ method: 'GET', url: `/api/v1/offerings?${query}` });
  it('filters availability before pagination and freezes implicit evaluation time', async () => {
    const first = await catalog(`at=${at}&available=true&limit=1`);
    expect(first.statusCode).toBe(200);
    expect(first.json().items.map((item: any) => item.id)).toEqual([offerings[1]]);
    expect(first.json().nextCursor).toBeTypeOf('string');
    const second = await catalog(`available=true&limit=1&cursor=${first.json().nextCursor}`);
    expect(second.statusCode).toBe(200);
    expect(second.json().items.map((item: any) => item.id)).toEqual([offerings[2]]);
    expect(second.json().nextCursor).toBeNull();
    const unavailable = await catalog(`at=${at}&available=false`);
    expect(unavailable.json().items.map((item: any) => item.availability)).toEqual(['unavailable', 'unknown']);
  });
  it('rejects malformed, changed-filter and changed-time cursors', async () => {
    const first = await catalog(`at=${at}&limit=1`);
    const cursor = first.json().nextCursor;
    for (const query of [`cursor=bogus`, `cursor=${cursor}&available=true`, `cursor=${cursor}&at=2026-10-09T04:00:00Z`, `cursor=${cursor}&campusId=${campusId}`]) {
      const result = await catalog(query);
      expect(result.statusCode).toBe(400);
      expect(result.json().code).toBe('invalid_cursor');
    }
  });
  it('selects half-open historical price intervals and preserves unknown gaps', async () => {
    const query = `dishId=${dishes[1]}`;
    expect((await catalog(`${query}&at=2026-10-08T03:59:59Z`)).json().items[0].price).toBe('8.50');
    expect((await catalog(`${query}&at=${at}`)).json().items[0].price).toBe('9.50');
    expect((await catalog(`${query}&at=2026-10-10T04:00:00Z`)).json().items[0].price).toBeNull();
  });
  it('keeps every publicly listed Offering readable through its public detail route', async () => {
    const listed = await catalog(`at=${at}&limit=100`);
    expect(listed.statusCode).toBe(200);
    const items = listed.json().items as Array<{ id: string }>;
    expect(items).toHaveLength(4);
    const details = await Promise.all(items.map(item => app.inject({ url: `/api/v1/offerings/${item.id}` })));
    expect(details.map(response => response.statusCode)).toEqual(items.map(() => 200));
    expect(details.map(response => response.json().offering.id)).toEqual(items.map(item => item.id));
  });
  it('rejects cursors after catalog revision changes', async () => {
    const first = await catalog(`at=${at}&limit=1`);
    await pool.query('UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$1', [schoolId]);
    expect((await catalog(`cursor=${first.json().nextCursor}`)).statusCode).toBe(400);
  });

  it('keeps bootstrap and every batch of a listing on their starting database snapshots', async () => {
    await pool.query(`WITH added AS (
      INSERT INTO dishes(school_id,name,canonical_key)
      SELECT $1, 'Unscheduled', 'snapshot-' || batch FROM generate_series(1,200) batch
      RETURNING id
    ) INSERT INTO offerings(id,school_id,dish_id,stall_id)
      SELECT ('00000001-' || substring(id::text from 10))::uuid,$1,id,$2 FROM added`, [schoolId, stallId]);
    const initial = (await pool.query('SELECT catalog_revision FROM schools WHERE id=$1', [schoolId])).rows[0].catalog_revision;
    const readPool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL, max: 1 });
    const client = await readPool.connect();
    client.release();
    const query = client.query.bind(client);
    let publishCampus = true;
    let batches = 0;
    async function readAndPublish(sql: string, params?: unknown[]) {
      const result = await query(sql, params);
      if (publishCampus && sql.startsWith('SELECT id,name,timezone,catalog_revision')) {
        await pool.query('WITH changed AS (UPDATE campuses SET name=$2 WHERE id=$1) UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$3', [campusId, 'Renamed campus', schoolId]);
      }
      if (sql.startsWith('SELECT o.id,o.school_id') && ++batches === 1) {
        await pool.query('WITH changed AS (UPDATE dishes SET name=$2 WHERE id=$1) UPDATE schools SET catalog_revision=catalog_revision+1 WHERE id=$3', [dishes[1], 'Renamed dish', schoolId]);
      }
      return result;
    }
    const interception = vi.spyOn(client, 'query').mockImplementation(((sql: string, params?: unknown[], callback?: (error: Error | null, result?: pg.QueryResult) => void) => {
      const result = readAndPublish(sql, params);
      if (!callback) return result;
      void result.then(rows => callback(null, rows), error => callback(error));
    }) as typeof client.query);
    const snapshotApp = createApp({ pool: readPool, schoolId });
    try {
      const bootstrap = await snapshotApp.inject('/api/v1/bootstrap');
      expect(bootstrap.statusCode, bootstrap.body).toBe(200);
      expect(bootstrap.json()).toMatchObject({ catalogRevision: String(initial), campuses: [{ id: campusId, name: 'Test campus' }] });
      publishCampus = false;
      const listed = await snapshotApp.inject(`/api/v1/offerings?at=${at}&available=true&limit=1`);
      expect(listed.statusCode, listed.body).toBe(200);
      expect(batches).toBe(2);
      expect(listed.json()).toMatchObject({ catalogRevision: String(Number(initial) + 1), items: [{ id: offerings[1], dishName: 'Dish 1' }] });
      const current = await catalog(`at=${at}&available=true&limit=1`);
      expect(current.json()).toMatchObject({ catalogRevision: String(Number(initial) + 2), items: [{ id: offerings[1], dishName: 'Renamed dish' }] });
      expect((await catalog(`available=true&limit=1&cursor=${listed.json().nextCursor}`)).statusCode).toBe(400);
    } finally {
      interception.mockRestore();
      await snapshotApp.close();
      await readPool.end();
    }
  });
});
