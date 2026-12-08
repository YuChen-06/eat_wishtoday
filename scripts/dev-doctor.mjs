import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { databaseTargetFingerprint } from '@eat/db';

export function runtimeIssues({ apiRevision, webRevision, expectedRevision, expectedTarget, apiTarget }) {
  const issues = [];
  if (!apiRevision || apiRevision !== webRevision) issues.push('Web/API build revision mismatch');
  if (apiRevision !== expectedRevision) issues.push('Preview does not match this checkout');
  if (!expectedTarget || expectedTarget !== apiTarget) issues.push('Preview API database target differs from local environment');
  return issues;
}

export function listenerMatches(host, port, addresses) {
  return host === '0.0.0.0'
    ? addresses.includes(`0.0.0.0:${port}`) || addresses.includes(`*:${port}`)
    : addresses.includes(`${host}:${port}`);
}

export function nodeVersionSupported(version) {
  const [major, minor] = version.split('.').map(Number);
  return major >= 24;
}

const failures = [];
const warnings = [];
const report = (label, ok, detail = '') => console.log(`${ok ? 'OK' : 'FAIL'} ${label}${detail ? `: ${detail}` : ''}`);
const warning = (label, detail) => { warnings.push(label); console.log(`WARN ${label}: ${detail}`); };

async function main() {
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim().split('.').map(Number);
  const supportedNode = nodeVersionSupported(process.versions.node);
  const supportedNpm = npm[0] >= 10;
  report('Node >=24', supportedNode, process.version);
  report('npm >=10', supportedNpm, npm.join('.'));
  if (!supportedNode) failures.push('Node version');
  if (!supportedNpm) failures.push('npm version');

  const keys = ['DATABASE_URL', 'SCHOOL_ID', 'BETTER_AUTH_URL', 'BETTER_AUTH_SECRET', 'AUTH_TRUSTED_ORIGINS'];
  if (process.env.HENAU_ADMIN_SIGN_IN === 'true') keys.push('HENAU_CLIENT_ID', 'HENAU_CLIENT_SECRET');
  for (const key of keys) {
    const present = Boolean(process.env[key]);
    report(`environment ${key}`, present);
    if (!present) failures.push(`${key} missing`);
  }
  const secretOk = (process.env.BETTER_AUTH_SECRET?.length ?? 0) >= 32;
  report('Better Auth secret length', secretOk);
  if (!secretOk) failures.push('Better Auth secret invalid');
  if (process.env.NODE_ENV !== 'development') failures.push('NODE_ENV must be development');
  const base = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL) : null;
  const origins = (process.env.AUTH_TRUSTED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const exactOrigins = origins.every(value => { try { const url = new URL(value); return url.origin === value && ['http:', 'https:'].includes(url.protocol); } catch { return false; } });
  const supportedHttpOrigins = exactOrigins && origins.every(value => { const url = new URL(value); return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); });
  const originOk = Boolean(base && origins.includes(base.origin) && exactOrigins && supportedHttpOrigins);
  report('exact development auth origins', originOk, origins.join(', '));
  if (!originOk) failures.push('Auth origins are invalid or include raw HTTP network hosts');

  const database = new URL(process.env.DATABASE_URL);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  let target;
  try {
    const health = await pool.query('SELECT current_database() AS database');
    const fixture = await pool.query('SELECT id,code FROM schools WHERE enabled=true AND archived_at IS NULL ORDER BY code');
    const migrations = await pool.query('SELECT count(*)::int AS count, max(created_at)::text AS latest FROM drizzle.__drizzle_migrations');
    const journal = JSON.parse(await readFile('packages/db/migrations/meta/_journal.json', 'utf8'));
    target = databaseTargetFingerprint(process.env.DATABASE_URL, process.env.SCHOOL_ID);
    const dbOk = health.rows[0].database === database.pathname.slice(1);
    const migrationOk = migrations.rows[0].count === journal.entries.length
      && migrations.rows[0].latest === String(journal.entries.at(-1)?.when);
    report('PostgreSQL connectivity and database identity', dbOk, health.rows[0].database);
    report('migration status', migrationOk, `${migrations.rows[0].count}/${journal.entries.length}`);
    report('synthetic school fixture', fixture.rows.map(row => row.code).join(',') === 'stage03-a,stage03-b', fixture.rows.map(row => row.code).join(', '));
    if (!dbOk || !migrationOk || fixture.rows.length !== 2) failures.push('Database state');
  } finally { await pool.end(); }

  const port = Number(process.env.PREVIEW_PORT ?? 58366);
  const host = process.env.PREVIEW_HOST ?? '127.0.0.1';
  const origin = `http://${['0.0.0.0', '::'].includes(host) ? '127.0.0.1' : host}:${port}`;
  const ss = execFileSync('ss', ['-H', '-ltn'], { encoding: 'utf8' });
  const addresses = ss.split('\n').map(line => line.trim().split(/\s+/)[3]).filter(Boolean).filter(address => address.endsWith(`:${port}`));
  const listening = listenerMatches(host, port, addresses);
  let previewApi;
  report('preview listener', listening, `${host}:${port}`);
  if (!listening) failures.push('Preview listener');
  try {
    const [apiResponse, pageResponse] = await Promise.all([
      fetch(`${origin}/api/v1/runtime`, { signal: AbortSignal.timeout(4000) }),
      fetch(origin, { signal: AbortSignal.timeout(4000) }),
    ]);
    const api = await apiResponse.json();
    previewApi = api;
    const html = await pageResponse.text();
    const webRevision = html.match(/name=["']build-revision["'] content=["']([^"']+)["']/)?.[1];
    const expectedRevision = `${execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()}${execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() ? '-dirty' : ''}`;
    const issues = runtimeIssues({ apiRevision: api.buildRevision, webRevision, expectedRevision, expectedTarget: target, apiTarget: api.databaseTarget });
    report('preview identity', !issues.length, `${api.buildRevision ?? 'missing'}; ${webRevision ?? 'missing'}`);
    if (issues.length) failures.push(...issues);
    if (base?.protocol === 'https:') {
      try {
        const secure = await fetch(`${base.origin}/api/v1/runtime`, { signal: AbortSignal.timeout(3000) });
        if (!secure.ok || !secure.headers.get('content-type')?.includes('application/json')) throw new Error(`HTTP ${secure.status}; expected runtime JSON`);
        const identity = await secure.json();
        if (!identity || identity.buildRevision !== api.buildRevision) throw new Error(`HTTPS origin returned ${secure.status} or a different build`);
        report('configured HTTPS auth origin', true, base.origin);
      } catch (error) { warning('configured HTTPS auth origin unavailable', `${base.origin}; ${error.message}`); }
    }
  } catch (error) { report('preview health', false, error.message); failures.push('Preview health'); }

  for (const message of failures) console.error(`ERROR ${message}`);
  if (failures.length) process.exitCode = 1;
  else console.log(`Development runtime healthy${warnings.length ? ` with ${warnings.length} warning(s)` : ''}.`);
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
