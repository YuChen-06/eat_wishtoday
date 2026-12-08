import { describe, expect, it } from 'vitest';
import { shouldReloadAfterStaleChunk } from './stale-chunk.js';

describe('stale chunk recovery', () => {
  it('reloads once and permits retry only after the cooldown', () => {
    expect(shouldReloadAfterStaleChunk(null, 50_000)).toBe(true);
    expect(shouldReloadAfterStaleChunk('40000', 50_000)).toBe(false);
    expect(shouldReloadAfterStaleChunk('19999', 50_000)).toBe(true);
    expect(shouldReloadAfterStaleChunk('invalid', 50_000)).toBe(true);
  });
});
