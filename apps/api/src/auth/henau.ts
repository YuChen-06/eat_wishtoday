export function requireHenauOpenId(profile: unknown): string {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('HENAU profile is missing');
  }
  const value = (profile as Record<string, unknown>).henau_openid;
  if (typeof value !== 'string' || value.length === 0 || value.length > 255 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('HENAU profile is missing henau_openid');
  }
  return value;
}
