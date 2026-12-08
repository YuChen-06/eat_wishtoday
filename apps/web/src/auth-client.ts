export function authErrorMessage(code?: string) {
  if (code === 'INVALID_ORIGIN') return '当前访问地址未被授权；请使用 localhost 或获批的 HTTPS 地址。';
  return '暂时无法完成操作，请稍后重试。';
}
export async function authPost(path: string, body: unknown) {
  let response: Response;
  try { response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error(authErrorMessage()); }
  const data = await response.json().catch(() => null) as { message?: string; detail?: string; code?: string } | null;
  if (!response.ok) throw new Error(authErrorMessage(data?.code));
  return data;
}
