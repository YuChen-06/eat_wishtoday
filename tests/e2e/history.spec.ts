import { expect, test, type Page } from '@playwright/test';

const school = '00000000-0000-4000-8000-000000000001';
const offer = '00000000-0000-4000-8000-000000000061';

async function fillMeal(page: Page, name: string, price: string) {
  await page.getByRole('button', { name: '补记一餐' }).click();
  await page.getByRole('button', { name: '按名称补记' }).click();
  await page.getByLabel('菜名').fill(name);
  await page.getByLabel('价格（选填）').fill(price);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
});

test('local meals can be added, edited, cancelled and deleted across reloads', async ({ page }) => {
  await page.goto('/history');
  await fillMeal(page, '小碗牛肉烩面', '12.50');
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  const row = page.getByTestId('meal-history-record');
  await expect(row).toContainText('小碗牛肉烩面');
  await page.getByRole('button', { name: '编辑小碗牛肉烩面记录' }).click();
  await page.getByLabel('菜名').fill('鸡丝烩面');
  await page.getByLabel('价格（选填）').fill('11');
  await page.getByLabel('用餐时间').fill('2026-10-11T11:30');
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await expect(row).toContainText('鸡丝烩面');
  await page.reload();
  await expect(row).toContainText('鸡丝烩面');
  await expect(row).toContainText('11.00');
  await expect(row.locator('time')).toHaveAttribute('datetime', '2026-10-11T03:30:00.000Z');
  await page.getByRole('button', { name: '删除鸡丝烩面记录' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('无法恢复');
  await page.getByRole('button', { name: '取消' }).click();
  await expect(row).toHaveCount(1);
  await page.getByRole('button', { name: '删除鸡丝烩面记录' }).click();
  await page.getByRole('button', { name: '确认删除' }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: '还没有用餐记录' })).toBeVisible();
});

test('legacy anonymous snapshots stay editable and old account-owned meals stay private', async ({ page }, info) => {
  const offering = { id: offer, schoolId: school, dishId: offer, dishName: '手工牛肉烩面', stallName: '家常小炒', campusName: '北校区', canteenName: '林荫餐厅', floorLabel: '1层', price: '12.50', currency: 'CNY', availability: 'unavailable' };
  await page.route(`**/api/v1/offerings/${offer}`, route => route.fulfill({ status: 404, json: { detail: 'internal fixture message' } }));
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: '还没有用餐记录' })).toBeVisible();
  await page.evaluate(async ({ offering }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('eat-wishtoday-anonymous-v1');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('meals', 'readwrite');
    const meal = { id: 'guest', schoolId: offering.schoolId, occurredAt: '2026-10-09T04:00:00.000Z', recordedAt: '2026-10-09T04:01:00.000Z', provenance: 'anonymous-local', snapshot: offering };
    tx.objectStore('meals').put(meal, 'original-key');
    tx.objectStore('meals').put({ ...meal, id: 'private', ownerUserId: 'old-account', snapshot: { ...offering, dishName: '旧账号私有餐' } }, 'private-key');
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, { offering });
  await page.reload();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.getByRole('button', { name: '编辑手工牛肉烩面记录' }).click();
  await page.getByLabel('用餐时间').fill('2026-10-10T11:30');
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await page.getByRole('link', { name: '手工牛肉烩面', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('已下架或暂不可用');
  await expect(page.getByText('用餐时的记录')).toBeVisible();
  await expect(page.locator('.detail-price')).toContainText('12.50');
  await expect(page.getByText('internal fixture message')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('historical-offering-mobile.png') });
});

test('settings scopes confirmed history clearing and preference reset separately', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('combobox', { name: '校区' }).click();
  await page.getByRole('option', { name: '南校区' }).click();
  await page.getByTestId('draw').click();
  await page.getByTestId('accept').click();
  await page.getByRole('dialog').getByTestId('record-meal').click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await page.getByTestId('draw').click();
  await page.getByTestId('accept').click();
  await expect(page.getByRole('dialog').getByTestId('record-meal')).toBeEnabled();
  await page.getByRole('button', { name: '关闭结果' }).click();

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '数据与存储' })).toBeVisible();
  await page.getByRole('button', { name: '重置用餐偏好' }).click();
  await page.getByRole('button', { name: '确认重置' }).click();
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('北校区');
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '清除用餐记录' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('待记录的决定');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.openCursor;
    IDBObjectStore.prototype.openCursor = function (...args: Parameters<typeof original>) {
      if (this.name === 'acceptances') { IDBObjectStore.prototype.openCursor = original; throw new DOMException('synthetic cursor failure', 'UnknownError'); }
      return original.apply(this, args);
    };
  });
  await page.getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('无法更新本机数据');
  await page.getByRole('button', { name: '取消' }).click();
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await page.reload();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '清除用餐记录' }).click();
  await page.getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: '校区' })).toContainText('北校区');
  await page.getByRole('link', { name: '决定', exact: true }).click();
  await expect(page.getByText('已决定，待记录')).toHaveCount(0);
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有用餐记录' })).toBeVisible();
});

test('a failed local history write retains the draft for retry', async ({ page }) => {
  await page.goto('/history');
  await fillMeal(page, '红烧茄子', '7.00');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      if (this.name === 'meals') { IDBObjectStore.prototype.put = original; throw new DOMException('synthetic quota message', 'QuotaExceededError'); }
      return original.apply(this, args);
    };
  });
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无法保存用餐记录，请检查本机存储后重试。');
  await expect(page.getByText('synthetic quota message')).toHaveCount(0);
  await expect(page.getByLabel('菜名')).toHaveValue('红烧茄子');
  await page.getByRole('button', { name: '保存用餐记录' }).click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
});
