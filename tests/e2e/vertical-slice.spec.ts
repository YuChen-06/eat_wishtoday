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

test.describe('draw eligibility at night', () => {
  test.use({ serviceWorkers: 'block' });
  test('browser draws and saves unknown hours while excluding closed and disabled offerings', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-12T18:00:00Z'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/v1/offerings?**', async route => {
      const response = await route.fetch();
      const body = await response.json();
      const [unknown, ended, closed, disabled] = body.items;
      const items = [
        { ...unknown, dishName: '时段待确认的主餐', availability: 'unknown', schedules: [], exceptions: [] },
        { ...ended, availability: 'available', schedules: [{ weekday: 2, startMinute: 660, endMinute: 780, overnight: false }], exceptions: [] },
        { ...closed, availability: 'unknown', schedules: [], exceptions: [{ localDate: '2026-10-13', startMinute: 0, endMinute: 1440, kind: 'closed' }] },
        { ...disabled, enabled: false, availability: 'unknown', schedules: [], exceptions: [] },
      ];
      await route.fulfill({ response, json: { ...body, items, nextCursor: null } });
    });
    await page.goto('/');
    await page.getByTestId('draw').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.reel-dish')).toHaveText('时段待确认的主餐');
    await page.getByTestId('reroll').click();
    await expect(dialog.locator('.reel-dish')).toHaveText('时段待确认的主餐');
    await page.getByTestId('accept').click();
    await expect(dialog.getByTestId('record-meal')).toBeEnabled();
    const [saved] = await localRows(page, 'acceptances');
    expect(saved.offering).toMatchObject({ dishName: '时段待确认的主餐', availability: 'unknown' });
    await page.reload();
    await expect(page.getByText('已决定，待记录')).toBeVisible();
    await page.getByTestId('draw').click();
    await dialog.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: '今天不吃这道菜' }).click();
    await expect(page.getByTestId('draw')).toBeDisabled();
    await page.getByRole('link', { name: '查看菜单' }).click();
    await expect(page.getByRole('heading', { name: '时段待确认的主餐' })).toBeVisible();
    await expect(page.locator('.offering-card')).toHaveCount(4);
  });

  for (const change of ['closed', 'removed'] as const) {
    test(`first acceptance rejects a ${change} offering after catalog refresh`, async ({ page }) => {
      let refreshed = false;
      await page.route('**/api/v1/offerings?*', async route => {
        const response = await route.fetch();
        const body = await response.json();
        const [offering] = body.items;
        const exceptions = refreshed && change === 'closed'
          ? [{ localDate: '2026-10-12', startMinute: 0, endMinute: 1440, kind: 'closed' }]
          : [];
        const items = refreshed && change === 'removed' ? [] : [{ ...offering, schedules: [], exceptions }];
        await route.fulfill({ response, json: { ...body, items, nextCursor: null } });
      });
      await page.goto('/');
      await page.getByTestId('draw').click();
      await expect(page.getByTestId('reroll')).toBeEnabled();
      refreshed = true;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.getByTestId('reroll')).toBeDisabled();
      await page.getByTestId('accept').click();
      await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('这道菜当前不可选，请再抽一次或查看菜单。');
      expect(await localRows(page, 'acceptances')).toEqual([]);
    });
  }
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
  await expect(page.getByText('当前时段暂无可选菜品。', { exact: true })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
  await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(4);
  await page.getByRole('searchbox').fill('示范菜2-1-1');
  await expect(page.locator('.offering-card')).toHaveCount(1);
  await page.getByRole('searchbox').fill('');
  await page.getByRole('combobox', { name: '校区', exact: true }).click();
  await page.getByRole('option', { name: '北校区', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('北校区');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await expect(page.getByText('正在加载菜单…', { exact: true })).toHaveCount(0);
  const allDayCount = await page.locator('.offering-card' ).count();
  await expect(page.locator('.offering-card' )).toHaveCount(allDayCount);
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await decideAndRecord(page);
});

test('Explore filters stay local and Decide starts with all canteens', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/offerings') requests.push(request.url()); });
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect(page.getByRole('button', { name: '从这个食堂帮我选' })).toHaveCount(0);
  await page.getByRole('combobox', { name: '食堂', exact: true }).click();
  const canteenOption = page.getByRole('option').filter({ hasText: /食堂/ }).nth(1);
  const canteenName = (await canteenOption.innerText()).trim();
  await canteenOption.click();
  await expect(page.locator('.offering-card').first()).toContainText(canteenName);
  await page.screenshot({ path: info.outputPath('explore-canteen-scope.png'), fullPage: true });
  await page.getByRole('searchbox').fill('不存在的搜索结果');
  await expect(page.getByRole('heading', { name: '没有符合筛选条件的菜品' })).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: '从这个食堂帮我选' }).click();
  await expect(page.locator('.decision-scope')).toContainText(canteenName);
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.decision-scope')).toContainText('全部食堂');
  expect(requests).toEqual([]);
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await page.locator('.offering-card').first().getByRole('link').click();
  await expect(page.locator('.offering-detail')).toBeVisible();
  await page.screenshot({ path: info.outputPath('offering-detail-signals.png'), fullPage: true });
});

