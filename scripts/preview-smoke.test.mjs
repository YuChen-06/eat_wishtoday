import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { previewSmoke } from './preview-smoke.mjs';
import { isOwnedPreview } from './preview-ownership.mjs';

test('preview ownership recognizes the canonical launcher with optional Node env-file flags', () => {
  const root = '/repo';
  assert.equal(isOwnedPreview(root, root, ['node', 'scripts/preview.mjs']), true);
  assert.equal(isOwnedPreview(root, root, ['node', '--env-file-if-exists=.env', 'scripts/preview.mjs']), true);
  assert.equal(isOwnedPreview(root, '/other', ['node', 'scripts/preview.mjs']), false);
  assert.equal(isOwnedPreview(root, root, ['node', 'scripts/other.mjs']), false);
});

test('runtime smoke accepts current API and rejects a stale provider route', async () => {
  let stale = false;
  const server = createServer((request, response) => {
    if (request.url === '/api/v1/runtime') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ buildRevision: 'test-build', startedAt: new Date().toISOString() }));
    } else if (request.url === '/api/v1/auth/providers') {
      response.writeHead(stale ? 404 : 200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ henau: false }));
    } else if (request.url === '/api/v1/bootstrap') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ campuses: [] }));
    } else if (request.url === '/api/v1/offerings?limit=1') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ items: [{ id: '00000000-0000-4000-8000-000000000001' }] }));
    } else if (request.url === '/api/v1/offerings/00000000-0000-4000-8000-000000000001') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ offering: { id: '00000000-0000-4000-8000-000000000001' } }));
    } else response.end('<meta name="build-revision" content="test-build"><div id="root"></div>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    await previewSmoke(origin, 'test-build');
    await assert.rejects(previewSmoke(origin, 'stale-build'), /API must run the expected build/);
    stale = true;
    await assert.rejects(previewSmoke(origin), /current auth provider route/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
