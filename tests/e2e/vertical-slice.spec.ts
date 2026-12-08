import { expect, test, type Page } from '@playwright/test';

const north = '00000000-0000-4000-8000-000000000011';
const south = '00000000-0000-4000-8000-000000000012';
test.beforeEach(async ({ page }) => {
  // Weekly availability is deterministic; server catalog carries schedules for client evaluation.
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
});

test('application renders when crypto.randomUUID is unavailable', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
  });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  expect(pageErrors).toEqual([]);
});

test('browser excludes ended schedules and missing hours even when payload says available', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T18:00:00Z'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/offerings?**', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.map((item: object, index: number) => ({ ...item, availability: 'available', schedules: index === 0 ? [] : Array.from({ length: 7 }, (_, weekday) => ({ weekday, startMinute: 660, endMinute: 780, overnight: false })), exceptions: [] }));
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '当前时段暂无已确认可售菜品' })).toBeVisible();
  await expect(page.getByTestId('draw')).toHaveCount(0);
  await page.getByRole('button', { name: '查看全部菜单' }).click();
  await expect(page.locator('.offering-card').first()).toContainText('供应时段待确认');
  await expect(page.locator('.offering-card').nth(1)).toContainText('当前不在供应时段');
  await page.getByRole('button', { name: '当前可选' }).click();
  await expect(page.locator('.offering-card')).toHaveCount(0);
});

test('a draw rechecks eligibility between availability timer ticks', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:59:59Z'));
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.map((item: object) => ({ ...item, schedules: [{ weekday: 1, startMinute: 660, endMinute: 780, overnight: false }], exceptions: [] }));
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.clock.setFixedTime(new Date('2026-10-12T05:00:00Z'));
  await page.getByTestId('draw').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '当前时段暂无已确认可售菜品' })).toBeVisible();
});

test('refreshes prices on foreground return and at the bounded visible interval', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-12T04:00:00Z') });
  let visits = 0;
  let price = '16.01';
  await page.route('**/api/v1/offerings?*', async route => {
    visits++;
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.slice(0, 1).map((item: object) => ({ ...item, pricingMode: 'fixed', price }));
    await route.fulfill({ response, json: { ...body, nextCursor: null } });
  });
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  await expect(card).toContainText('16.01');
  expect(visits).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  price = '17.02';
  await page.clock.fastForward(300_000);
  expect(visits).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(card).toContainText('17.02');
  expect(visits).toBe(2);
  price = '18.03';
  await page.clock.fastForward(240_000);
  expect(visits).toBe(2);
  await page.clock.fastForward(60_000);
  await expect(card).toContainText('18.03');
  expect(visits).toBe(3);
});
async function localRows(page: Page, store: string) {
  return page.evaluate(async storeName => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('eat-wishtoday-anonymous-v1');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try { return await new Promise<any[]>((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    }); } finally { db.close(); }
  }, store);
}
async function decideAndRecord(page: Page) {
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('reroll').click();
  await expect(page.getByTestId('reroll')).toBeEnabled();
  await expect(dialog.locator('.reel-dish')).toBeVisible();
  const dishName = await dialog.locator('.reel-dish').innerText();
  await page.getByTestId('accept').click();
  await expect(page.getByText('已决定，待记录')).toBeVisible();
  const [acceptance] = (await localRows(page, 'acceptances')).filter(row => row.status === 'active');
  expect(acceptance.offering.dishName).toBe(dishName);
  expect(acceptance.offering.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(acceptance.offering.dishId).not.toBe(acceptance.offering.stallId);
  expect(acceptance.offering.price === null || /^\d+\.\d{2}$/.test(acceptance.offering.price)).toBe(true);
  await dialog.getByTestId('record-meal').click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await expect(page.getByTestId('meal-history-record')).toContainText(dishName);
  const [meal] = await localRows(page, 'meals');
  expect(meal.snapshot).toEqual(acceptance.offering);
  expect(meal.acceptanceId).toBe(acceptance.id);
  await page.reload();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
}

test('anonymous vertical flow preserves identity and price across campus/filter/reroll/meal', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByRole('combobox', { name: '校区', exact: true }).click();
  await page.getByRole('option', { name: '南校区', exact: true }).click();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect.poll(async () => (await localRows(page, 'catalog')).some(row => row.campusId === south)).toBe(true);
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect(page.getByRole('heading', { name: '看看有什么' })).toBeVisible();
  await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(4);
  await page.getByRole('searchbox').fill('示范菜2-1-1');
  await expect(page.locator('.offering-card')).toHaveCount(1);
  await page.getByRole('searchbox').fill('');
  await page.getByRole('combobox', { name: '校区', exact: true }).click();
  await page.getByRole('option', { name: '北校区', exact: true }).click();
  await expect(page.locator('.offering-card').first()).toContainText('北校区');
  await expect(page.getByText('正在更新菜单…', { exact: true })).toHaveCount(0);
  const allDayCount = await page.locator('.offering-card').count();
  await page.getByRole('button', { name: '当前可选' }).click();
  await expect.poll(() => page.locator('.offering-card').count()).toBeLessThan(allDayCount);
  await expect(page.locator('.unavailable-label')).toHaveCount(0);
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await decideAndRecord(page);
});

