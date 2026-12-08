import pg from 'pg';

const HELP = 'npm run ops -- status|catalog:stats|offering:get <id>|quality:list|submissions:list [--school <uuid>] [--status pending|accepted|rejected] [--limit 1..100] [--json]';
function parse(args) {
  const [command, ...rest] = args;
  const options = { command, positional: [], json: false, limit: 50 };
  for (let i = 0; i < rest.length; i++) {
    const value = rest[i];
    if (value === '--json') options.json = true;
    else if (value === '--school') options.school = rest[++i];
    else if (value === '--status') options.status = rest[++i];
    else if (value === '--limit') options.limit = Number(rest[++i]);
    else if (value.startsWith('--')) throw new Error(`Unknown option: ${value}`);
    else options.positional.push(value);
  }
  if (!['status','catalog:stats','offering:get','quality:list','submissions:list'].includes(command)) throw new Error(HELP);
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100) throw new Error('--limit must be 1..100');
  if (options.status && !['pending','accepted','rejected'].includes(options.status)) throw new Error('--status must be pending, accepted, or rejected');
  if (command === 'offering:get' && options.positional.length !== 1) throw new Error('offering:get requires one offering id');
  if (command !== 'offering:get' && options.positional.length) throw new Error('Unexpected positional argument');
  return options;
}
export { parse as parseOpsArgs };

async function run(client, options) {
  await client.query('BEGIN READ ONLY');
  try {
    const schools = await client.query('SELECT id,code,name FROM schools WHERE enabled AND archived_at IS NULL AND ($1::uuid IS NULL OR id=$1) ORDER BY id', [options.school ?? null]);
    if (!schools.rowCount) throw new Error('No enabled school matches --school');
    if (!options.school && schools.rowCount > 1) throw new Error('Multiple schools exist; pass --school <uuid>');
    const school = schools.rows[0];
    let result;
    if (options.command === 'status') {
      const r = await client.query('SELECT current_database() AS database,version() AS server,now() AS observed_at,(SELECT catalog_revision FROM schools WHERE id=$1) AS catalog_revision', [school.id]);
      result = { school: { id: school.id, code: school.code, name: school.name }, database: r.rows[0].database, serverVersion: r.rows[0].server.match(/PostgreSQL [^ ]+/)?.[0] ?? 'PostgreSQL', observedAt: r.rows[0].observed_at, catalogRevision: r.rows[0].catalog_revision };
    } else if (options.command === 'catalog:stats') {
      const r = await client.query(`SELECT (SELECT count(*)::int FROM campuses WHERE school_id=$1 AND enabled AND archived_at IS NULL) campuses,(SELECT count(*)::int FROM stalls WHERE school_id=$1 AND enabled AND archived_at IS NULL) stalls,(SELECT count(*)::int FROM dishes WHERE school_id=$1 AND enabled AND archived_at IS NULL) dishes,(SELECT count(*)::int FROM offerings WHERE school_id=$1 AND enabled AND archived_at IS NULL) offerings,(SELECT catalog_revision FROM schools WHERE id=$1) catalog_revision`, [school.id]);
      result = { school: { id: school.id, code: school.code, name: school.name }, ...r.rows[0] };
    } else if (options.command === 'offering:get') {
      const r = await client.query(`SELECT o.id,o.pricing_mode AS "pricingMode",o.enabled,d.name AS "dishName",st.name AS "stallName",ca.name AS "campusName",cn.name AS "canteenName",f.label AS "floorLabel",p.amount AS "currentPrice",p.currency FROM offerings o JOIN dishes d ON d.id=o.dish_id AND d.school_id=o.school_id JOIN stalls st ON st.id=o.stall_id AND st.school_id=o.school_id JOIN floors f ON f.id=st.floor_id JOIN canteens cn ON cn.id=f.canteen_id JOIN campuses ca ON ca.id=cn.campus_id LEFT JOIN LATERAL(SELECT amount,currency FROM price_history WHERE offering_id=o.id AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1)p ON true WHERE o.school_id=$1 AND o.id=$2`, [school.id, options.positional[0]]);
      if (!r.rowCount) throw new Error('Offering not found');
      result = r.rows[0];
    } else if (options.command === 'quality:list') {
      const r = await client.query(`(SELECT 'offering_no_current_price' AS rule,'offering' AS resource_type,o.id AS resource_id,d.name||' · '||st.name AS summary FROM offerings o JOIN dishes d ON d.id=o.dish_id JOIN stalls st ON st.id=o.stall_id WHERE o.school_id=$1 AND o.enabled AND o.archived_at IS NULL AND o.pricing_mode='fixed' AND NOT EXISTS(SELECT 1 FROM price_history p WHERE p.offering_id=o.id AND p.valid_from<=now() AND (p.valid_until IS NULL OR p.valid_until>now()))) UNION ALL (SELECT 'stall_no_wayfinding','stall',st.id,st.name FROM stalls st WHERE st.school_id=$1 AND st.enabled AND st.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM stall_media sm WHERE sm.school_id=$1 AND sm.stall_id=st.id)) ORDER BY rule,resource_id LIMIT $2`, [school.id, options.limit]);
      result = r.rows;
    } else {
      const r = await client.query(`SELECT s.id,s.kind,s.status,s.stall_id AS "stallId",s.offering_id AS "offeringId",left(s.message,160) AS summary,s.created_at AS "createdAt" FROM submissions s WHERE s.school_id=$1 AND s.status=$2 ORDER BY s.created_at DESC,s.id DESC LIMIT $3`, [school.id, options.status ?? 'pending', options.limit]);
      result = r.rows;
    }
    await client.query('COMMIT');
    return result;
  } catch (error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let pool;
  try {
    const options = parse(process.argv.slice(2));
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, application_name: 'eat-ops-readonly' });
    const client=await pool.connect();let result;try{result=await run(client,options);}finally{client.release();}
    process.stdout.write(options.json ? `${JSON.stringify(result)}\n` : `${JSON.stringify(result, null, 2)}\n`);
  } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : 'Ops query failed'}\n`); process.exitCode = 1; }
  finally { await pool?.end(); }
}
