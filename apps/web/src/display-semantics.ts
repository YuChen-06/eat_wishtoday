import type { LocalMeal } from './offline/storage';

type PriceDisplay = { price: string | null; currency: string; pricingMode?: 'fixed' | 'variable' };

export function visibleLocalMeals(meals: LocalMeal[], userId: string | null): LocalMeal[] {
  return meals.filter(meal => meal.ownerUserId ? meal.ownerUserId === userId : !(meal.source === 'manual' && meal.syncStatus === 'pending'));
}

export function pendingLocalMeals(meals: LocalMeal[], userId: string | null): LocalMeal[] {
  return meals.filter(meal => !!userId && meal.ownerUserId === userId && meal.syncStatus !== 'synced');
}

export function formatOfferingPrice(offering: PriceDisplay): string {
  if (offering.pricingMode === 'variable') return '价格以现场为准';
  return offering.price === null
    ? '价格暂缺'
    : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: offering.currency }).format(Number(offering.price));
}
