import { describe, expect, it } from 'vitest';
import { buildDecisionReel, drawReelDelays, rerollReelDelays } from './decision-reel.js';
import type { Offering } from '@eat/contracts';

const offering = (id: string) => ({ id } as Offering);

describe('decision reel presentation', () => {
  it('ends on the predetermined domain result and avoids adjacent repeats', () => {
    const winner = offering('winner');
    const reel = buildDecisionReel([offering('a'), offering('b'), winner], winner, () => 0);
    expect(reel).toHaveLength(8);
    expect(reel.at(-1)).toBe(winner);
    expect(reel.every((item, index) => item.id !== reel[index - 1]?.id)).toBe(true);
  });

  it('keeps rolling brief', () => {
    expect(drawReelDelays.reduce((sum, delay) => sum + delay, 0)).toBe(755);
    expect(rerollReelDelays.reduce((sum, delay) => sum + delay, 0)).toBe(615);
  });
});
