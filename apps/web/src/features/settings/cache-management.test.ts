import { describe, expect, it } from 'vitest';
import { formatBytes } from './cache-management';

describe('settings cache labels', () => {
  it('formats storage estimates without overstating precision', () => {
    expect(formatBytes(null)).toBe('');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(10 * 1024)).toBe('10 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3 GB');
  });

});
