import { expect, test } from '@playwright/test';

async function draw(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.reel-dish')).toBeVisible();
  return dialog;
}

test('the sheet swipes down, closes from the grabber, backdrop and Escape', async ({ page }) => {
  const dialog = await draw(page);
  const grabber = dialog.getByRole('button', { name: '关闭结果' });
  await expect(grabber).toBeVisible();
  const box = await grabber.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + 8);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + 260, { steps: 12 });
  await page.mouse.up();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('draw')).toBeFocused();

  await page.getByTestId('draw').click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭结果' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByTestId('draw').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByTestId('draw').click();
  await expect(dialog).toBeVisible();
  await page.locator('.result-backdrop').click({ position: { x: 20, y: 20 } });
  await expect(dialog).toHaveCount(0);
});

test('primary and secondary actions share one width and the utility row stays low emphasis', async ({ page }) => {
  const dialog = await draw(page);
  const accept = await page.getByTestId('accept').boundingBox();
  const reroll = await page.getByTestId('reroll').boundingBox();
  expect(Math.abs(accept!.width - reroll!.width)).toBeLessThan(2);
  expect(await page.getByTestId('reroll').evaluate(node => getComputedStyle(node).width)).toBe(await page.getByTestId('accept').evaluate(node => getComputedStyle(node).width));
  const detail = dialog.getByRole('button', { name: '查看菜品详情' });
  expect(await detail.evaluate(node => getComputedStyle(node).textDecorationLine)).toBe('none');
});

test('a long dish name wraps inside the sheet at the smallest phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.slice(0, 1).map((item: object) => ({ ...item, dishName: '手工牛肉烩面加卤蛋豆皮双份超大碗加宽粉', schedules: [], exceptions: [], enabled: true }));
    await route.fulfill({ response, json: { ...body, nextCursor: null } });
  });
  const dialog = await draw(page);
  const title = dialog.locator('.reel-dish');
  await expect(title).toHaveText('手工牛肉烩面加卤蛋豆皮双份超大碗加宽粉');
  const box = await title.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(290);
  expect(box!.height).toBeGreaterThan(40);
  await expect(page.getByTestId('accept')).toBeVisible();
});
