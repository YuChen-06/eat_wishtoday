import { describe, expect, it } from 'vitest';
import { acceptanceIsFresh } from './storage';

describe('local acceptance freshness', () => {
  it('keeps an acceptance made on the same local day', () => {
    expect(acceptanceIsFresh('2026-10-27T16:30:00.000Z', 'Asia/Shanghai', new Date('2026-10-28T02:00:00.000Z'))).toBe(true);
  });

  it('expires an acceptance made on an earlier local day', () => {
    expect(acceptanceIsFresh('2026-10-27T02:00:00.000Z', 'Asia/Shanghai', new Date('2026-10-28T02:00:00.000Z'))).toBe(false);
  });

  it('rejects an unparsable timestamp', () => {
    expect(acceptanceIsFresh('nope', 'Asia/Shanghai', new Date('2026-10-28T02:00:00.000Z'))).toBe(false);
  });
});
