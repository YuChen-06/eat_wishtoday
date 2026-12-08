import { expect, test, type Page, type TestInfo } from '@playwright/test';

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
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
  await expect(page.getByRole('alert').filter({hasText:'菜单刚刚更新，这个菜品已不可用'})).toBeVisible();expect(requests).toBe(1);
});

test('Explore filter chips are keyboard toggles and fit narrow mobile widths',async({page})=>{
  await page.setViewportSize({width:320,height:760});await page.goto('/explore');
  const chip=page.getByRole('button',{name:'当前可选'});await expect(chip).toHaveAttribute('aria-pressed','false');
  const box=await chip.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);
  await chip.focus();await page.keyboard.press('Space');await expect(chip).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Space');await expect(chip).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('Offering detail distinguishes empty ratings from empty public meal records',async({page})=>{
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/,async route=>{const response=await route.fetch();const body=await response.json();body.ratingSummary={average:null,count:0,distribution:{1:0,2:0,3:0,4:0,5:0}};body.mealsLast30Days=0;await route.fulfill({response,json:body});});
  await page.goto('/explore');const card=page.locator('.offering-card').first();await expect(card).toBeVisible();const dish=await card.getByRole('heading').innerText();await card.getByRole('link',{name:new RegExp(dish)}).click();
  await expect(page.getByText('暂无评分',{exact:true})).toBeVisible();await expect(page.getByText('近30天暂无公开用餐记录',{exact:true})).toHaveCount(0);await expect(page.getByText('暂无评论',{exact:true})).toHaveCount(0);
});

test('Offering detail shows existing public Rating and recent MealLog facts separately',async({page},info)=>{
  await page.route(/\/api\/v1\/offerings\/[0-9a-f-]+$/,async route=>{const response=await route.fetch();const body=await response.json();body.ratingSummary={average:4.3,count:12,distribution:{1:0,2:1,3:1,4:4,5:6}};body.mealsLast30Days=7;await route.fulfill({response,json:body});});
  await page.goto('/explore');const card=page.locator('.offering-card').first();await expect(card).toBeVisible();const dish=await card.getByRole('heading').innerText();await card.getByRole('link',{name:new RegExp(dish)}).click();
  await expect(page.locator('.detail-ratings')).toContainText('4.3');await expect(page.locator('.detail-ratings')).toContainText('12 个评分');await expect(page.getByText('近30天有 7 次用餐记录',{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath('offering-public-signals.png'),fullPage:true});
});

test('favorite drives the draw, accept and recorded History loop', async ({ page }, info) => {
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/explore');
  await page.getByRole('button', { name: '当前可选', exact: true }).click();
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await screenshot(page, info, 'explore-populated-mobile');
  const card = page.locator('.offering-card').first();
  await expect(card).toBeVisible();
  const dish = await card.getByRole('heading').innerText();
  const favorite = card.getByRole('button', { name: /^收藏/ });
  await favorite.click();
  const savedFavorite = card.getByRole('button', { name: `取消收藏${dish}` });
  await expect(savedFavorite).toHaveAttribute('aria-pressed', 'true');
  await expect(savedFavorite).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('button', { name: `取消收藏${dish}` })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(page.locator('.offering-card')).toHaveCount(1);
  await screenshot(page, info, 'favorite-populated-mobile');

  await page.getByRole('link', { name: '决定', exact: true }).click();
  await page.locator('.decision-scope summary').click();
  await page.getByRole('button', { name: '只从收藏中选择' }).click();
  await expect(page.getByText(/\d+ 个当前可选菜品/)).toHaveCount(0);
  await page.getByTestId('draw').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.result-sheet .reel-dish')).toHaveText(dish);
  await expect(page.locator('.result-sheet [aria-live="polite"]')).toHaveText(`抽中${dish}。`);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByTestId('reroll').click();
    await expect(page.locator('.result-sheet .reel-dish')).toHaveText(dish);
  }
  await expect(page.getByRole('dialog').getByRole('button', { name: '取消收藏' })).toBeVisible();
  await screenshot(page, info, 'result-populated');

  await page.getByRole('dialog').getByTestId('accept').click();
  await page.getByRole('dialog').getByTestId('record-meal').click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await screenshot(page, info, 'history-populated');
});

