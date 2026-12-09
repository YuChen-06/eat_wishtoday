import { expect, test } from '@playwright/test';

const campusId = '00000000-0000-4000-8000-000000000011';
const schoolId = '00000000-0000-4000-8000-000000000001';
const campus = { id: campusId, slug: 'north', name: '北校区', sortOrder: 0, enabled: true, archivedAt: null, revision: 1 };
const canteenId = '00000000-0000-4000-8000-000000000020';
const floorId = '00000000-0000-4000-8000-000000000030';
const stallId = '00000000-0000-4000-8000-000000000040';
const dishId = '00000000-0000-4000-8000-000000000050';
const offeringId = '00000000-0000-4000-8000-000000000060';

async function adminApp(page: import('@playwright/test').Page, denied = false, delayCursor = false, adminAccess = true) {
  await page.route('**/api/v1/bootstrap', route => route.fulfill({ json: { school: { id: schoolId, name: '测试学校', timezone: 'Asia/Shanghai' }, campuses: [{ id: campusId, name: '北校区' }], catalogRevision: '1' } }));
  await page.route('**/api/v1/offerings?**', route => route.fulfill({ json: { items: [], nextCursor: null, catalogRevision: '1', generatedAt: new Date().toISOString(), timezone: 'Asia/Shanghai' } }));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.route('**/api/admin-auth/session', route => adminAccess ? route.fulfill({ status: 204 }) : route.fulfill({ status: 403, json: {} }));
  await page.route('**/api/v1/admin/data-quality**', route => route.fulfill({json:{items:[{rule:'offering_no_current_price',resourceType:'offering',resourceId:'00000000-0000-4000-8000-000000000500',label:'测试菜品 · 测试窗口',reason:'固定价格供应项未设置当前有效价格',severity:'error'}],counts:{offering_no_current_price:1,offering_inactive_parent:0,offering_no_image:4,stall_no_wayfinding:2,dish_without_active_offering:0},nextCursor:null}}));
  await page.route('**/api/v1/admin/audit**', route => route.fulfill({json:{timezone:'Asia/Shanghai',items:[{id:'00000000-0000-4000-8000-000000000900',occurredAt:'2026-10-10T01:00:00.000Z',actorId:'00000000-0000-4000-8000-000000000901',actorLabel:'管理员',action:'create',resourceType:'campus',resourceId:campusId,requestId:'req-test',metadata:{label:'北校区',changedFields:['name','slug']}}],nextCursor:null}}));
  let current = { ...campus };
  let media: {id:string;url:string;thumbnailUrl:string;altText:string;width:number;height:number;sortOrder:number;cover:boolean}[] = [];
  await page.route('**/api/v1/admin/catalog/**', async route => {
    const method = route.request().method();
    if (denied) return route.fulfill({ status: 403, json: { title: 'Forbidden' } });
    if (new URL(route.request().url()).pathname.includes('/media')) {
      if (method === 'GET') return route.fulfill({ json: { items: media } });
      if (method === 'POST') { media.push({ id:'00000000-0000-4000-8000-000000000700',url:'/api/v1/media/00000000-0000-4000-8000-000000000700',thumbnailUrl:'/api/v1/media/00000000-0000-4000-8000-000000000700?variant=thumb',altText:'测试菜品照片',width:1,height:1,sortOrder:0,cover:true });return route.fulfill({status:201,json:media[0]}); }
      if (method === 'DELETE') { media=[]; return route.fulfill({status:204,body:''}); }
      media=[{...media[0]!,...route.request().postDataJSON()}];return route.fulfill({json:media[0]});
    }
    if (method === 'GET') {
      const selected = new URL(route.request().url()).pathname.split('/').at(-1);
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      if (delayCursor && cursor) await new Promise(resolve => setTimeout(resolve, 200));
      if (selected === 'dishes') return route.fulfill({ json: { items: [{ ...campus, id:dishId, name: '测试菜品', canonicalKey:'test-dish' }], nextCursor: null } });
      if (selected === 'campuses' && new URL(route.request().url()).searchParams.has('enabled')) return route.fulfill({ json: { items: [{...campus}], nextCursor: null } });
      if (selected === 'canteens') return route.fulfill({ json: { items: [{...campus,id:canteenId,campusId,name:'一号食堂'}], nextCursor: null } });
      if (selected === 'floors') return route.fulfill({ json: { items: [{...campus,id:floorId,canteenId,label:'1层'}], nextCursor: null } });
      if (selected === 'stalls') return route.fulfill({ json: { items: [{...campus,id:stallId,floorId,name:'测试窗口'}], nextCursor: null } });
      if (selected === 'offerings') return route.fulfill({ json: { items: [{ ...campus, id: offeringId, dishName: '测试菜品', stallName: '测试窗口', dishId, stallId, pricingMode:'fixed' }], nextCursor: null } });
      return route.fulfill({ json: cursor ? { items: [{ ...campus, id: '00000000-0000-4000-8000-000000000012', name: '东校区' }], nextCursor: null } : { items: current.archivedAt ? [] : [current], nextCursor: 'page-2' } });
    }
    if (method === 'POST') {
      const body = route.request().postDataJSON();
      current = { ...current, ...body, revision: 1 };
      return route.fulfill({ status: 201, headers: { etag: '"1"' }, json: current });
    }
    if (method === 'PATCH') {
      expect(route.request().headers()['if-match']).toBe(`"${current.revision}"`);
      const body = route.request().postDataJSON();
      current = { ...current, ...body, revision: current.revision + 1, archivedAt: body.archived ? new Date().toISOString() : null };
      return route.fulfill({ headers: { etag: `"${current.revision}"` }, json: current });
    }
  });
}

