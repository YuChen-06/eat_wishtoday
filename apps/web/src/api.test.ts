import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchFavorites, importFavorites, putFavorite } from './api';
import { ApiError, errorMessage, requestJson, TransportError } from './api-client';

afterEach(() => vi.unstubAllGlobals());

describe('favorites API', () => {
  it('loads every page with the maximum supported limit', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ offeringId: 'first', active: true }], nextCursor: 'next' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ offeringId: 'second', active: true }], nextCursor: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    expect((await fetchFavorites()).map(item => item.offeringId)).toEqual(['first', 'second']);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/me/favorites?limit=100');
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/v1/me/favorites?limit=100&cursor=next');
  });

  it('uses idempotent favorite writes and reports failures', async () => {
    const saved = { offeringId: 'offering/id', active: false, offering: { id: 'offering/id' } };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(saved)).mockResolvedValueOnce(new Response('{}', { status: 503 }));
    vi.stubGlobal('fetch', fetch);

    expect(await putFavorite('offering/id')).toEqual(saved);
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/v1/me/favorites/offering%2Fid', expect.objectContaining({ method: 'PUT', credentials: 'same-origin' }));
    await expect(importFavorites([{ id: 'local', offeringId: 'offering' }])).rejects.toThrow('收藏操作失败 (503)');
  });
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
