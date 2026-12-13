import { describe, expect, it } from 'vitest';
import { cachedAtLabel, formatBytes } from './cache-management';

describe('settings cache labels', () => {
  it('formats storage estimates without overstating precision', () => {
    expect(formatBytes(null)).toBe('');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(10 * 1024)).toBe('10 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3 GB');
  });

  it('only shows a cached time for a real timestamp', () => {
    expect(cachedAtLabel(null, 'Asia/Shanghai')).toBe('尚未缓存菜单');
    expect(cachedAtLabel('not-a-date', 'Asia/Shanghai')).toBe('尚未缓存菜单');
    expect(cachedAtLabel('2026-10-12T04:00:00.000Z', 'Asia/Shanghai')).toContain('菜单缓存于');
  });
});
