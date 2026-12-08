const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
export function writeCursor(scope: string, position: Record<string, string>): string {
  return Buffer.from(JSON.stringify({ version: 1, scope, position })).toString('base64url');
}
export function readCursor(value: string, scope: string): Record<string, string> {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (decoded.version !== 1 || decoded.scope !== scope || !decoded.position ||
        Array.isArray(decoded.position) || typeof decoded.position !== 'object' ||
        Object.values(decoded.position).some(value => typeof value !== 'string')) throw new Error();
    return decoded.position;
  } catch {
    throw Object.assign(new Error('Cursor does not match this query'), { statusCode: 400, code: 'invalid_cursor' });
  }
}
