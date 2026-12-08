const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function exploreDecisionPath(canteenId: string): string {
  return canteenId ? `/?${new URLSearchParams({ from: 'explore', canteenId })}` : '/';
}

export function decisionCanteenForRoute(pathname: string, search: string): string {
  if (pathname !== '/') return '';
  const query = new URLSearchParams(search);
  if (query.getAll('from').length !== 1 || query.get('from') !== 'explore') return '';
  if ([...query.keys()].some(key => key !== 'from' && key !== 'canteenId')) return '';
  const canteens = query.getAll('canteenId');
  return canteens.length === 1 && uuid.test(canteens[0]!) ? canteens[0]! : '';
}
