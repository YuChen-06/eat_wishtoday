import { expect, it } from 'vitest';
import { decisionCanteenForRoute, exploreDecisionPath } from './decision-scope';

it('carries only an explicit canteen back to Decide', () => {
  const canteen = '00000000-0000-4000-8000-000000000021';
  const search = exploreDecisionPath(canteen).slice(1);
  expect(decisionCanteenForRoute('/', search)).toBe(canteen);
  expect(decisionCanteenForRoute('/explore', search)).toBe('');
  expect(decisionCanteenForRoute('/', `${search}&canteenId=${canteen}`)).toBe('');
  expect(decisionCanteenForRoute('/', `${search}&favorites=1`)).toBe('');
  expect(decisionCanteenForRoute('/', '?from=explore&canteenId=invalid')).toBe('');
  expect(exploreDecisionPath('')).toBe('/');
});
