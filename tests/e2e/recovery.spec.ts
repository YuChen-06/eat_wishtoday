import { expect, test, type Page } from '@playwright/test';
import type { MealLog } from '@eat/contracts';

const schoolId = '00000000-0000-4000-8000-000000000001';
const meal = (id: string, label: string): MealLog => ({ id, source: 'manual', acceptanceId: null, occurredAt: '2026-10-12T04:00:00Z', recordedAt: '2026-10-12T04:00:00Z', revision: 1, snapshot: { schemaVersion: 1, schoolId, offering: null, label, price: null, currency: 'CNY', priceSource: 'user-entered', timezone: 'Asia/Shanghai', localDate: '2026-10-12' } });

async function openDetail(page: Page) {
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  await expect(card).toBeVisible();
  const dish = await card.getByRole('heading').innerText();
  await card.getByRole('link').click();
  return dish;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { emailVerified: true }, session: {} } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: 'student-recovery', schoolId, nickname: '测试同学', email: 'student@example.test', defaultCampusId: null, schoolIdentityProvider: null, adminAccess: false } }));
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route('**/api/v1/meal-logs?*', route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+\/me$/, route => route.fulfill({ json: { mealCount: 0, lastMealAt: null, rating: null } }));
});

test('initial History retry reloads history without refreshing catalog', async ({ page }, info) => {
  let attempts = 0;
  let catalogRequests = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/offerings') catalogRequests++; });
  await page.route('**/api/v1/meal-logs?*', route => {
    attempts++;
    return attempts === 1 ? route.abort() : route.fulfill({ json: { items: [meal('first', '恢复后的午餐')], nextCursor: null } });
  });
  await page.goto('/history');
  await expect(page.getByRole('alert')).toContainText('暂时连接不上服务');
  await expect(page.getByRole('button', { name: '加载更多历史' })).toHaveCount(0);
  await expect.poll(() => catalogRequests).toBeGreaterThan(0);
  const beforeRetry = catalogRequests;
  await page.getByRole('button', { name: '重试加载历史' }).click();
  await expect(page.getByTestId('meal-history-record')).toContainText('恢复后的午餐');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(catalogRequests).toBe(beforeRetry);
  await page.screenshot({ path: info.outputPath('history-recovered-390.png'), fullPage: true });
});

test('History pagination retries the failed cursor and retains loaded records', async ({ page }) => {
  const cursors: (string | null)[] = [];
  await page.route('**/api/v1/meal-logs?*', route => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    cursors.push(cursor);
    if (!cursor) return route.fulfill({ json: { items: [meal('first', '第一页午餐')], nextCursor: 'next/页' } });
    if (cursors.length === 2) return route.fulfill({ status: 503, json: { detail: '历史服务暂不可用' } });
    return route.fulfill({ json: { items: [meal('second', '第二页午餐')], nextCursor: null } });
  });
  await page.goto('/history');
  await page.getByRole('button', { name: '加载更多历史' }).click();
  await expect(page.getByRole('alert')).toContainText('历史服务暂不可用');
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.getByRole('button', { name: '重试加载历史' }).click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(2);
  expect(cursors).toEqual([null, 'next/页', 'next/页']);
});

test('History read retry after a saved meal never repeats the write', async ({ page }) => {
  let reads = 0;
  let writes = 0;
  let saved: ReturnType<typeof meal> | null = null;
  await page.route('**/api/v1/meal-logs?*', route => {
    reads++;
    if (reads === 2) return route.abort();
    return route.fulfill({ json: { items: saved ? [saved] : [], nextCursor: null } });
  });
  await page.route('**/api/v1/meal-logs', route => {
    writes++;
    saved = meal(route.request().headers()['idempotency-key']!, '恢复测试午餐');
    return route.fulfill({ status: 201, json: saved });
  });
  await page.goto('/history');
  await page.getByRole('button', { name: '补记一餐' }).click();
  await page.getByRole('button', { name: '按名称补记' }).click();
  await page.getByRole('textbox', { name: '菜名', exact: true }).fill('恢复测试午餐');
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('meal-history-record')).toContainText('恢复测试午餐');
  await expect(page.getByRole('alert')).toContainText('暂时连接不上服务');
  await page.getByRole('button', { name: '重试加载历史' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  expect(reads).toBe(3);
  expect(writes).toBe(1);
});

test('snapshot stays truthful during loading and transport failure', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/, async route => {
    attempts++;
    if (attempts === 1) { await pending; return route.abort(); }
    await route.continue();
  });
  const dish = await openDetail(page);
  await expect(page.locator('.detail-availability')).toHaveText('正在确认供应状态…');
  await expect(page.getByText('已下架或暂不可用', { exact: true })).toHaveCount(0);
  release();
  await expect(page.getByRole('alert')).toContainText('暂时连接不上服务');
  await expect(page.locator('.detail-availability')).toHaveText('最新供应状态未确认');
  await expect(page.getByRole('heading', { name: dish, exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('detail-snapshot-offline-dark-390.png'), fullPage: true });
  await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('button', { name: '记录这餐' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('personal detail retry preserves public detail and only repeats personal read', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('eat-wishtoday.appearance.v1', JSON.stringify({ appearance: 'light', accent: 'jade', textSize: 'largest' })));
  let publicRequests = 0;
  let personalRequests = 0;
  page.on('request', request => { if (/\/api\/v1\/offerings\/[0-9a-f-]+$/.test(new URL(request.url()).pathname)) publicRequests++; });
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+\/me$/, route => {
    personalRequests++;
    return personalRequests === 1 ? route.abort() : route.fulfill({ json: { mealCount: 3, lastMealAt: null, rating: { score: 4, status: 'active' } } });
  });
  await openDetail(page);
  await expect(page.getByRole('button', { name: '记录这餐' })).toBeVisible();
  await expect(page.locator('.detail-personal')).toContainText('个人记录暂时无法加载');
  await page.locator('.detail-personal').getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('.detail-personal')).toContainText('我吃过 3 次');
  await expect(page.getByRole('button', { name: '记录这餐' })).toBeVisible();
  expect(personalRequests).toBe(2);
  expect(publicRequests).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('detail-personal-recovered-light-large-390.png'), fullPage: true });
});
