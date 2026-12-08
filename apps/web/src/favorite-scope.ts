import type { Offering } from '@eat/contracts';

export function favoriteScope(offerings: Offering[], enabled: boolean, favoriteIds: ReadonlySet<string>, inactiveIds: ReadonlySet<string>): Offering[] {
  return enabled ? offerings.filter(offering => favoriteIds.has(offering.id) && !inactiveIds.has(offering.id)) : offerings;
}
