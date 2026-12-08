import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { previewSmoke } from './preview-smoke.mjs';
import { isOwnedPreview } from './preview-ownership.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
try { process.loadEnvFile(resolve(root, '.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const apiPort = Number(process.env.API_PORT ?? 3001);
const webPort = Number(process.env.PREVIEW_PORT ?? 58366);
const webHost = process.env.PREVIEW_HOST ?? '127.0.0.1';
const webOrigin = new URL(`http://${webHost}`);
webOrigin.port = String(webPort);
const ownerFile = resolve(root, '.local/preview.json');
const gitRevision = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const buildRevision = `${gitRevision}${execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() ? '-dirty' : ''}`;
const children = new Set();
let stopping = false;
let ownsMarker = false;

async function freePort(port, host) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', () => reject(new Error(`Port ${host}:${port} is occupied. Inspect its owner before stopping anything.`)));
    server.listen(port, host, resolve);
  });
  await new Promise(resolve => server.close(resolve));
}
function launch(command, args, cwd = root, extraEnv = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...extraEnv, API_HOST: '127.0.0.1', API_PORT: String(apiPort) }, stdio: 'inherit', detached: true });
  children.add(child);
  child.done = new Promise(resolve => {
    child.once('error', error => { children.delete(child); console.error(error.message); resolve(1); });
    child.once('exit', (code, signal) => { children.delete(child); resolve(code ?? (signal ? 1 : 0)); });
  });
  return child;
}
async function stop() {
  stopping = true;
  for (const child of children) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
  await Promise.allSettled([...children].map(child => child.done));
}
async function ready(url, child) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (stopping || child.exitCode !== null) throw new Error('Preview stopped before readiness');
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Readiness timeout: ${url}`);
}
async function stopOwnedPreview() {
  let owner;
  try { owner = JSON.parse(await readFile(ownerFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw new Error('Preview ownership file is invalid; inspect it before restarting.'); }
  if (process.platform !== 'linux' || typeof owner.root !== 'string' || resolve(owner.root) !== root || !Number.isSafeInteger(owner.pid) || owner.pid <= 1) {
    throw new Error('Cannot verify previous preview ownership on this platform; stop it manually.');
  }
  let cwd, command;
  try {
    cwd = await realpath(`/proc/${owner.pid}/cwd`);
    command = (await readFile(`/proc/${owner.pid}/cmdline`, 'utf8')).split('\0').filter(Boolean);
  } catch (error) {
    if (error.code === 'ENOENT') { await rm(ownerFile, { force: true }); return; }
    throw new Error('Cannot verify previous preview process; inspect it before restarting.');
  }
  if (!isOwnedPreview(root, cwd, command)) throw new Error('Preview ownership does not match this checkout; refusing to stop it.');
  try { process.kill(owner.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  for (let attempt = 0; attempt < 100; attempt++) {
    try { process.kill(owner.pid, 0); } catch (error) { if (error.code === 'ESRCH') { await rm(ownerFile, { force: true }); return; } throw error; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Previous project preview did not stop within 10 seconds.');
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void stop(); });
try {
  if (await launch('npm', ['run', 'build'], root, { NODE_ENV: 'production', BUILD_REVISION: buildRevision, VITE_BUILD_REVISION: buildRevision }).done !== 0 || stopping) throw new Error('Preview build failed or interrupted');
  if (await launch('npm', ['run', 'db:migrate']).done !== 0 || stopping) throw new Error('Preview database migration failed or was interrupted');
  await stopOwnedPreview();
  await freePort(apiPort, '127.0.0.1');
  await freePort(webPort, webHost);
  await mkdir(resolve(root, '.local'), { recursive: true });
  await writeFile(ownerFile, JSON.stringify({ pid: process.pid, root }), { flag: 'wx' });
  ownsMarker = true;
  const api = launch(process.execPath, ['apps/api/dist/server.js'], root, { BUILD_REVISION: buildRevision });
  await ready(`http://127.0.0.1:${apiPort}/api/v1/runtime`, api);
  const web = launch(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', webHost, '--port', String(webPort), '--strictPort'], resolve(root, 'apps/web'));
  await ready(webOrigin, web);
  await previewSmoke(webOrigin, buildRevision);
  console.log(`Preview ${buildRevision} ready on ${webHost}:${webPort}; API ${apiPort}; database migrations current.`);
  await Promise.race([api.done, web.done]);
} catch (error) {
  console.error(error.message);
  if (!stopping) process.exitCode = 1;
} finally {
  await stop();
  if (ownsMarker) await rm(ownerFile, { force: true });
}