test('anonymous History can record a manual meal locally without creating a draw', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date());
  const mealPosts:string[]=[];
  page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/api/v1/meal-logs'))mealPosts.push(request.url());});
  await page.goto('/history');
  await page.getByRole('button',{name:'补记一餐'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const search=page.getByRole('searchbox',{name:'搜索菜品或窗口'});
  await search.fill('河南烩面');
  await page.getByRole('button',{name:/河南烩面/}).first().click();
  await screenshot(page,info,'manual-meal-selected');
  await page.getByRole('button',{name:'保存用餐记录'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
  await expect(page.getByTestId('meal-history-record')).toContainText('仅此设备');
  await screenshot(page,info,'manual-meal-history');
  expect(mealPosts).toEqual([]);
  await page.reload();
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
});

test('manual local meals import explicitly with their stable ID after login', async ({page})=>{
  await page.clock.setFixedTime(new Date());
  await page.goto('/history');
  await page.getByRole('button',{name:'补记一餐'}).click();
  await page.getByRole('searchbox',{name:'搜索菜品或窗口'}).fill('河南烩面');
  await page.getByRole('button',{name:/河南烩面/}).first().click();
  await page.getByRole('button',{name:'保存用餐记录'}).click();
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');

  const imported:any[]=[];const cloudItems:any[]=[];
  await page.route('**/api/auth/get-session',route=>route.fulfill({json:{user:{emailVerified:true},session:{}}}));
  await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'00000000-0000-4000-8000-000000000093',email:'student@example.test',nickname:'学生',schoolId:'00000000-0000-4000-8000-000000000001',defaultCampusId:null,schoolIdentityProvider:null}}));
  await page.route('**/api/v1/me/favorites?*',route=>route.fulfill({json:{items:[],nextCursor:null}}));
  await page.route('**/api/v1/meal-logs?*',route=>route.fulfill({json:{items:cloudItems,nextCursor:null}}));
  await page.route('**/api/v1/meal-logs',async route=>{const body=route.request().postDataJSON();const id=route.request().headers()['idempotency-key'];expect(body.source).toBe('manual');expect(body.offeringId).toBeTruthy();expect(id).toMatch(/^[0-9a-f-]{36}$/i);const item={id:'00000000-0000-4000-8000-000000000099',occurredAt:body.occurredAt,snapshot:{offering:null,label:'河南烩面',price:'8.00',currency:'CNY'}};imported.push({id,body});cloudItems.splice(0,cloudItems.length,item);await route.fulfill({status:201,json:item});});
  await page.goto('/account');
  await page.getByRole('button',{name:'导入本机用餐历史'}).click();
  await expect.poll(()=>imported.length).toBe(1);
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
  await expect(page.getByTestId('meal-history-record')).toContainText('已同步');
});

