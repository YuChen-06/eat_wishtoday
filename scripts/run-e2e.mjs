import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { isolatedDatabase } from './isolated-database.mjs';

const root = process.cwd();
const children = new Set();
function launch(args, env, cwd = root) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
  children.add(child);
  child.done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => { children.delete(child); resolve(code ?? (signal ? 1 : 0)); });
  });
  return child;
}
async function command(args, env, cwd = root) {
  if (await launch(args, env, cwd).done !== 0) throw new Error(`Command failed: ${args.join(' ')}`);
}
function commandBin(bin, args, env) {
  const child = spawn(bin, args, { cwd: root, env, stdio: 'inherit' });
  children.add(child);
  child.done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => { children.delete(child); resolve(code ?? (signal ? 1 : 0)); });
  });
  return child.done.then(code => { if (code !== 0) throw new Error(`Command failed: ${bin} ${args.join(' ')}`); });
}
async function ready(url, child) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server exited before readiness: ${url}`);
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Server readiness timeout: ${url}`);
}
async function availablePort() {
  const server = createServer();
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function stop() {
  const running = [...children];
  for (const child of running) child.kill('SIGTERM');
  await Promise.all(running.map(child => child.done));
}
process.once('SIGINT', () => { void stop(); });
process.once('SIGTERM', () => { void stop(); });
try {
  const apiPort = await availablePort();
  const webPort = await availablePort();
  await isolatedDatabase('e2e', async databaseUrl => {
    const baseUrl = `http://127.0.0.1:${webPort}`;
    const env = {
      ...process.env, DATABASE_URL: databaseUrl, SCHOOL_ID: '00000000-0000-4000-8000-000000000001',
      API_HOST: '127.0.0.1', API_PORT: String(apiPort), E2E_BASE_URL: baseUrl,
      BETTER_AUTH_URL: baseUrl, AUTH_TRUSTED_ORIGINS: baseUrl,
      BETTER_AUTH_SECRET: 'isolated-e2e-session-secret-not-for-production', HENAU_ADMIN_SIGN_IN: 'false',
      ADMIN_AUTH_SECRET: randomBytes(32).toString('hex'),
      HENAU_CLIENT_ID: '', HENAU_CLIENT_SECRET: '',
    };
    // Runtime stays in development for e2e cookies, but the served bundle must be a production build.
    await commandBin('npm', ['run', 'build'], { ...env, NODE_ENV: 'production' });
    await command(['--import', 'tsx', 'packages/db/src/migrate.ts'], env);
    await command(['--import', 'tsx', 'packages/db/src/seed.ts'], env);
    const verification = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    try {
      const countsSql = 'SELECT (SELECT count(*)::int FROM dishes) dishes,(SELECT count(*)::int FROM offerings) offerings,(SELECT count(*)::int FROM price_history) prices,(SELECT count(*)::int FROM ratings) ratings,(SELECT count(*)::int FROM favorites) favorites,(SELECT count(*)::int FROM meal_logs) meal_logs';
      const before = (await verification.query(countsSql)).rows[0];
      await command(['--import', 'tsx', 'packages/db/src/seed.ts'], env);
      assert.deepEqual((await verification.query(countsSql)).rows[0], before, 'Repeated seed must be idempotent');
      assert.equal(before.offerings, 149);
      assert.ok((await verification.query('SELECT dish_id FROM offerings GROUP BY dish_id HAVING count(*)>1')).rowCount > 0, 'Fixture must include same Dish in multiple Offerings');
    } finally { await verification.end(); }
    try {
      const api = launch(['apps/api/dist/server.js'], env);
      await ready(`http://127.0.0.1:${apiPort}/api/v1/bootstrap`, api);
      const web = launch(['../../node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], env, `${root}/apps/web`);
      await ready(`${baseUrl}/`, web);
      await command(['node_modules/@playwright/test/cli.js', 'test', '--workers=4', ...process.argv.slice(2)], env);
    } finally { await stop(); }
  });
} catch (error) {
  await stop();
  console.error(error.message);
  process.exitCode = 1;
}