test('catalog admin creates, edits, disables and archives with revision preconditions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page, false, true);
  await page.goto('/admin/catalog/campuses');
  await expect(page.getByRole('heading', { name: '校区' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '北校区' })).toBeVisible();
  const more = page.getByRole('button', { name: '加载更多' });
  await more.click();
  await expect(page.getByRole('cell', { name: '东校区' })).toBeVisible();
  await expect(more).toHaveCount(0);
  await page.getByRole('button', { name: '新建校区' }).click();
  await expect(page.getByRole('heading', { name: '新建校区' })).toBeVisible();
  await page.getByLabel('标识').fill('south');
  await page.getByLabel('名称').fill('南校区');
  await page.getByLabel('地址').fill('郑州市金水区农业路63号');
  await page.getByLabel('入驻学院').fill('理学院\n园艺学院');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toContainText('已创建');
  await expect(page.getByRole('cell', { name: '郑州市金水区农业路63号' })).toBeVisible();
  await page.locator('.admin-table tbody tr').filter({ hasText: '南校区' }).getByRole('button', { name: '编辑' }).click();
  await expect(page.getByRole('heading', { name: '编辑校区' })).toBeVisible();
  await expect(page.getByLabel('入驻学院')).toHaveValue('理学院\n园艺学院');
  await page.getByLabel('名称').fill('南校区新名');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toContainText('已保存');
  await expect(page.getByRole('cell', { name: '南校区新名' })).toBeVisible();
  await page.getByRole('button', { name: '更多校区操作' }).click();
  await page.getByRole('menuitem', { name: '停用' }).click();
  await expect(page.getByRole('status')).toContainText('已停用');
  await page.getByRole('button', { name: '更多校区操作' }).click();
  await page.getByRole('menuitem', { name: '归档' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('alertdialog').getByRole('button', { name: '归档' }).click();
  await expect(page.getByText('没有匹配的校区')).toBeVisible();
});

test('admin sidebar collapse persists across reloads', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  await page.goto('/admin');
  const workspace = page.locator('.admin-workspace');
  await expect(page.getByRole('link', { name: '目录' })).toHaveAttribute('aria-current', 'page');
  const collapse = page.getByRole('button', { name: '折叠管理导航' });
  await collapse.click();
  await expect(workspace).toHaveAttribute('data-collapsed', 'true');
  await expect.poll(() => page.locator('.admin-sidebar').evaluate(element => Math.round(element.getBoundingClientRect().width))).toBe(64);
  expect(await page.evaluate(() => localStorage.getItem('admin-sidebar-collapsed'))).toBe('true');
  await page.screenshot({ path: '/tmp/eat-admin-collapsed.png', fullPage: true });
  await page.reload();
  await expect(workspace).toHaveAttribute('data-collapsed', 'true');
  await expect(page.getByRole('button', { name: '展开管理导航' })).toBeVisible();
  await expect(page.getByRole('link', { name: '返回用户端' })).toBeVisible();
});