test('authenticated manual meal offers an independent optional Offering rating', async ({ page },info) => {
  const offeringId='00000000-0000-4000-8000-000000000098';
  const cloudItems:any[]=[];
  const offering={id:offeringId,schoolId:'00000000-0000-4000-8000-000000000001',dishId:'00000000-0000-4000-8000-000000000097',dishName:'河南烩面',stallId:'00000000-0000-4000-8000-000000000096',stallName:'烩香窗口',campusId:'00000000-0000-4000-8000-000000000001',campusName:'北校区',canteenId:'00000000-0000-4000-8000-000000000095',canteenName:'林荫食堂',floorId:'00000000-0000-4000-8000-000000000094',floorLabel:'1层',price:'8.00',currency:'CNY',availability:'available',enabled:true,schedules:[],exceptions:[]};
  let manualCommandKey='';
  let savedRating:any=null;let ratingRevision=0;let ratingRevoked=false;let revokeAttempts=0;let saveAttempts=0;
  await page.route('**/api/auth/get-session',route=>route.fulfill({json:{user:{emailVerified:true},session:{}}}));
  await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'00000000-0000-4000-8000-000000000093',email:'student@example.test',nickname:'学生',schoolId:'00000000-0000-4000-8000-000000000001',defaultCampusId:null,schoolIdentityProvider:null}}));
  await page.route('**/api/v1/me/favorites?*',route=>route.fulfill({json:{items:[],nextCursor:null}}));
  await page.route('**/api/v1/meal-logs?*',route=>route.fulfill({json:{items:cloudItems,nextCursor:null}}));
  await page.route('**/api/v1/meal-logs',async route=>{manualCommandKey=route.request().headers()['idempotency-key']??'';expect(route.request().postDataJSON().source).toBe('manual');const item={id:'00000000-0000-4000-8000-000000000099',occurredAt:route.request().postDataJSON().occurredAt,snapshot:{offering,label:'河南烩面',price:'8.00',currency:'CNY'}};cloudItems.splice(0,cloudItems.length,item);await route.fulfill({status:201,json:item});});
  await page.route('**/api/v1/ratings/*/me',route=>savedRating?route.fulfill({headers:{ETag:`"${ratingRevision}"`},json:savedRating}):route.fulfill({status:404,contentType:'application/problem+json',body:JSON.stringify({detail:'Rating not found'})}));
  await page.route('**/api/v1/ratings/*',async route=>{
    if(route.request().method()==='PUT'){saveAttempts++;if(saveAttempts===1){await route.fulfill({status:503,contentType:'application/problem+json',body:JSON.stringify({detail:'评分服务暂时不可用'})});return;}ratingRevision++;savedRating={ratingId:'00000000-0000-4000-8000-000000000097',offeringId,...route.request().postDataJSON(),comment:route.request().postDataJSON().comment??null,status:'active',revision:ratingRevision};await route.fulfill({status:ratingRevision===1?201:200,headers:{ETag:`"${ratingRevision}"`},json:savedRating});return;}
    if(route.request().method()==='DELETE'){revokeAttempts++;if(revokeAttempts===1){await route.fulfill({status:503,contentType:'application/problem+json',body:JSON.stringify({detail:'评价服务暂时不可用'})});return;}ratingRevoked=true;savedRating={...savedRating,status:'revoked',revision:++ratingRevision};await route.fulfill({status:204});return;}
    return route.fallback();
  });
  await page.clock.setFixedTime(new Date());
  await page.goto('/history');
  await page.getByRole('button',{name:'补记一餐'}).click();
  await page.getByRole('searchbox',{name:'搜索菜品或窗口'}).fill('河南烩面');
  await page.getByRole('button',{name:/河南烩面/}).first().click();
  await page.getByRole('button',{name:'保存用餐记录'}).click();
  await expect(page.getByRole('dialog')).toContainText('顺手评价一下');
  expect(manualCommandKey).toMatch(/^[0-9a-f-]{36}$/i);
  await screenshot(page,info,'manual-meal-rating-prompt');
  await page.getByLabel('4 星').check();
  await page.getByRole('button',{name:'保存评价'}).click();
  await expect(page.getByRole('alert')).toContainText('评分服务暂时不可用');
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
  await page.getByRole('button',{name:'保存评价'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(ratingRevision).toBe(1);
  await expect(page.getByTestId('meal-history-record')).toContainText('河南烩面');
  await page.getByRole('button',{name:'评价这道菜'}).click();
  await page.getByLabel('补充一句（选填）').fill('汤头不错');
  await page.getByRole('button',{name:'保存修改'}).click();
  await expect.poll(()=>ratingRevision).toBe(2);
  await page.getByRole('button',{name:'评价这道菜'}).click();
  await page.getByRole('button',{name:'撤回评价'}).click();
  await expect(page.getByRole('alertdialog')).toContainText('撤回这条评价？');
  await page.getByRole('alertdialog').getByRole('button',{name:'确认撤回'}).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('评价服务暂时不可用');
  await page.getByRole('button',{name:'撤回评价'}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'确认撤回'}).click();
  await expect.poll(()=>ratingRevoked).toBe(true);
  expect(revokeAttempts).toBe(2);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('desktop Explore shows the expanded synthetic catalog compactly', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await page.getByRole('button', { name: '当前可选' }).click();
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
  await expect(page.getByRole('button', { name: '抽取后可收藏' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '抽取后可收藏' })).not.toHaveAttribute('aria-pressed');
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

test('favorites contract exposes a mock-compatible empty state', async ({ page }, info) => {
  // The contract is local-first: an empty favorite filter must be usable before login/API data.
  await page.goto('/explore');
  const filter = page.getByRole('button', { name: '收藏', exact: true });
  await expect(filter).toBeEnabled();
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: '还没有收藏菜品' })).toBeVisible();
  await screenshot(page, info, 'favorite-empty');
  await page.getByRole('button', { name: '查看全部菜单' }).click();
  await expect(filter).toHaveAttribute('aria-pressed', 'false');
  expect(await page.locator('.offering-card').count()).toBeGreaterThan(3);
});

async function mockAccount(page: Page) {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { emailVerified: true }, session: {} } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000900', email: 'user@example.test', schoolId: '00000000-0000-4000-8000-000000000001', defaultCampusId: null } }));
  await page.route('**/api/v1/meal-logs?*', route => route.fulfill({ json: { items: [], nextCursor: null } }));
}

