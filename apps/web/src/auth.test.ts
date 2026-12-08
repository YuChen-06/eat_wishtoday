import { afterEach, describe, expect, it, vi } from 'vitest';
import { isProfileForSchool, readAccount, type Profile } from './auth';
import { authErrorMessage } from './auth-client';
afterEach(() => vi.unstubAllGlobals());

describe('account probe', () => {
  it('rejects a profile from another school', () => {
    expect(isProfileForSchool({ schoolId: 'other' } as Profile, 'current')).toBe(false);
  });
  it('keeps an anonymous session away from the protected profile', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(null));
    vi.stubGlobal('fetch', fetcher);
    expect(await readAccount()).toBeNull();
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/auth/get-session']);
  });
  it('loads the server-owned principal for a HENAU session without assuming verified email', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user: { emailVerified: false }, session: {} }))
      .mockResolvedValueOnce(Response.json({ id: 'school-user', schoolIdentityProvider: 'henau' }));
    vi.stubGlobal('fetch', fetcher);
    expect(await readAccount()).toMatchObject({ id: 'school-user', schoolIdentityProvider: 'henau' });
    expect(fetcher.mock.calls[1]![0]).toBe('/api/v1/me');
  });
  it('surfaces a session route failure without attempting private endpoints', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(readAccount()).rejects.toThrow('暂时无法读取会话');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('authentication errors', () => {
  it('distinguishes an untrusted origin from an outage', () => {
    expect(authErrorMessage('INVALID_ORIGIN')).toContain('访问地址');
    expect(authErrorMessage()).toContain('稍后重试');
  });
});