test('catalog admin ignores a page response after resource changes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page, false, true);
  await page.goto('/admin/catalog/campuses');
  await expect(page.getByRole('cell', { name: '北校区' })).toBeVisible();
  const stalePage = page.waitForResponse(response => response.url().includes('/catalog/campuses?') && new URL(response.url()).searchParams.has('cursor'));
  await page.getByRole('button', { name: '加载更多' }).click();
  await page.getByRole('tab', { name: '菜品' }).click();
  await expect(page.getByRole('cell', { name: '测试菜品' })).toBeVisible();
  await stalePage;
  await expect(page.getByRole('cell', { name: '北校区' })).toHaveCount(0);
});

test('Offering relations read as catalog context and pricing mode saves with ETag', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  await page.goto('/admin');
  await page.getByRole('tab', { name: '供应项' }).click();
  await expect(page.getByRole('cell', { name: '测试菜品' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '测试窗口' })).toBeVisible();
  await page.getByRole('button', { name: '新建供应项' }).click();
  await expect(page.getByRole('heading', { name: '新建供应项' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '菜品' })).toHaveAttribute('aria-required', 'true');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('请选择菜品');
  await page.getByRole('combobox', { name: '菜品' }).click();
  await page.getByRole('option', { name: '测试菜品' }).click();
  await page.screenshot({ path: '/tmp/eat-admin-offering-create.png', fullPage: true });
  await page.getByRole('combobox', { name: '窗口' }).click();
  await expect(page.getByRole('option', { name: '北校区 · 一号食堂 · 1层 · 测试窗口' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: '窗口' })).toBeFocused();
  await page.getByRole('button', { name: '取消' }).click();

  await page.locator('.admin-table tbody tr').getByRole('button', { name: '编辑' }).click();
  await expect(page.getByRole('heading', { name: '编辑供应项' })).toBeVisible();
  await expect(page.locator('.admin-immutable-value')).toHaveCount(2);
  await page.screenshot({ path: '/tmp/eat-admin-offering-edit.png', fullPage: true });
  await expect(page.getByText(dishId, { exact: true })).toHaveCount(0);
  await expect(page.getByText(stallId, { exact: true })).toHaveCount(0);
  const patch = page.waitForRequest(request => request.method() === 'PATCH' && request.url().endsWith(`/catalog/offerings/${offeringId}`));
  await page.getByRole('combobox', { name: '价格方式' }).click();
  await page.getByRole('option', { name: '现场定价' }).click();
  await page.getByLabel('计价说明').fill('¥1.48/50克');
  await page.getByRole('button', { name: '保存' }).click();
  const request = await patch;
  expect(request.headers()['if-match']).toBe('"1"');
  expect(request.postDataJSON()).toMatchObject({ pricingMode: 'variable', pricingNote: '¥1.48/50克' });
  await expect(page.getByRole('status')).toContainText('已保存');
});

test('catalog admin appends price and future schedules with offering revisions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  let revision = 1;
  const priceRows: object[] = [];
  const scheduleRows: object[] = [];
  await page.route('**/api/v1/admin/offerings/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'GET' && path.endsWith('/availability')) return route.fulfill({ json: { prices: { items: priceRows, nextCursor: null }, schedules: { items: scheduleRows, nextCursor: null }, exceptions: { items: [], nextCursor: null } } });
    if (method === 'GET') return route.fulfill({ json: { items: path.endsWith('/prices') ? priceRows : path.endsWith('/schedules') ? scheduleRows : [], nextCursor: null } });
    expect(request.headers()['if-match']).toBe(`"${revision}"`);
    const next = ++revision;
    if (method === 'POST' && path.endsWith('/prices')) priceRows.push({ id: `price-${next}`, amount: request.postDataJSON().amount, currency: 'CNY', validFrom: request.postDataJSON().validFrom, validUntil: null });
    if (method === 'PUT' && path.endsWith('/schedules')) {
      const body = request.postDataJSON();
      expect(body.schedules).toHaveLength(1);
      scheduleRows.push({ id: `schedule-${next}`, ...body.schedules[0], effectiveFrom: body.effectiveDate, effectiveUntil: null });
    }
    return route.fulfill({ status: method === 'POST' ? 201 : 200, headers: { etag: `"${next}"` }, json: method === 'POST' ? { id: `price-${next}` } : scheduleRows });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: '价格 / 排班' }).click();
  await page.getByLabel('新价格（元）').fill('10.25');
  await page.getByRole('button', { name: '追加价格' }).click();
  await expect(page.getByText(/10\.25 CNY/)).toBeVisible();
  await page.getByText('高级配置 · 供应时段').click();
  await page.getByLabel('生效日期（学校时区）').fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: '安排新营业时间' }).click();
  await expect(page.getByText(/周一 11:00–14:00/)).toBeVisible();
  expect(revision).toBe(3);
});

