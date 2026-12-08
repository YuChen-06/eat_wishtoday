import { describe, expect, it } from 'vitest';
import { parseTrustedProxies } from './app.js';
import { errorProblem } from './problems.js';
import { problem } from './commands.js';
import { databaseTargetFingerprint } from '@eat/db';

describe('trusted proxy parsing', () => {
  it('accepts exact addresses and private CIDR ranges', () => {
    expect(parseTrustedProxies('127.0.0.1, 172.31.0.0/24,::1,fd00::/8')).toEqual(['127.0.0.1', '172.31.0.0/24', '::1', 'fd00::/8']);
  });
  it('rejects malformed addresses and prefix lengths', () => {
    for (const value of ['300.1.1.1', '172.31.0.0/33', '172.31.0.0/', 'fd00::/129', 'not-an-ip/24']) {
      expect(() => parseTrustedProxies(value)).toThrow('TRUSTED_PROXY_IPS');
    }
  });
});

describe('development runtime target fingerprint', () => {
  it('ignores DB passwords but changes for a different database or school', () => {
    const first = databaseTargetFingerprint('postgres://user:first@127.0.0.1:15432/eat_dev', 'school-a');
    expect(first).toBe(databaseTargetFingerprint('postgres://user:second@127.0.0.1:15432/eat_dev', 'school-a'));
    expect(first).not.toBe(databaseTargetFingerprint('postgres://user:first@127.0.0.1:15432/eat_other', 'school-a'));
    expect(first).not.toBe(databaseTargetFingerprint('postgres://user:first@127.0.0.1:15432/eat_dev', 'school-b'));
  });
});

describe('problem mapping', () => {
  const request = { url: '/api/v1/test', id: 'req-test' };
  it('maps retryable transaction SQL states to 409 conflict', () => {
    for (const code of ['40P01', '40001']) expect(errorProblem(request, { code })).toMatchObject({ status: 409, code: 'conflict' });
  });
  it('does not let extra fields override the problem core', () => {
    expect(problem(request, 400, 'Bad Request', 'detail', 'invalid_body', { type: 'evil', status: 500, code: 'evil', title: 'evil', detail: 'evil', instance: 'evil', requestId: 'evil' })).toMatchObject({ type: 'about:blank', status: 400, code: 'invalid_body', title: 'Bad Request', detail: 'detail', instance: '/api/v1/test', requestId: 'req-test' });
  });
});
