import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export async function previewSmoke(origin, expectedBuildRevision) {
  const runtime = await fetch(new URL('/api/v1/runtime', origin), { signal: AbortSignal.timeout(5000) });
  assert.equal(runtime.status, 200, 'Preview must expose a current runtime identity');
  const identity = await runtime.json();
  assert.ok(identity.buildRevision === null || typeof identity.buildRevision === 'string');
  assert.ok(Number.isFinite(Date.parse(identity.startedAt)));
  if (expectedBuildRevision) assert.equal(identity.buildRevision, expectedBuildRevision, 'API must run the expected build');
  const admin = await fetch(new URL('/api/admin-auth/session', origin), { signal: AbortSignal.timeout(5000) });
  assert.equal(admin.status, 401, 'Preview must reject an unauthenticated Admin session');
  assert.match(admin.headers.get('cache-control') ?? '', /\bno-store\b/i, 'Preview must not cache Admin sessions');
  const bootstrap = await fetch(new URL('/api/v1/bootstrap', origin), { signal: AbortSignal.timeout(5000) });
  assert.equal(bootstrap.status, 200, 'Preview must proxy bootstrap');
  assert.ok(Array.isArray((await bootstrap.json()).campuses));
  const catalog = await fetch(new URL('/api/v1/offerings?limit=1', origin), { signal: AbortSignal.timeout(5000) });
  assert.equal(catalog.status, 200, 'Preview must serve the current public catalog');
  const firstOffering = (await catalog.json()).items[0];
  if (firstOffering) {
    const detail = await fetch(new URL(`/api/v1/offerings/${firstOffering.id}`, origin), { signal: AbortSignal.timeout(5000) });
    assert.equal(detail.status, 200, 'Every listed Offering must resolve through the current detail route');
    assert.equal((await detail.json()).offering.id, firstOffering.id);
  }
  const page = await fetch(origin, { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status, 200, 'Preview shell must load');
  const html = await page.text();
  assert.match(html, /id=["']root["']/);
  const webRevision = html.match(/name=["']build-revision["'] content=["']([^"']+)["']/)?.[1];
  if (expectedBuildRevision) assert.equal(webRevision, expectedBuildRevision, 'Web must run the expected build');
  if (identity.buildRevision !== null) assert.equal(webRevision, identity.buildRevision, 'Web and API build revisions must match');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const origin = new URL(`http://${process.env.PREVIEW_HOST ?? '127.0.0.1'}`);
  origin.port = String(process.env.PREVIEW_PORT ?? 58366);
  await previewSmoke(process.argv[2] ?? origin);
  console.log('Preview shell, public catalog and Admin session boundary passed');
}
