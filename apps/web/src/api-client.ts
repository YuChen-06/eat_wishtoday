type ApiResult<T> = {
  data: T;
  etag: string | null;
  fromCache: boolean;
};

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string, public readonly detail?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export class TransportError extends Error {
  constructor(options?: ErrorOptions) {
    super('暂时连接不上服务', options);
    this.name = 'TransportError';
  }
}

export function errorMessage(error: unknown, fallback = '操作失败，请重试'): string {
  if (error instanceof TransportError) return error.message;
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) {
    if (error.name === 'AbortError') return '';
    if (error.name === 'TypeError') return '暂时连接不上服务';
    return error.message || fallback;
  }
  return fallback;
}

export async function requestJson<T>(path: string, init: RequestInit = {}, options: { credentials?: RequestCredentials } = {}): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  if (init.body && typeof init.body === 'string' && !headers.has('content-type')) headers.set('content-type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: options.credentials ?? 'same-origin', headers });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new TransportError({ cause: error });
  }
  let body: { detail?: string; title?: string; code?: string } | undefined;
  if (response.status !== 204) {
    try { body = await response.json(); }
    catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      if (response.ok) {
        if (error instanceof TypeError) throw new TransportError({ cause: error });
        throw new Error('服务响应异常，请稍后重试', { cause: error });
      }
    }
  }
  if (!response.ok) throw new ApiError(body?.detail ?? body?.title ?? `请求失败 (${response.status})`, response.status, body?.code, body?.detail);
  return { data: body as T, etag: response.headers.get('etag'), fromCache: response.headers.get('X-Catalog-Source') === 'cache' };
}