function favoriteOffering(id: string, active = true) {
  return { id, schoolId: '00000000-0000-4000-8000-000000000001', dishId: '00000000-0000-4000-8000-000000000450', dishName: active ? '示范收藏菜' : '已下架菜品', stallId: '00000000-0000-4000-8000-000000000322', stallName: '收藏窗口', campusId: '00000000-0000-4000-8000-000000000011', campusName: '北校区', canteenId: '00000000-0000-4000-8000-000000000100', canteenName: '北校区一食堂', floorId: '00000000-0000-4000-8000-000000000200', floorLabel: '1层', price: '9.50', currency: 'CNY', availability: active ? 'available' : 'unavailable', enabled: active, schedules: [], exceptions: [] };
}

function favoriteDto(offeringId: string, active = true) {
  return { id: '00000000-0000-4000-8000-000000000901', schoolId: '00000000-0000-4000-8000-000000000001', offeringId, createdAt: '2026-10-12T04:00:00.000Z', active, offering: favoriteOffering(offeringId, active) };
}

test('local history shows current account and guest meals but hides another account meals', async ({ page }) => {
  await mockAccount(page);
  await page.route('**/api/v1/meal-logs?*', route => route.fulfill({ status: 503, json: { title: 'Unavailable' } }));
  await page.goto('/history');
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('eat-wishtoday-anonymous-v1');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const base = { schoolId: '00000000-0000-4000-8000-000000000001', occurredAt: '2026-10-12T03:00:00.000Z', recordedAt: '2026-10-12T03:00:00.000Z', provenance: 'anonymous-local', source: 'manual', syncStatus: 'local' };
    const snapshot = (label: string) => ({ schoolId: base.schoolId, offering: null, label, price: '9.00', currency: 'CNY' });
    const rows = [
      { ...base, id: '00000000-0000-4000-8000-00000000a001', ownerUserId: '00000000-0000-4000-8000-000000000900', snapshot: snapshot('当前账号记录') },
      { ...base, id: '00000000-0000-4000-8000-00000000a002', ownerUserId: '00000000-0000-4000-8000-000000000777', snapshot: snapshot('其他账号记录') },
      { ...base, id: '00000000-0000-4000-8000-00000000a003', snapshot: snapshot('游客记录') },
    ];
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('meals', 'readwrite');
      for (const row of rows) transaction.objectStore('meals').put(row, row.id);
      transaction.oncomplete = () => { db.close(); resolve(); }; transaction.onerror = () => reject(transaction.error);
    });
  });
  await page.reload();
  await expect(page.getByText('账号历史暂未完整加载', { exact: true })).toBeVisible();
  await expect(page.getByText('当前账号记录')).toBeVisible();
  await expect(page.getByText('游客记录')).toBeVisible();
  await expect(page.getByText('其他账号记录')).toHaveCount(0);
});

test('authenticated favorite write survives reload', async ({ page }) => {
  await mockAccount(page);
  let savedId: string | null = null;
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: savedId ? [favoriteDto(savedId)] : [], nextCursor: null } }));
  await page.route('**/api/v1/me/favorites/*', async route => {
    savedId = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1)!);
    await route.fulfill({ json: favoriteDto(savedId) });
  });
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  const dish = await card.getByRole('heading').innerText();
  await card.getByRole('button', { name: `收藏${dish}` }).click();
  await expect(card.getByRole('button', { name: `取消收藏${dish}` })).toBeEnabled();
  expect(savedId).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('button', { name: `取消收藏${dish}` })).toBeVisible();
});

test('anonymous favorite can be explicitly imported after login', async ({ page }) => {
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  const dish = await card.getByRole('heading').innerText();
  await card.getByRole('button', { name: `收藏${dish}` }).click();
  await expect(card.getByRole('button', { name: `取消收藏${dish}` })).toBeEnabled();

  await mockAccount(page);
  let imported: unknown; let importedId: string | null = null;
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: importedId ? [favoriteDto(importedId)] : [], nextCursor: null } }));
  await page.route('**/api/v1/me/favorites/import', async route => {
    imported = route.request().postDataJSON();
    importedId = (imported as {items: {offeringId: string}[]}).items[0]!.offeringId;
    await route.fulfill({ json: { imported: 1, duplicates: 0 } });
  });
  await page.reload();
  await expect(page.getByText('此设备有 1 个本地收藏。')).toBeVisible();
  await page.getByRole('button', { name: '导入到账号' }).click();
  await expect(page.getByText('已导入 1 个本地收藏。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `取消收藏${dish}` })).toBeVisible();
  expect(imported).toEqual({ items: [expect.objectContaining({ offeringId: expect.any(String) })] });
});

