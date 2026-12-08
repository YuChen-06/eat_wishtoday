import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
});

for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`appearance stays available to visitors ${width}px ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByTestId('draw')).toBeEnabled();
    await shot(page, info, 'decide');
    if (width >= 960) {
      await page.getByRole('combobox', { name: '校区', exact: true }).click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await shot(page, info, 'campus-select-open');
      await page.keyboard.press('Escape');
    }
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    await expect(page.locator('form')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '我的账号' })).toHaveCount(0);
    await shot(page, info, 'appearance');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

test('campus Select supports keyboard selection and Escape focus return', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  const campus = page.getByRole('combobox', { name: '校区', exact: true });
  await campus.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('listbox')).toBeVisible();
  const options = page.getByRole('option');
  const labels = await options.allTextContents();
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(options.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(campus).toContainText(labels.at(-1)!);
  await expect(campus).toBeFocused();
  await campus.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(campus).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(campus).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(campus).toBeFocused();
});

test('daily dish and stall exclusions are explicit, persistent and individually reversible', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  for (const kind of ['dish', 'stall']) {
    await page.getByTestId('draw').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: kind === 'dish' ? /今天.*(?:道菜|此菜)/ : /今天.*(?:窗口)/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '今天不选' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^恢复选择/ })).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole('button', { name: /^恢复选择/ })).toHaveCount(1);
    await page.getByRole('button', { name: /^恢复选择/ }).click();
    await expect(page.getByRole('button', { name: /^恢复选择/ })).toHaveCount(0);
    await expect(page.getByTestId('draw')).toBeEnabled();
  }
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(0);
});

test('Offering detail links Explore and History while anonymous meal stays local', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await page.locator('.offering-card').first().locator('.offering-card-content').click();
  await expect(page.getByRole('heading', { name: '大家的评分' })).toBeVisible();
  const dish = await page.getByRole('heading', { level: 1 }).innerText();
  await expect(page.getByText('近30天暂无公开用餐记录',{exact:true})).toHaveCount(0);
  await expect(page.getByText('暂无菜品照片')).toHaveCount(0);
  await shot(page, info, 'offering-detail-no-photo');
  await page.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消收藏', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '记录这餐', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '补记一餐' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '保存用餐记录' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByTestId('meal-history-record')).toContainText(dish);
  await page.getByRole('link', { name: dish, exact: true }).click();
  await expect(page).toHaveURL(/\/offerings\//);
  await expect(page.getByRole('heading', { level: 1, name: dish })).toBeVisible();
  await expect(page.getByText('近30天暂无公开用餐记录',{exact:true})).toHaveCount(0);
  await page.getByRole('heading', { level: 1 }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, info, 'offering-detail-desktop-no-photo');
});

test('Offering detail uses Offering photo first and shows Stall wayfinding photo',async({page},info)=>{
  const bytes=await readFile('tests/fixtures/synthetic-media.webp');
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/,async route=>{
    const response=await route.fetch();const body=await response.json();
    body.media={offering:[{id:'00000000-0000-4000-8000-000000000901',url:'/api/v1/media/00000000-0000-4000-8000-000000000901',thumbnailUrl:'/api/v1/media/00000000-0000-4000-8000-000000000901?variant=thumb',altText:'番茄炒蛋实物照片',width:480,height:360,sortOrder:0,cover:true}],dish:[],stall:[{id:'00000000-0000-4000-8000-000000000902',url:'/api/v1/media/00000000-0000-4000-8000-000000000902',thumbnailUrl:'/api/v1/media/00000000-0000-4000-8000-000000000902?variant=thumb',altText:'家常小炒窗口入口',width:480,height:360,sortOrder:0,cover:true}]};
    await route.fulfill({response,json:body});
  });
  await page.route('**/api/v1/media/**',route=>route.fulfill({status:200,contentType:'image/webp',body:bytes}));
  await page.setViewportSize({width:390,height:844});await page.goto('/explore');
  await page.locator('.offering-card').first().locator('.offering-card-content').click();
  await expect(page.getByRole('img',{name:'番茄炒蛋实物照片'})).toBeVisible();
  await page.getByRole('img',{name:'家常小炒窗口入口'}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading',{name:'窗口照片'})).toBeVisible();
  await shot(page,info,'offering-detail-with-wayfinding-photos');
  await page.setViewportSize({width:1280,height:900});await shot(page,info,'offering-detail-desktop-with-photos');
});

test('Offering detail falls back to Dish photo when Offering image is missing',async({page})=>{
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/,async route=>{
    const response=await route.fetch();const body=await response.json();
    body.media={offering:[{id:'00000000-0000-4000-8000-000000000911',url:'/api/v1/media/00000000-0000-4000-8000-000000000911',thumbnailUrl:'/api/v1/media/00000000-0000-4000-8000-000000000911?variant=thumb',altText:'窗口售卖照片',width:480,height:360,sortOrder:0,cover:true}],dish:[{id:'00000000-0000-4000-8000-000000000912',url:'/api/v1/media/00000000-0000-4000-8000-000000000912',thumbnailUrl:'/api/v1/media/00000000-0000-4000-8000-000000000912?variant=thumb',altText:'菜品通用照片',width:480,height:360,sortOrder:0,cover:true}],stall:[]};
    await route.fulfill({response,json:body});
  });
  await page.route('**/api/v1/media/00000000-0000-4000-8000-000000000911',route=>route.fulfill({status:404,contentType:'application/problem+json',body:JSON.stringify({title:'Not found'})}));
  await page.route('**/api/v1/media/00000000-0000-4000-8000-000000000912',async route=>route.fulfill({status:200,contentType:'image/webp',body:await readFile('tests/fixtures/synthetic-media.webp')}));
  await page.goto('/explore');await page.locator('.offering-card').first().locator('.offering-card-content').click();
  await expect(page.getByRole('img',{name:'菜品通用照片'})).toBeVisible();
});

test('Decision result opens Offering detail without accepting or recording the meal', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByTestId('draw').click();
  const result = await page.locator('.result-sheet .reel-dish').innerText();
  await page.getByRole('dialog').getByRole('button', { name: '查看菜品详情' }).click();
  await expect(page.getByRole('heading', { level: 1, name: result })).toBeVisible();
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(0);
});

test('saved-meal Toast does not block navigation, expires and dismisses on outside tap', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  const saveMeal = async () => {
    await page.getByTestId('draw').click();
    await page.getByTestId('accept').click();
    await page.getByRole('dialog').getByTestId('record-meal').click();
    await expect(page.locator('.feedback-toast')).toContainText('已保存用餐记录，仅保存在此设备。');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await saveMeal();
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect(page.locator('.feedback-toast')).toHaveCount(0, { timeout: 9000 });
  await saveMeal();
  await expect(page.getByRole('button', { name: '关闭提示' })).toHaveCount(0);
  await page.mouse.click(5, 5);
  await expect(page.locator('.feedback-toast')).toHaveCount(0);
});

test('failed local exclusion write keeps result and never claims exclusion succeeded', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(page.getByTestId('reroll')).toBeEnabled();
  const originalDish = await dialog.locator('.reel-dish').innerText();
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    const prototype = IDBDatabase.prototype as IDBDatabase & { restoreTransactions?: () => void };
    prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      const stores = typeof args[0] === 'string' ? [args[0]] : Array.from(args[0]);
      if (args[1] === 'readwrite' && stores.includes('preferences')) throw new DOMException('Preview storage quota exceeded', 'QuotaExceededError');
      return original.apply(this, args);
    };
    prototype.restoreTransactions = () => { prototype.transaction = original; delete prototype.restoreTransactions; };
  });
  await dialog.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('menuitem', { name: '今天不吃这道菜' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.reel-dish')).toHaveText(originalDish);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: /^恢复选择/ })).toHaveCount(0);
  await expect(page.locator('.feedback-toast').filter({ hasText: '今天不选这道菜。' })).toHaveCount(0);
  await page.evaluate(() => { (IDBDatabase.prototype as IDBDatabase & { restoreTransactions?: () => void }).restoreTransactions?.(); });
  await dialog.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('menuitem', { name: '今天不吃这道菜' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^恢复选择/ })).toHaveCount(1);
});

for (const width of [360, 390, 430]) test(`decision result hierarchy fits ${width}px mobile`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (width === 360) await page.addInitScript(() => localStorage.setItem('eat-wishtoday.appearance.v1', JSON.stringify({ appearance: 'light', accent: 'jade', textSize: 'largest' })));
  await page.goto('/');
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  if (width === 360) await expect(page.locator('html')).toHaveAttribute('data-text-size', 'largest');
  await expect(dialog.getByTestId('accept')).toBeVisible();
  await expect(dialog.getByTestId('reroll')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '收藏这道菜' })).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.getByRole('button', { name: '查看菜品详情' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await dialog.getByRole('button', { name: '更多操作' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '更多操作' })).toBeFocused();
  const buttonWidths = await dialog.evaluate(element => [...element.querySelectorAll<HTMLButtonElement>('[data-testid="accept"], [data-testid="reroll"], .favorite-sheet-button, .action-menu-trigger')].map(button => Math.round(button.getBoundingClientRect().width)));
  expect(buttonWidths.slice(0, 2).every(width => width > buttonWidths[2]!)).toBe(true);
  if (width === 390) await shot(page, info, 'decision-result-hierarchy');
});

test('Offering detail shows a transport state and retries the read on request', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/, async route => {
    attempts++;
    if (attempts === 1) return route.abort();
    await route.continue();
  });
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  await expect(card).toBeVisible();
  const dish = await card.getByRole('heading').innerText();
  await card.getByRole('link', { name: new RegExp(dish) }).click();
  const detailError = page.getByRole('alert');
  await expect(detailError).toContainText('暂时连接不上服务');
  await expect(page.getByText('暂时连接不上服务')).toBeVisible();
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible();
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('heading', { name: dish, exact: true })).toBeVisible();
  expect(attempts).toBe(2);
});
