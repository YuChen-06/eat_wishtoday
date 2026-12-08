import type { LocalMeal } from './storage';

export function importableLocalMeals(meals: LocalMeal[], userId: string | null): { accepted: LocalMeal[]; manual: LocalMeal[] } {
  const belongs = (meal: LocalMeal) => !meal.ownerUserId || meal.ownerUserId === userId;
  return {
    accepted: meals.filter(meal => belongs(meal) && meal.source !== 'manual' && !!meal.acceptanceId && !('offering' in meal.snapshot)),
    manual: meals.filter(meal => meal.source === 'manual' && meal.syncStatus !== 'synced' &&
      (meal.ownerUserId ? meal.ownerUserId === userId : meal.syncStatus === 'local')),
  };
}