test('Explore filters stay local and Decide starts with all canteens', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()); });
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect(page.getByRole('button', { name: '从当前范围帮我选' })).toHaveCount(0);
  await page.getByRole('combobox', { name: '食堂', exact: true }).click();
  const canteenOption = page.getByRole('option').filter({ hasText: /食堂/ }).nth(1);
  const canteenName = (await canteenOption.innerText()).trim();
  await canteenOption.click();
  await expect(page.locator('.offering-card').first()).toContainText(canteenName);
  await page.screenshot({ path: info.outputPath('explore-canteen-scope.png'), fullPage: true });
  await page.getByRole('searchbox').fill('不存在的搜索结果');
  await expect(page.getByRole('heading', { name: '没有符合筛选条件的菜品' })).toBeVisible();
  await page.getByRole('searchbox').fill('');
  const card = page.locator('.offering-card').first();
  await card.getByRole('button', { name: /^收藏/ }).click();
  await page.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(page.locator('.offering-card')).toHaveCount(1);
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await expect(page).toHaveURL('/');
  await page.locator('.decision-scope summary').click();
  await expect(page.getByRole('combobox', { name: '食堂' })).toContainText('全部食堂');
  expect(requests).toEqual([]);
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await page.locator('.offering-card').first().getByRole('link').click();
  await expect(page.locator('.offering-detail')).toBeVisible();
  await page.screenshot({ path: info.outputPath('offering-detail-signals.png'), fullPage: true });
});

test('public account links show appearance without login or email tasks', async ({ page }) => {
  await page.goto('/account?returnTo=https://example.invalid&error=state_mismatch');
  await expect(page).toHaveURL('/account/appearance');
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByLabel(/角色|权限|邮箱|密码/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /登录/ })).toHaveCount(0);
  await page.goto('/feedback');
  await expect(page.getByRole('heading', { name: '暂无法提交反馈' })).toBeVisible();
  await expect(page.getByRole('link', { name: /登录/ })).toHaveCount(0);
});

test('Admin password sign-in ignores legacy provider availability', async ({ page }) => {
  await page.route('**/api/v1/auth/providers', route => route.fulfill({ json: { henau: true } }));
  await page.goto('/admin?error=state_mismatch');
  await expect(page.getByLabel('用户名')).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '恢复管理会话' })).toHaveCount(0);
});

