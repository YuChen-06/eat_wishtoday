import { expect, test, webkit } from '@playwright/test';

test('critical student shell smoke in WebKit', async ({ baseURL }) => {
  let browser;
  const executablePath = process.env.WEBKIT_EXECUTABLE_PATH;
  try { browser = await webkit.launch(executablePath ? { executablePath } : undefined); }
  catch (error) { test.skip(true, `WebKit unavailable: ${error instanceof Error ? error.message : error}`); }
  const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
    await page.goto(baseURL!);
    await expect(page.getByRole('heading', { name: '下一餐，轻松决定' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: '主要导航' })).toBeVisible();
    await expect(page.getByRole('button', { name: '帮我选一餐' })).toBeEnabled();
    const campus = page.getByRole('combobox', { name: '校区' });
    await campus.focus();
    await campus.press('Space');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(campus).toBeFocused();
    await page.getByRole('link', { name: '发现', exact: true }).click();
    const search = page.getByRole('searchbox', { name: '搜索菜品或窗口' });
    await search.fill('不存在');
    await expect(page.locator('.offering-card')).toHaveCount(0);
    await search.fill('');
    const card = page.locator('.offering-card').first();
    await expect(card).toBeVisible();
    const dish = await card.getByRole('heading').innerText();
    await card.getByRole('button', { name: `收藏${dish}` }).click();
    await expect(card.getByRole('button', { name: `取消收藏${dish}` })).toBeEnabled();
    await page.getByRole('link', { name: '决定', exact: true }).click();
    await page.locator('.decision-scope summary').click();
    await page.getByRole('button', { name: '只从收藏中选择' }).click();
    await page.getByTestId('draw').click();
    await expect(page.getByTestId('reroll')).toBeEnabled();
    await expect(page.locator('.result-sheet .reel-dish')).toHaveText(dish);
    await page.getByTestId('accept').click();
    await page.getByRole('dialog').getByTestId('record-meal').click();
    await expect(page.getByTestId('meal-history-record')).toContainText(dish);
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: '主要导航' })).toBeVisible();
  } finally { await browser!.close(); }
});
