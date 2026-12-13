import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const school = '00000000-0000-4000-8000-000000000001';
const appearanceKey = 'eat-wishtoday.appearance.v1';

async function addManualMeal(page: Page, name: string) {
  await page.goto('/history');
  await page.getByRole('button', { name: '补记一餐' }).click();
  await page.getByRole('button', { name: '按名称补记' }).click();
  await page.getByLabel('菜名').fill(name);
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await expect(page.getByTestId('meal-history-record').filter({ hasText: name })).toHaveCount(1);
}

async function importFile(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '导入用餐记录' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer });
}

test('settings groups appearance, follows the system theme and syncs across tabs', async ({ page, context }, info) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: '外观' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '用餐记录' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '存储' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '关于' })).toBeVisible();
  await expect(page.getByRole('button', { name: '鸢尾' })).toBeVisible();
  await expect(page.getByRole('link', { name: '关于今天吃什么' })).toBeVisible();
  // Project links live on the About page only.
  await expect(page.getByRole('link', { name: '使用说明' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '项目源码' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'GitHub Star' })).toHaveCount(0);

  const second = await context.newPage();
  await second.goto('/');
  await expect(second.locator('html')).toHaveAttribute('data-theme', 'light');

  const mode = page.getByRole('combobox', { name: '外观模式' });
  const size = page.getByRole('combobox', { name: '文字大小' });
  await mode.click();
  await page.getByRole('option', { name: '深色' }).click();
  await size.click();
  await page.getByRole('option', { name: '大字' }).click();
  await page.getByRole('button', { name: '鸢尾' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'iris');
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'largest');
  await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(second.locator('html')).toHaveAttribute('data-accent', 'iris');
  await expect(second.locator('html')).toHaveAttribute('data-text-size', 'largest');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('combobox', { name: '外观模式' })).toContainText('深色');
  await expect(page.getByRole('combobox', { name: '文字大小' })).toContainText('大字');
  await expect(page.getByRole('button', { name: '鸢尾' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('combobox', { name: '外观模式' }).click();
  await page.getByRole('option', { name: '跟随系统' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('combobox', { name: '外观模式' }).click();
  await page.getByRole('option', { name: '深色' }).click();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const heights = await page.locator('.settings-row, .settings-accent').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: info.outputPath(`settings-${width}-dark.png`), fullPage: true, animations: 'disabled' });
  }
  await second.close();
});

test('history export and import validate files, preview counts and deduplicate stable ids', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await addManualMeal(page, '手工牛肉烩面');
  await addManualMeal(page, '鸡丝烩面');
  await page.goto('/settings');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出用餐记录' }).click();
  const exportedPath = await (await download).path();
  expect(exportedPath).toBeTruthy();
  const exportedText = await readFile(exportedPath!, 'utf8');
  const exported = JSON.parse(exportedText) as { schemaVersion: number; exportedAt: string; schoolId: string; entries: { id: string; occurredAt: string; snapshot: { label?: string; dishName?: string } }[] };
  expect(exported.schemaVersion).toBe(1);
  expect(exported.schoolId).toBe(school);
  expect(exported.entries).toHaveLength(2);
  expect(exported.entries.map(entry => entry.snapshot.label)).toEqual(expect.arrayContaining(['手工牛肉烩面', '鸡丝烩面']));
  await expect(page.getByText('已导出 2 条记录。')).toBeVisible();

  await page.getByRole('button', { name: '清除用餐记录' }).click();
  await page.getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await importFile(page, 'eat-wishtoday-history.json', Buffer.from(exportedText));
  await expect(page.getByText('共 2 条记录，可导入 2 条。')).toBeVisible();
  await page.getByRole('button', { name: '导入 2 条记录' }).click();
  await expect(page.getByText('已导入 2 条记录。')).toBeVisible();

  await importFile(page, 'eat-wishtoday-history.json', Buffer.from(exportedText));
  await expect(page.getByText('共 2 条记录，可导入 0 条，跳过 2 条已有记录。')).toBeVisible();
  await expect(page.getByRole('button', { name: /^导入 \d+ 条记录$/ })).toHaveCount(0);
  await page.getByRole('button', { name: '关闭' }).click();

  await importFile(page, 'broken.json', Buffer.from('{broken'));
  await expect(page.getByRole('alert')).toContainText('不是有效的 JSON');
  await importFile(page, 'wrong-version.json', Buffer.from(JSON.stringify({ schemaVersion: 2 })));
  await expect(page.getByRole('alert')).toContainText('版本不受支持');
  await importFile(page, 'oversized.json', Buffer.alloc(2 * 1024 * 1024 + 1, 0x20));
  await expect(page.getByRole('alert')).toContainText('超过 2 MB');

  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('eat-wishtoday-anonymous-v1');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise<{ id: string; occurredAt: string; snapshot: unknown }[]>((resolve, reject) => {
      const request = db.transaction('meals', 'readonly').objectStore('meals').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows.map(row => ({ id: row.id, occurredAt: row.occurredAt, snapshot: row.snapshot }));
  });
  expect(stored).toHaveLength(2);
  for (const entry of exported.entries) {
    expect(stored).toContainEqual({ id: entry.id, occurredAt: entry.occurredAt, snapshot: expect.objectContaining(entry.snapshot) });
  }
  await page.screenshot({ path: info.outputPath('settings-history-import.png'), fullPage: true, animations: 'disabled' });
});

