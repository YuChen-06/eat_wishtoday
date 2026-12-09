import { expect, test, type Page, type TestInfo } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
});

test('Explore search keeps composed CJK input intact', async ({ page }) => {
  await page.goto('/explore');
  const search = page.getByRole('searchbox', { name: '搜索菜品或窗口' });
  await expect(search).toBeVisible();
  await expect(page.locator('.offering-card').first()).toBeVisible();
  const initialCount = await page.locator('.offering-card').count();
  expect(initialCount).toBeGreaterThan(2);
  await search.evaluate((element) => {
    const input = element as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
  });
  await search.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    valueSetter?.call(input, '示范菜1-1-1');
    input.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: '示范菜1-1-1' }));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: '示范菜1-1-1', inputType: 'insertCompositionText', isComposing: true }));
  });
  await expect(search).toHaveValue('示范菜1-1-1');
  await expect(page.locator('.offering-card')).toHaveCount(initialCount);
  await search.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '示范菜1-1-1' })));
  await expect(page.locator('.offering-card')).toHaveCount(2);
  await expect(page.locator('.offering-card h2')).toHaveText(['示范菜1-1-1', '示范菜1-1-1']);
  await search.fill('不存在');
  await expect(page.locator('.offering-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '没有符合筛选条件的菜品' })).toBeVisible();
});

test('a public Explore Offering opens detail without an unexpected 404',async({page})=>{
  const failures:string[]=[];page.on('response',response=>{if(/\/api\/v1\/offerings\/[0-9a-f-]+$/.test(new URL(response.url()).pathname)&&response.status()===404)failures.push(response.url());});
  await page.goto('/explore');const card=page.locator('.offering-card').first();await expect(card).toBeVisible();const dish=await card.getByRole('heading').innerText();expect(await card.locator('.offering-card-content button').count()).toBe(0);
  await card.getByRole('link',{name:new RegExp(dish)}).click();await expect(page).toHaveURL(/\/offerings\//);await expect(page.getByRole('heading',{name:dish,level:1,exact:true})).toBeVisible();expect(failures).toEqual([]);
});

test('a genuine unavailable detail 404 is shown once with an understandable stale-menu message',async({page})=>{
  let requests=0;await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/,route=>{requests++;return route.fulfill({status:404,contentType:'application/problem+json',json:{title:'Not found',status:404,detail:'Offering not found',code:'offering_not_found'}});});
  await page.goto('/explore');const card=page.locator('.offering-card').first();await expect(card).toBeVisible();const dish=await card.getByRole('heading').innerText();await card.getByRole('link',{name:new RegExp(dish)}).click();
  await expect(page.getByRole('alert').filter({hasText:'这个菜品已下架或暂不可用'})).toBeVisible();expect(requests).toBe(1);
});

