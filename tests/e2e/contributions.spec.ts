import { expect, test } from '@playwright/test';

test('only menu pages request and display a collapsed active campus announcement', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/v1/announcements?*', route => {
    requests++;
    return route.fulfill({ json: requests === 1 ? { id: 'notice', title: '餐厅窗口调整公告', message: '一楼东侧窗口暂停营业。', ctaPath: '/feedback', ctaLabel: '提建议' } : null });
  });
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: '历史' })).toBeVisible();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible();
  expect(requests).toBe(0);
  await page.getByRole('link', { name: '决定', exact: true }).click();
  const summary = page.locator('.student-announcement summary');
  await expect(summary).toHaveText('餐厅窗口调整公告');
  await expect(page.getByText('一楼东侧窗口暂停营业。')).toBeHidden();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('一楼东侧窗口暂停营业。')).toBeVisible();
  await expect(page.getByRole('link', { name: '提建议' })).toHaveCount(0);
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
  await expect(summary).toHaveCount(0);
  expect(requests).toBe(2);
});