test('clearing only public menu caches keeps history, campus and appearance', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: '校区' }).click();
  await page.getByRole('option', { name: '南校区' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');
  await page.reload();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await addManualMeal(page, '南苑炒饭');

  await page.goto('/settings');
  await expect(page.getByRole('button', { name: '更新菜单' })).toBeVisible();
  await page.getByRole('button', { name: '蔷薇' }).click();
  await page.getByRole('combobox', { name: '文字大小' }).click();
  await page.getByRole('option', { name: '较大' }).click();
  const stored = await page.evaluate(key => localStorage.getItem(key), appearanceKey);
  expect(stored).toContain('"accent":"rose"');

  await page.evaluate(async () => {
    const cache = await caches.open('eat-public-images-v1');
    await cache.put('/images/public/settings-cache-test.png', new Response('marker', { headers: { 'content-type': 'image/png' } }));
  });
  await page.route('**/api/v1/offerings?**', route => route.abort());
  await page.getByRole('button', { name: '清理缓存' }).click();
  await expect(page.getByRole('status')).toContainText('缓存已清理');
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('eat-public-images-v1')).keys()).some(request => new URL(request.url).pathname === '/images/public/settings-cache-test.png'))).toBe(false);

  await page.goto('/history');
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await expect(page.getByTestId('meal-history-record')).toContainText('南苑炒饭');
  await page.goto('/settings');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'rose');
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger');
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');
  await page.screenshot({ path: info.outputPath('settings-cache.png'), fullPage: true, animations: 'disabled' });
});

test('history clearing and preference reset keep separate confirmations and scopes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: '校区' }).click();
  await page.getByRole('option', { name: '南校区' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');
  await page.reload();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');
  await addManualMeal(page, '咖喱鸡饭');

  await page.goto('/settings');
  await page.getByRole('button', { name: '清除用餐记录' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('待记录的决定');
  await page.getByRole('button', { name: '取消' }).click();
  await page.getByRole('button', { name: '重置用餐偏好' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('校区');
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('南校区');

  await page.getByRole('button', { name: '重置用餐偏好' }).click();
  await page.getByRole('button', { name: '确认重置' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('北校区');
  await page.goto('/history');
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);

  await page.goto('/settings');
  await page.getByRole('button', { name: '清除用餐记录' }).click();
  await page.getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('北校区');
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: '还没有用餐记录' })).toBeVisible();
});

test('about page shows source links, attribution and the real build revision', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('link', { name: '关于今天吃什么' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { name: '关于', exact: true })).toBeVisible();
  await expect(page.getByText('浏览器在存储空间紧张时可能清理这些数据')).toBeVisible();

  const revision = await page.locator('meta[name="build-revision"]').getAttribute('content');
  expect(revision).toBeTruthy();
  await expect(page.getByText(`构建 ${revision}`)).toBeVisible();
  const readme = page.getByRole('link', { name: '使用说明' });
  await expect(readme).toHaveAttribute('href', /\/blob\/main\/README\.md$/);
  await expect(readme).toHaveAttribute('target', '_blank');
  const source = page.getByRole('link', { name: '项目源码' });
  await expect(source).toHaveAttribute('href', 'https://github.com/YuChen-06/eat_wishtoday');
  await expect(source).toHaveAttribute('target', '_blank');
  const star = page.getByRole('link', { name: 'GitHub Star' });
  await expect(star).toHaveAttribute('href', 'https://github.com/YuChen-06/eat_wishtoday');
  await expect(star).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('link', { name: 'MIT 许可' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bistu-OSSDT-2026/eat-what-today' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await page.goto('/about');
  await page.getByRole('link', { name: '返回设置' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/about');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('a denied storage-protection request stays neutral and is only asked once', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { calls: 0 };
    Object.defineProperty(window, '__storageProtection', { value: state });
    Object.defineProperty(navigator.storage, 'persist', { configurable: true, value: async () => { state.calls += 1; return false; } });
  });
  await page.goto('/settings');
  const row = page.getByRole('button', { name: '存储保护' });
  await expect(row).toContainText('标准存储');
  await row.click();
  const status = page.getByRole('status').filter({ hasText: '存储保护' });
  await expect(status).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(status).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(row).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { __storageProtection: { calls: number } }).__storageProtection.calls)).toBe(1);
});

test('the largest text size keeps every setting name readable at 320px', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('eat-wishtoday.appearance.v1', JSON.stringify({ textSize: 'largest' })));
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/settings');
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'largest');
  for (const label of ['外观模式', '文字大小', '强调色', '导出用餐记录', '导入用餐记录', '清除用餐记录', '重置用餐偏好', '更新菜单', '清理缓存', '存储保护', '关于今天吃什么']) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  const clipped = await page.locator('.settings-row-label').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent));
  expect(clipped).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const heights = await page.locator('.settings-row, .settings-accent').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: info.outputPath('settings-320-largest.png'), fullPage: true, animations: 'disabled' });
});
