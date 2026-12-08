import assert from 'node:assert/strict';
import test from 'node:test';
import { listenerMatches, nodeVersionSupported, runtimeIssues } from './dev-doctor.mjs';

test('doctor detects mixed web/API revision and database target', () => {
  assert.deepEqual(runtimeIssues({ apiRevision: 'a', webRevision: 'b', expectedRevision: 'a', expectedTarget: 'db1', apiTarget: 'db2' }), [
    'Web/API build revision mismatch',
    'Preview API database target differs from local environment',
  ]);
});

test('doctor accepts matching checkout and runtime identities', () => {
  assert.deepEqual(runtimeIssues({ apiRevision: 'a', webRevision: 'a', expectedRevision: 'a', expectedTarget: 'db1', apiTarget: 'db1' }), []);
});

test('doctor verifies listener binding rather than any process on the port', () => {
  assert.equal(listenerMatches('0.0.0.0', 58366, ['0.0.0.0:58366']), true);
  assert.equal(listenerMatches('0.0.0.0', 58366, ['127.0.0.1:58366']), false);
  assert.equal(listenerMatches('172.28.218.59', 58366, ['172.28.218.59:58366']), true);
});

test('doctor enforces the repository Node floor', () => {
  assert.equal(nodeVersionSupported('22.11.0'), false);
  assert.equal(nodeVersionSupported('22.12.0'), false);
  assert.equal(nodeVersionSupported('23.0.0'), false);
  assert.equal(nodeVersionSupported('24.0.0'), true);
  assert.equal(nodeVersionSupported('25.0.0'), true);
  assert.equal(nodeVersionSupported('26.0.0'), true);
});