test('version 2 local favorite migrates without loss and remains removable', async ({ page }) => {
  const offeringId = '00000000-0000-4000-8000-000000000501';
  await page.goto('/icon.svg');
  await page.evaluate(async ({ offeringId, offering }) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('eat-wishtoday-anonymous-v1', 2);
      request.onupgradeneeded = () => request.result.createObjectStore('favorites');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result; const transaction = db.transaction('favorites', 'readwrite');
        transaction.objectStore('favorites').put(offering, offeringId);
        transaction.oncomplete = () => { db.close(); resolve(); }; transaction.onerror = () => reject(transaction.error);
      };
    });
  }, { offeringId, offering: favoriteOffering(offeringId) });
  await page.goto('/explore');
  const favorite = page.getByRole('button', { name: /^取消收藏/ }).first();
  await expect(favorite).toBeEnabled();
  await favorite.click();
  await expect(page.getByRole('button', { name: /^取消收藏/ })).toHaveCount(0);
  expect(await page.evaluate(async () => {
    const request = indexedDB.open('eat-wishtoday-anonymous-v1');
    const db = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => { const read = db.transaction('favorites').objectStore('favorites').getAllKeys(); read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error); });
    db.close(); return keys;
  })).toEqual([]);
});

test('cross-school account never requests account favorites', async ({ page }) => {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { emailVerified: true }, session: {} } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000900', email: 'user@example.test', schoolId: '00000000-0000-4000-8000-000000000002', defaultCampusId: null } }));
  const favoriteRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/v1/me/favorites')) favoriteRequests.push(request.method()); });
  await page.goto('/explore');
  await expect(page.getByText('当前账号不属于此学校。')).toBeVisible();
  expect(favoriteRequests).toEqual([]);
});

test('inactive PUT result is excluded from favorite-only draw pool', async ({ page }) => {
  await mockAccount(page);
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route('**/api/v1/me/favorites/*', async route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1)!);
    await route.fulfill({ json: favoriteDto(id, false) });
  });
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  await card.getByRole('button', { name: /^收藏/ }).click();
  await expect(page.getByRole('region', { name: '暂不可用的收藏' })).toBeVisible();
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await page.locator('.decision-scope summary').click();
  await page.getByRole('button', { name: '只从收藏中选择' }).click();
  await expect(page.getByText('收藏中暂无当前可选菜品')).toBeVisible();
  await expect(page.getByTestId('draw')).toHaveCount(0);
});

test('failed authenticated favorite write rolls optimistic state back', async ({ page }) => {
  await mockAccount(page);
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route('**/api/v1/me/favorites/*', route => route.fulfill({ status: 503, json: { title: 'Unavailable' } }));
  await page.goto('/explore');
  const card = page.locator('.offering-card').first();
  const dish = await card.getByRole('heading').innerText();
  await card.getByRole('button', { name: `收藏${dish}` }).click();
  await expect(card.getByRole('button', { name: `收藏${dish}` })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('alert').filter({ hasText: '收藏操作失败 (503)' }).first()).toBeVisible();
});

test('inactive account favorite remains visible and removable', async ({ page }) => {
  await mockAccount(page);
  let removed = false;
  const offeringId = '00000000-0000-4000-8000-000000000550';
  const offering = favoriteOffering(offeringId, false);
  await page.route('**/api/v1/me/favorites?*', route => route.fulfill({ json: { items: removed ? [] : [{ id: '00000000-0000-4000-8000-000000000902', schoolId: offering.schoolId, offeringId, createdAt: '2026-10-12T04:00:00.000Z', active: false, offering }], nextCursor: null } }));
  await page.route(`**/api/v1/me/favorites/${offeringId}`, async route => { removed = true; await route.fulfill({ status: 204, body: '' }); });
  await page.goto('/explore');
  const unavailable = page.getByRole('region', { name: '暂不可用的收藏' });
  await expect(unavailable).toContainText('已下架菜品');
  await unavailable.getByRole('button', { name: '取消收藏' }).click();
  await expect(unavailable).toHaveCount(0);
  expect(removed).toBe(true);
});
