import type { Offering } from '@eat/contracts';

export function buildDecisionReel(candidates: readonly Offering[], winner: Offering, random = Math.random): Offering[] {
  const reel: Offering[] = [];
  for (let index = 0; index < 7; index++) {
    const choices = candidates.filter(candidate => candidate.id !== reel.at(-1)?.id && (index < 6 || candidates.length < 2 || candidate.id !== winner.id));
    const next = choices[Math.floor(random() * choices.length)];
    if (next) reel.push(next);
  }
  reel.push(winner);
  return reel;
}

export const drawReelDelays = [60, 70, 80, 95, 115, 145, 190] as const;
export const rerollReelDelays = [45, 55, 65, 80, 100, 120, 150] as const;
