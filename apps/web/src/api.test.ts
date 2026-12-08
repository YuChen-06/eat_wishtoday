import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAnnouncements, fetchBootstrap, fetchCampusCatalog, fetchOfferingDetail } from './api';
import { ApiError, errorMessage, requestJson, TransportError } from './api-client';

afterEach(() => vi.unstubAllGlobals());

it('keeps all student requests anonymous, including paginated catalog', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ school: {} }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: 'first' }], catalogRevision: '1', nextCursor: 'next' }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: 'second' }], catalogRevision: '1', nextCursor: null }))
    .mockResolvedValueOnce(Response.json({ offering: {} }))
    .mockResolvedValueOnce(Response.json(null));
  vi.stubGlobal('fetch', fetch);
  await fetchBootstrap();
  expect((await fetchCampusCatalog('campus')).items.map(item => item.id)).toEqual(['first', 'second']);
  await fetchOfferingDetail('dish');
  await fetchAnnouncements('campus');
  expect(fetch.mock.calls.map(([path, init]) => [path, init.credentials])).toEqual([
    ['/api/v1/bootstrap', 'omit'],
    ['/api/v1/offerings?campusId=campus&limit=200', 'omit'],
    ['/api/v1/offerings?campusId=campus&limit=200&cursor=next', 'omit'],
    ['/api/v1/offerings/dish', 'omit'],
    ['/api/v1/announcements?campusId=campus', 'omit'],
  ]);
});

describe('shared API client', () => {
  it('normalizes JSON requests and exposes ETag/cache metadata', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ETag: '"3"', 'X-Catalog-Source': 'cache' } }));
    vi.stubGlobal('fetch', fetch);

    await expect(requestJson<{ ok: boolean }>('/api/test', { method: 'POST', body: JSON.stringify({ value: 1 }) })).resolves.toEqual({ data: { ok: true }, etag: '"3"', fromCache: true });
    expect(fetch).toHaveBeenCalledWith('/api/test', expect.objectContaining({ credentials: 'same-origin', headers: expect.any(Headers) }));
    const headers = fetch.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('turns RFC 9457 failures into a typed error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ title: 'Forbidden', detail: '需要权限', code: 'forbidden' }, { status: 403 })));
    await expect(requestJson('/api/test')).rejects.toMatchObject({ name: 'ApiError', status: 403, code: 'forbidden', message: '需要权限' } satisfies Partial<ApiError>);
  });

  it('accepts 204 but rejects invalid JSON on successful responses', async () => {
    const invalid = new Response('<html>unavailable</html>', { status: 200 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(invalid));
    await expect(requestJson('/api/test')).resolves.toMatchObject({ data: undefined });
    await expect(requestJson('/api/test')).rejects.toMatchObject({ message: '服务响应异常，请稍后重试', cause: expect.any(SyntaxError) });
  });

  it('rejects interrupted response bodies and preserves body-read cancellation', async () => {
    const abort = new DOMException('body aborted', 'AbortError');
    const interrupted = new TypeError('terminated');
    const broken = (error: Error) => new Response(new ReadableStream({ start(controller) { controller.error(error); } }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(broken(interrupted)).mockResolvedValueOnce(broken(abort)));
    await expect(requestJson('/api/test')).rejects.toMatchObject({ name: 'TransportError', cause: interrupted });
    await expect(requestJson('/api/test')).rejects.toBe(abort);
  });

  it('preserves HTTP status even without a readable problem body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('upstream unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('terminated')); } }), { status: 403 })));
    await expect(requestJson('/api/test')).rejects.toMatchObject({ name: 'ApiError', status: 503 });
    await expect(requestJson('/api/test')).rejects.toMatchObject({ name: 'ApiError', status: 403 });
  });

  it('separates a missing HTTP response from a server problem and keeps aborts silent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')));
    await expect(requestJson('/api/test')).rejects.toMatchObject({ name: 'TransportError', message: '暂时连接不上服务', cause: expect.any(TypeError) } satisfies Partial<TransportError>);

    const abort = new DOMException('The operation was aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(requestJson('/api/test', { signal: AbortSignal.abort() })).rejects.toBe(abort);
    expect(errorMessage(new TypeError('Failed to fetch'))).toBe('暂时连接不上服务');
    expect(errorMessage(new ApiError('需要登录', 401))).toBe('需要登录');
    expect(errorMessage(abort)).toBe('');
  });
});