test('Explore filters fit narrow mobile widths',async({page})=>{
  await page.setViewportSize({width:320,height:760});await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  expect(await page.locator('.offering-card').count()).toBeGreaterThan(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('anonymous History can record a manual meal locally without creating a draw', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date());
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    const catalog = await response.json();
    catalog.items = catalog.items.map((item: { dishName: string }) => item.dishName.includes('河南烩面')
      ? { ...item, pricingMode: 'variable', pricingNote: '¥1.48/50克', price: null } : item);
    await route.fulfill({ response, json: catalog });
  });
  const mealPosts:string[]=[];
  page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/api/v1/meal-logs'))mealPosts.push(request.url());});
  await page.goto('/history');
  await page.getByRole('button',{name:'补记一餐'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const search=page.getByRole('searchbox',{name:'搜索菜品或窗口'});
  await search.fill('河南烩面');
  const result = page.getByRole('button',{name:/河南烩面/}).first();
  await expect(result).toContainText('¥1.48/50克');
  await result.click();
  await expect(page.getByRole('dialog').getByText('¥1.48/50克')).toBeVisible();
  await screenshot(page,info,'manual-meal-selected');
  await page.getByRole('button',{name:'保存用餐记录'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
  await expect(page.getByText('用餐记录仅保存在此设备。')).toBeVisible();
  await screenshot(page,info,'manual-meal-history');
  expect(mealPosts).toEqual([]);
  await page.reload();
  const savedMeal = page.getByTestId('meal-history-record');
  await expect(savedMeal).toContainText('河南烩面');
  await expect(savedMeal).toContainText('¥1.48/50克');
  await savedMeal.getByRole('link', { name: /河南烩面/ }).click();
  await expect(page.locator('.detail-price')).toHaveText('¥1.48/50克');
});

test('detail shows known closures and keeps manual meal recording', async ({ page }) => {
  let closed = true;
  await page.route('**/api/v1/offerings/*', async route => {
    const response = await route.fetch();
    const detail = await response.json();
    const exceptions = closed ? [{ localDate: '2026-10-12', startMinute: 0, endMinute: 1440, kind: 'closed' }] : [];
    await route.fulfill({ response, json: { ...detail, offering: { ...detail.offering, schedules: [], exceptions } } });
  });
  await page.goto('/explore');
  await page.locator('.offering-card-content').first().click();
  await expect(page.getByText('当前不在供应时段')).toBeVisible();
  await page.getByRole('button', { name: '记录这餐' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: '保存用餐记录' })).toBeVisible();

  closed = false;
  await page.reload();
  await expect(page.locator('.detail-price')).toBeVisible();
  await expect(page.locator('.detail-hero .quiet-note')).toHaveCount(0);
});

test('a 200-character price note wraps in detail, draw and history at 320px', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const pricing = { pricingMode: 'variable', price: null, pricingNote: 'A'.repeat(200) };
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    const [offering] = body.items;
    await route.fulfill({ response, json: { ...body, items: [{ ...offering, ...pricing, schedules: [], exceptions: [] }], nextCursor: null } });
  });
  await page.route('**/api/v1/offerings/*', async route => {
    const response = await route.fetch();
    const detail = await response.json();
    await route.fulfill({ response, json: { ...detail, offering: { ...detail.offering, ...pricing } } });
  });

  await page.goto('/');
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.result-price')).toHaveText(pricing.pricingNote);
  expect(await dialog.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(element => element.clientWidth));
  await screenshot(page, info, '320-long-price-result');
  await dialog.getByRole('button', { name: '查看菜品详情' }).click();
  await expect(page.locator('.detail-price')).toHaveText(pricing.pricingNote);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await screenshot(page, info, '320-long-price-detail');

  await page.goto('/');
  await page.getByTestId('draw').click();
  await expect(dialog.locator('.result-price')).toHaveText(pricing.pricingNote);
  await dialog.getByTestId('accept').click();
  await dialog.getByTestId('record-meal').click();
  const history = page.getByTestId('meal-history-record');
  await expect(history.locator('.price')).toHaveText(pricing.pricingNote);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await history.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(await history.evaluate(element => element.clientWidth));
  await screenshot(page, info, '320-long-price-history');
});

test('desktop Explore shows the expanded synthetic catalog compactly', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(20);
  await screenshot(page, info, 'explore-populated-desktop-dark');
});

test('closing an active reel cancels its timers before the next draw', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.goto('/');
  await page.getByTestId('draw').click();
  await expect(page.getByTestId('reroll')).toBeDisabled();
  await page.getByRole('button', { name: '关闭结果' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(180);
  await page.getByTestId('draw').click();
  await expect(page.getByTestId('reroll')).toBeEnabled();
  const finalDish = await page.locator('.result-sheet .reel-dish').textContent();
  await expect(page.locator('.result-sheet [aria-live="polite"]')).toHaveText(`抽中${finalDish}。`);
});

test('reduced motion settles the real draw without starting a reel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByTestId('draw').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.getByTestId('reroll').isEnabled()).toBe(true);
  const dish = await page.locator('.result-sheet .reel-dish').innerText();
  await expect(page.locator('.result-sheet [aria-live="polite"]')).toHaveText(`抽中${dish}。`);
});

test('draw reel settles on one result and announces only the settled item', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(() => {
    (window as Window & { settledAnnouncements?: number }).settledAnnouncements = 0;
    new MutationObserver(records => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest('[aria-live="polite"]')?.textContent?.trim()) (window as Window & { settledAnnouncements?: number }).settledAnnouncements!++;
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByTestId('draw').evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('reroll')).toBeDisabled();
  await expect(page.getByTestId('accept')).toBeDisabled();
  await screenshot(page, info, 'decision-reel-start');
  await page.waitForTimeout(180);
  await screenshot(page, info, 'decision-reel-rolling');
  await page.waitForTimeout(300);
  await screenshot(page, info, 'decision-reel-settling');
  await expect(page.getByTestId('reroll')).toBeEnabled();
  await expect(page.getByTestId('accept')).toBeEnabled();
  await expect(page.locator('.result-sheet [aria-live="polite"]')).toHaveText(/^抽中.+。$/);
  await expect.poll(() => page.evaluate(() => (window as Window & { settledAnnouncements?: number }).settledAnnouncements)).toBe(1);
  await page.getByTestId('reroll').click();
  await expect(page.getByTestId('reroll')).toBeDisabled();
  await expect(page.getByTestId('reroll')).toBeEnabled();
  await expect(page.locator('.result-sheet [aria-live="polite"]')).toHaveText(/^抽中.+。$/);
  await expect.poll(() => page.evaluate(() => (window as Window & { settledAnnouncements?: number }).settledAnnouncements)).toBe(2);
  await screenshot(page, info, 'decision-reel-settled');
});