test('catalog list forbidden shows an error banner', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page, true);
  await page.goto('/admin/catalog/campuses');
  await expect(page.getByRole('heading', { name: '校区', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Forbidden');
  await expect(page.getByText('没有匹配的校区')).toBeVisible();
});

test('admin access gate rejects an account without adminAccess', async ({ page }) => {
  await adminApp(page, false, false, false);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: '没有管理权限' })).toBeVisible();
  await expect(page.getByRole('link', { name: '返回首页' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '管理导航' })).toHaveCount(0);
});

test('anonymous and spoofed edge requests cannot open admin tools or create catalog entries', async ({ page }) => {
  for (const headers of [{}, { 'cf-access-authenticated-user-email': 'admin@example.test', 'cf-access-jwt-assertion': 'invalid', 'x-forwarded-user': 'admin' }]) {
    await page.setExtraHTTPHeaders(headers);
    await page.goto('/admin/catalog/campuses');
    await expect(page.getByRole('heading', { name: '运营后台登录' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: '管理导航' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '恢复管理会话' })).toHaveCount(0);
    const response = await page.request.post('/api/v1/admin/catalog/campuses', { headers, data: { name: 'Denied campus', slug: 'denied-campus' } });
    expect(response.status()).toBe(401);
  }
});

test('catalog admin manages typed image association and accessible alt text',async({page})=>{
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  await page.goto('/admin/catalog/dishes');
  await page.locator('.admin-table tbody tr').filter({hasText:'测试菜品'}).getByRole('button',{name:'更多菜品操作'}).click();
  await page.getByRole('menuitem',{name:'照片'}).click();
  await expect(page.getByRole('heading',{name:/测试菜品 · 照片/})).toBeVisible();
  await expect(page.getByText('还没有照片。')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({name:'dish.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v7sAAAAASUVORK5CYII=','base64')});
  await expect(page.getByRole('img',{name:'测试菜品照片'})).toBeVisible();
  await page.getByRole('textbox',{name:'图片说明'}).fill('红烧豆腐照片');
  await page.getByRole('button',{name:'保存图片说明'}).click();
  await expect(page.getByRole('textbox',{name:'图片说明'})).toHaveValue('红烧豆腐照片');
  await page.getByRole('button',{name:'移除关联'}).click();
  await expect(page.getByText('还没有照片。')).toBeVisible();
});

test('admin operations area has actionable data quality and scoped audit views',async({page})=>{
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);await page.goto('/admin');
  await page.getByRole('link',{name:'数据质量'}).click();
  await expect(page.getByRole('cell',{name:'固定价格供应项未设置当前有效价格'})).toBeVisible();
  await expect(page.locator('.quality-summary')).toContainText('4');
  await page.getByRole('button',{name:'打开记录'}).click();
  await expect(page.getByRole('heading',{name:'供应项'})).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveValue('00000000-0000-4000-8000-000000000500');
  await page.getByRole('link',{name:'操作日志'}).click();
  await expect(page.getByRole('cell',{name:'管理员'})).toBeVisible();
  await page.getByRole('button',{name:'详情'}).click();
  await expect(page.getByText('req-test')).toBeVisible();
});