test('authenticated Web session reads cloud history and imports newly recorded meals', async ({ page }) => {
  const cloudMealId = '00000000-0000-4000-8000-000000000099';
  const schoolId = '00000000-0000-4000-8000-000000000001';
  const campusId = north;
  const snapshot = {
    id: '00000000-0000-4000-8000-000000000098', schoolId, dishId: '00000000-0000-4000-8000-000000000097',
    dishName: '云端历史菜', stallId: '00000000-0000-4000-8000-000000000096', stallName: '测试窗口',
    campusId, campusName: '北校区', canteenId: '00000000-0000-4000-8000-000000000095',
    canteenName: '测试食堂', floorId: '00000000-0000-4000-8000-000000000094', floorLabel: '1F',
    price: '12.00', currency: 'CNY', availability: 'unknown',
  };
  const cloudMeal = {
    id: cloudMealId, source: 'anonymous-import', acceptanceId: null, occurredAt: '2026-10-12T04:00:00.000Z',
    recordedAt: '2026-10-12T04:00:00.000Z',
    snapshot: { schemaVersion: 1, schoolId, offering: snapshot, label: snapshot.dishName, price: snapshot.price, currency: snapshot.currency, priceSource: 'anonymous-import', timezone: 'Asia/Shanghai', localDate: '2026-10-12' },
  };
  let imported = false;
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByRole('combobox', { name: '校区', exact: true }).click();
  await page.getByRole('option', { name: '南校区', exact: true }).click();
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { emailVerified: false }, session: {} } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000093', email: 'user@example.test', schoolId, defaultCampusId: campusId } }));
  await page.route('**/api/v1/meal-logs/import', async route => { imported = true; await route.fulfill({ json: { imported: 1, duplicates: 0 } }); });
  await page.route('**/api/v1/meal-logs?*', route => route.fulfill({ json: { items: [cloudMeal], nextCursor: null } }));
  await page.route('**/api/v1/ratings/*/me', route => route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ detail: 'Rating not found' }) }));
  await page.reload();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect(page.getByRole('combobox', { name: '校区', exact: true })).toContainText('北校区');
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByTestId('meal-history-record')).toContainText('云端历史菜');
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await page.getByTestId('draw').click();
  await page.getByTestId('accept').click();
  await page.getByRole('dialog').getByTestId('record-meal').click();
  await expect.poll(() => imported).toBe(true);
  await expect(page.getByRole('dialog')).toContainText('顺手评价一下');
  await page.getByRole('button', { name: '稍后再说' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('offline reload opens shell/catalog, draws and records, never caches private/auth/admin', async ({ page, context }, info) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // First navigation can precede activation; a controlled online reload warms public runtime cache.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByTestId('draw')).toBeEnabled();
  const navigation = await context.newPage();
  await navigation.goto('/');
  await navigation.waitForFunction(() => !!navigator.serviceWorker.controller);
  for (const path of ['/admin?from=online', '/Admin?from=online', '/ADMIN/catalog', '/%61dmin?from=online']) {
    const response = await navigation.goto(path, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    expect(response?.fromServiceWorker()).toBe(false);
  }
  await navigation.close();
  await page.evaluate(async () => {
    await Promise.all(['/api/v1/meal-logs', '/api/v1/ratings/00000000-0000-4000-8000-000000000500/me', '/api/auth/get-session', '/admin', '/api/v1/bootstrap?private-probe=1'].map(path => fetch(path, { headers: { Authorization: 'Bearer invalid' } }).catch(() => null)));
  });
  await expect.poll(() => page.evaluate(async () => {
    const cache = await caches.open('eat-public-catalog-v1');
    return (await cache.keys()).some(request => new URL(request.url).pathname === '/api/v1/offerings');
  })).toBe(true);
  const cached = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname + new URL(request.url).search);
    return paths;
  });
  expect(cached.filter(path => /^\/(?:api\/(?:auth|v1\/(?:auth|admin|me|meal-logs|ratings))|admin|auth)(?:\/|$|\?)|private-probe/.test(path))).toEqual([]);
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(2);
  await context.route('**/api/v1/**', route => route.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: '看看有什么' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '当前使用离线菜单' })).toBeVisible();
  expect(await page.locator('.offering-card').count()).toBeGreaterThan(2);
  const favorite = page.locator('.offering-card').first().getByRole('button', { name: /^收藏/ });
  await favorite.click();
  await expect.poll(async () => (await localRows(page, 'favorites')).length).toBe(1);
  await page.screenshot({ path: info.outputPath('offline-explore.png'), fullPage: true });
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await decideAndRecord(page);
});

test('network failure while browser remains online clearly marks cached catalog stale', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('eat-public-catalog-v1')).keys()).some(request => new URL(request.url).pathname === '/api/v1/offerings'))).toBe(true);
  await context.route('**/api/v1/**', route => route.abort('failed'));
  await page.reload();
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: '当前使用离线菜单' })).toBeVisible();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByTestId('draw').click();
  await expect(page.getByRole('dialog')).toContainText('离线菜单，价格和可售状态请到窗口确认。');
  await page.clock.setFixedTime(new Date('2026-10-12T18:00:00Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '已保存菜单暂无可抽选菜品' })).toBeVisible();
  await expect(page.getByTestId('draw')).toHaveCount(0);
});
