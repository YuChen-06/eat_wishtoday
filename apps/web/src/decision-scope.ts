import type { Offering } from '@eat/contracts';
import { favoriteScope } from './favorite-scope';

type ExploreDecisionScope = { canteenId: string; favoritesOnly: boolean };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function exploreDecisionPath(scope: ExploreDecisionScope): string {
  const query = new URLSearchParams({ from: 'explore' });
  if (scope.canteenId) query.set('canteenId', scope.canteenId);
  if (scope.favoritesOnly) query.set('favorites', '1');
  return `/?${query}`;
}

export function parseExploreDecisionScope(search: string): ExploreDecisionScope | null {
  const query = new URLSearchParams(search);
  if (query.getAll('from').length !== 1 || query.get('from') !== 'explore') return null;
  if ([...query.keys()].some(key => !['from', 'canteenId', 'favorites'].includes(key))) return null;
  const canteenIds = query.getAll('canteenId');
  const favorites = query.getAll('favorites');
  if (canteenIds.length > 1 || favorites.length > 1) return null;
  const canteenId = canteenIds[0] ?? '';
  if (canteenId && !uuid.test(canteenId)) return null;
  if (favorites.length && favorites[0] !== '1') return null;
  return { canteenId, favoritesOnly: favorites.length === 1 };
}

export function decisionScopeForRoute(pathname: string, search: string): ExploreDecisionScope {
  const scope = pathname === '/' ? parseExploreDecisionScope(search) : null;
  return scope ?? { canteenId: '', favoritesOnly: false };
}

export function exploreDecisionCandidates(
  offerings: Offering[],
  scope: ExploreDecisionScope,
  favoriteIds: ReadonlySet<string>,
  inactiveFavoriteIds: ReadonlySet<string>,
): Offering[] {
  return favoriteScope(offerings, scope.favoritesOnly, favoriteIds, inactiveFavoriteIds)
    .filter(offering => !scope.canteenId || offering.canteenId === scope.canteenId);
}