test('catalog import provides the current template and gates commit behind preview confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('eat-wishtoday.appearance.v1', JSON.stringify({ appearance: 'light', accent: 'jade', textSize: 'largest' })));
  const unexpected: string[] = [];
  page.on('console', message => { if (message.type() === 'error') unexpected.push(message.text()); });
  page.on('pageerror', error => unexpected.push(error.message));
  page.on('response', response => { if (response.status() >= 500) unexpected.push(`${response.status()} ${response.url()}`); });
  await adminApp(page);
  await page.route('**/api/v1/admin/catalog-import/template', route => route.fulfill({ status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="campus-menu-template.csv"' }, body: '﻿schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled\n' }));
  await page.route('**/api/v1/admin/catalog-import/preview', route => route.fulfill({ json: { digest: 'a'.repeat(64), catalogRevision: 1, counts: { create: 1, update: 0, unchanged: 0, warning: 0, error: 0 }, rows: [{ row: 2, action: 'create', campusName:'北校区',canteenName:'一号食堂',floorName:'1层',stallName:'测试窗口',stallId: '00000000-0000-4000-8000-000000000101', dishKey: 'self-service', dishName: '自选餐', pricingMode: 'variable', offeringId: null, price: '', currency: 'CNY', errors: [], warnings: [] }] } }));
  await page.goto('/admin');
  await page.getByRole('link', { name: '导入 / 导出' }).click();
  await expect(page.getByRole('heading', { name: '菜单导入 / 导出' })).toBeVisible();
  const templateDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载模板' }).click();
  expect((await templateDownload).suggestedFilename()).toBe('campus-menu-template.csv');
  await expect(page.getByRole('button', { name: '导出当前菜单' })).toBeVisible();
  await page.getByLabel('选择菜单 CSV').setInputFiles({ name: 'menu.csv', mimeType: 'text/csv', buffer: Buffer.from('menu') });
  await page.getByRole('button', { name: '上传并预览' }).click();
  await expect(page.getByRole('cell', { name: '自选餐' })).toBeVisible();
  const commit = page.getByRole('button', { name: '提交导入' });
  await expect(commit).toBeDisabled();
  await page.getByRole('checkbox', { name: '已核对预览，确认提交' }).check();
  await expect(commit).toBeEnabled();
  await page.screenshot({ path: '/tmp/eat-admin-1280-import.png', fullPage: true });
  expect(unexpected).toEqual([]);
  await page.setViewportSize({ width: 640, height: 900 });
  expect(await page.locator('body').evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(640);
});

test('bulk actions update selected records and refresh on revision conflicts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  const rows = [
    { ...campus, id: '00000000-0000-4000-8000-000000000071', name: '北校区', revision: 1 },
    { ...campus, id: '00000000-0000-4000-8000-000000000072', name: '东校区', revision: 2 },
  ];
  const patches: { body: unknown }[] = [];
  let listGets = 0;
  await page.route('**/api/v1/admin/catalog/campuses*', async route => {
    const request = route.request();
    if (new URL(request.url()).pathname !== '/api/v1/admin/catalog/campuses') return route.fallback();
    if (request.method() === 'GET') { listGets += 1; return route.fulfill({ json: { items: rows, nextCursor: null } }); }
    if (request.method() === 'PATCH') { patches.push({ body: request.postDataJSON() }); return route.fulfill({ status: 412, json: { title: 'Precondition Failed' } }); }
    return route.fallback();
  });
  await page.goto('/admin/catalog/campuses');
  await expect(page.getByRole('cell', { name: '北校区' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '东校区' })).toBeVisible();
  const checkboxes = page.getByRole('checkbox', { name: '选择' });
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  const toolbar = page.getByRole('toolbar', { name: '批量操作' });
  await expect(toolbar).toContainText('已选 2 项');
  const reload = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname === '/api/v1/admin/catalog/campuses');
  await toolbar.getByRole('button', { name: '停用' }).click();
  await reload;
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]!.body).toEqual({ items: [
    { id: '00000000-0000-4000-8000-000000000071', revision: 1, changes: { enabled: false } },
    { id: '00000000-0000-4000-8000-000000000072', revision: 2, changes: { enabled: false } },
  ] });
  await expect(page.getByRole('status')).toContainText('部分记录已被修改，已刷新列表');
  expect(listGets).toBeGreaterThanOrEqual(2);
});

