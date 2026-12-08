import { expect, test, type Page } from '@playwright/test';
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
  await expect(page.getByRole('alert')).toContainText('菜品详情暂时无法加载');
  await expect(page.locator('.detail-availability')).toHaveText('供应时段待确认');
  await expect(page.getByRole('heading', { name: dish, exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('detail-snapshot-offline-dark-390.png'), fullPage: true });
  await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('button', { name: '记录这餐' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2);
});