test('Decide deep links survive a same-campus refresh and clear on campus switch', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  const campus = page.getByRole('combobox', { name: '校区', exact: true });
  const canteen = page.getByRole('combobox', { name: '食堂', exact: true });
  const scope = page.getByRole('combobox', { name: '食堂' });
  const draw = page.getByTestId('draw');
  await expect(campus).toContainText('北校区');
  await canteen.click();
  const option = page.getByRole('option').filter({ hasText: /北校区.*食堂/ }).first();
  const canteenName = (await option.innerText()).trim();
  await option.click();
  await page.getByRole('button', { name: '从这个食堂帮我选' }).click();
  await expect(scope).toContainText(canteenName);
  const deepLink = page.url();
  expect(new URL(deepLink).searchParams.get('canteenId')).toBeTruthy();
  await page.reload();
  await expect(page).toHaveURL(deepLink);
  await expect(scope).toContainText(canteenName);
  await expect(draw).toBeEnabled();

  await campus.click();
  await page.getByRole('option', { name: '南校区', exact: true }).click();
  await expect(page).toHaveURL('/');
  await page.reload();
  await expect(campus).toContainText('南校区');
  await expect(scope).toContainText('全部食堂');
  await expect(draw).toBeEnabled();
  await page.goto(deepLink);
  await expect(draw).toBeEnabled();
  await expect(page).toHaveURL('/');
  await draw.click();
  await expect(page.getByRole('dialog', { name: '抽取结果' })).toBeVisible();
  await page.getByTestId('accept').click();
  await expect(page.getByText('已决定，待记录')).toBeVisible();
  const acceptances = await localRows(page, 'acceptances');
  expect(acceptances.find(row => row.status === 'active')?.offering.campusId).toBe(south);

  await page.goto('/?from=explore&canteenId=00000000-0000-4000-8000-000000000099');
  await expect(draw).toBeEnabled();
  await expect(page).toHaveURL('/');
  await campus.click();
  await page.getByRole('option', { name: '北校区', exact: true }).click();
  await expect(campus).toContainText('北校区');
  await page.goto(deepLink);
  await expect(scope).toContainText(canteenName);
  await expect(page).toHaveURL(deepLink);
});

test.describe('a canteen deep link with an unavailable menu', () => {
  test.use({ serviceWorkers: 'block' });
  test('keeps the selected canteen even when other canteens have candidates', async ({ page }) => {
    const canteenId = '00000000-0000-4000-8000-000000000100';
    const deepLink = `/?from=explore&canteenId=${canteenId}`;
    await page.route('**/api/v1/offerings?*', async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.items = body.items.map((item: { canteenId: string }) => item.canteenId === canteenId ? { ...item, schedules: [{ weekday: 1, startMinute: 780, endMinute: 840, overnight: false }], exceptions: [] } : item);
      await route.fulfill({ response, json: body });
    });
    await page.goto(deepLink);
    const scope = page.locator('.decision-scope');
    const draw = page.getByTestId('draw');
    await expect(page.getByText('当前食堂暂无可选菜品。')).toBeVisible();
    await expect(scope).toContainText('北校区一食堂');
    await expect(draw).toBeDisabled();
    await expect(page).toHaveURL(deepLink);
    await page.getByRole('combobox', { name: '食堂', exact: true }).click();
    await page.getByRole('option', { name: '全部食堂', exact: true }).click();
    await expect(draw).toBeEnabled();
  });
});

test('Admin password sign-in ignores legacy provider availability', async ({ page }) => {
  await page.route('**/api/v1/auth/providers', route => route.fulfill({ json: { henau: true } }));
  await page.goto('/admin?error=state_mismatch');
  await expect(page.getByLabel('用户名')).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '恢复管理会话' })).toHaveCount(0);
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
  await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '离线菜单' })).toBeVisible();
  expect(await page.locator('.offering-card').count()).toBeGreaterThan(2);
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
  await expect(page.getByRole('status').filter({ hasText: '离线菜单' })).toBeVisible();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByTestId('draw').click();
  await expect(page.getByRole('dialog')).toContainText('离线菜单，价格和可售状态请到窗口确认。');
  await page.clock.setFixedTime(new Date('2026-10-12T18:00:00Z'));
  await page.reload();
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('离线菜单，价格和可售状态请到窗口确认。');
  await dialog.getByTestId('accept').click();
  await expect(dialog.getByTestId('record-meal')).toBeEnabled();
  const [saved] = await localRows(page, 'acceptances');
  expect(saved.offering.availability).toBe('unknown');
});