test('sortable headers request server-side sort order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  await page.goto('/admin/catalog/campuses');
  const table = page.getByRole('table', { name: '校区' });
  await expect(table.getByRole('cell', { name: '北校区' })).toBeVisible();
  const ascending = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/catalog/campuses?') && new URL(request.url()).searchParams.get('sort') === 'name');
  await table.getByRole('button', { name: '名称' }).click();
  await ascending;
  await expect(page).toHaveURL(/sort=name/);
  const descending = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/catalog/campuses?') && new URL(request.url()).searchParams.get('sort') === '-name');
  await table.getByRole('button', { name: '名称' }).click();
  await descending;
  await expect(page).toHaveURL(/sort=-name/);
});

test('catalog table supports keyboard row selection, editing and search focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await adminApp(page);
  await page.goto('/admin/catalog/campuses');
  const row = page.locator('.admin-table tbody tr').filter({ hasText: '北校区' });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('x');
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(row.getByRole('checkbox', { name: '选择' })).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '编辑校区' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click();
  await expect(page.getByRole('heading', { name: '编辑校区' })).toHaveCount(0);
  await row.focus();
  await page.keyboard.press('x');
  await expect(row).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('admin desktop workspace uses the available width and remains readable on tablet',async({page})=>{
  await adminApp(page);await page.setViewportSize({width:1280,height:900});await page.goto('/admin');
  await expect(page.locator('.admin-sidebar')).toBeVisible();await expect(page.locator('.admin-table')).toBeVisible();
  expect(await page.locator('.admin-shell').evaluate(element=>getComputedStyle(element).display)).toBe('block');
  expect((await page.locator('.admin-workspace').boundingBox())?.x).toBeLessThan(2);
  await page.screenshot({path:'/tmp/eat-admin-1280-catalog.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});await page.getByRole('link',{name:'数据质量'}).click();await expect(page.getByRole('cell',{name:'固定价格供应项未设置当前有效价格'})).toBeVisible();
  await page.screenshot({path:'/tmp/eat-admin-1440-quality.png',fullPage:true});
  await page.setViewportSize({width:1920,height:900});await page.getByRole('link',{name:'操作日志'}).click();await expect(page.getByRole('cell',{name:'管理员'})).toBeVisible();
  await page.screenshot({path:'/tmp/eat-admin-1920-audit.png',fullPage:true});
  await page.setViewportSize({width:820,height:900});await page.getByRole('link',{name:'目录'}).click();
  for(const width of [820]){
    await page.setViewportSize({width,height:900});
    await expect(page.getByRole('table',{name:'供应项'})).toBeVisible();
    expect(await page.locator('body').evaluate(element=>element.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.screenshot({path:'/tmp/eat-admin-820-catalog.png',fullPage:true});
});

test('Admin reviews private submissions and previews an announcement',async({page},info)=>{
 const browserErrors:string[]=[];page.on('console',message=>{if(message.type()==='error')browserErrors.push(message.text());});page.on('pageerror',error=>browserErrors.push(error.message));page.on('response',response=>{if(response.status()>=500)browserErrors.push(`${response.status()} ${response.url()}`);});
 await adminApp(page);await page.setViewportSize({width:1280,height:900});
 const pendingSubmissions=[{id:'00000000-0000-4000-8000-000000000088',kind:'offering_correction',status:'pending',stallId:null,offeringId:'00000000-0000-4000-8000-000000000500',message:'【价格似乎有误】菜单价格与窗口标价不一致',mediaId:null,resolutionReason:null,createdAt:'2026-10-11T02:00:00.000Z',updatedAt:'2026-10-11T02:00:00.000Z',resolvedAt:null,submitterLabel:'学生',targetLabel:'番茄炒蛋'},{id:'00000000-0000-4000-8000-000000000089',kind:'stall_wayfinding',status:'pending',stallId:'00000000-0000-4000-8000-000000000502',offeringId:null,message:'窗口照片需要更新',mediaId:null,resolutionReason:null,createdAt:'2026-10-11T02:05:00.000Z',updatedAt:'2026-10-11T02:05:00.000Z',resolvedAt:null,submitterLabel:'学生乙',targetLabel:'家常窗口'}];
 await page.route('**/api/v1/admin/submissions?**',route=>route.fulfill({json:{items:pendingSubmissions,nextCursor:null}}));
 await page.route('**/api/v1/admin/submissions/*/resolve',async route=>{pendingSubmissions.shift();await route.fulfill({json:{status:'accepted'}});});
 await page.route(url=>url.pathname==='/api/v1/admin/announcements',async route=>route.request().method()==='GET'?route.fulfill({json:{items:[]}}):route.fulfill({status:201,headers:{etag:'"1"'},json:{id:'00000000-0000-4000-8000-000000000099',campusId,title:'一起完善菜单',message:'告诉我们哪里需要改进',enabled:true,startsAt:null,endsAt:null,ctaLabel:'提建议',ctaPath:'/feedback',revision:1}}));
 await page.goto('/admin');await page.getByRole('link',{name:'用户提交'}).click();await expect(page.getByRole('cell',{name:'番茄炒蛋'})).toBeVisible();await page.getByRole('button',{name:'查看'}).first().click();await expect(page.locator('.submission-admin-detail').getByText(/菜单价格与窗口标价不一致/)).toBeVisible();await page.screenshot({path:info.outputPath('submission-queue-desktop.png'),fullPage:true,animations:'disabled'});
 await page.context().route('**/api/admin-auth/session',route=>route.fulfill({status:204}));
 await page.context().route('**/api/v1/admin/catalog/dishes?*',route=>route.fulfill({json:{items:[{id:'00000000-0000-4000-8000-000000000501',revision:1,enabled:true,archivedAt:null,name:'番茄炒蛋',canonicalKey:'tomato-egg'}],nextCursor:null}}));
 await page.context().route('**/api/v1/admin/catalog/stalls?*',route=>route.fulfill({json:{items:[{id:'00000000-0000-4000-8000-000000000502',revision:1,enabled:true,archivedAt:null,name:'家常窗口',floorId:'00000000-0000-4000-8000-000000000503'}],nextCursor:null}}));
 await page.context().route('**/api/v1/admin/catalog/offerings?*',route=>{expect(new URL(route.request().url()).searchParams.get('q')).toBe('00000000-0000-4000-8000-000000000500');return route.fulfill({json:{items:[{id:'00000000-0000-4000-8000-000000000500',revision:1,enabled:true,archivedAt:null,dishName:'番茄炒蛋',stallName:'家常窗口',dishId:'00000000-0000-4000-8000-000000000501',stallId:'00000000-0000-4000-8000-000000000502'}],nextCursor:null}});});
 const catalogTab=page.context().waitForEvent('page');await page.getByRole('button',{name:'在新标签页核实 / 修改目录'}).click();const catalogPage=await catalogTab;await expect(catalogPage).toHaveURL(/\/admin\/catalog\/offerings\?q=00000000-0000-4000-8000-000000000500/);await expect(catalogPage.getByRole('cell',{name:'番茄炒蛋'})).toBeVisible();await expect(catalogPage.getByRole('cell',{name:'家常窗口'})).toBeVisible();await expect(catalogPage.getByText('00000000-0000-4000-8000-000000000501',{exact:true})).toHaveCount(0);await expect(page.locator('.submission-admin-detail')).toBeVisible();
 await page.getByRole('button',{name:'确认已受理'}).click();await expect(page.locator('.submission-admin-detail')).toContainText('窗口照片需要更新');
 await page.getByRole('link',{name:'公告',exact:true}).click();await page.getByRole('button',{name:'新建公告'}).click();await page.getByLabel('标题').fill('一起完善菜单');await page.getByLabel('内容').fill('告诉我们哪里需要改进');await page.getByLabel('CTA 文案（可选）').fill('提建议');await page.getByLabel('站内路径（可选）').fill('/feedback');await expect(page.getByText('一起完善菜单',{exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('announcement-editor-desktop.png'),fullPage:true,animations:'disabled'});expect(browserErrors).toEqual([]);
});


test('mobile admin navigation exposes every section without horizontal scrolling', async ({ page }) => {
  await adminApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: '运营后台' })).toBeVisible();
  for (const label of ['目录', '数据质量', '导入 / 导出', '用户提交', '公告', '操作日志']) {
    await expect(page.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  for (const label of ['校区', '食堂', '楼层', '窗口', '菜品', '供应项']) {
    await expect(page.getByRole('tab', { name: label, exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
  await expect(page.getByRole('button', { name: '折叠管理导航' })).toBeHidden();
});
