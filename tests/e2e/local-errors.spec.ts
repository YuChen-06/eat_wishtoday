import { expect, test } from '@playwright/test';

test('quota while accepting a draw keeps the sheet and explains storage', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.goto('/');
  await page.getByTestId('draw').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    const prototype = IDBDatabase.prototype as IDBDatabase & { restoreQuota?: () => void };
    const original = prototype.transaction;
    prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      const stores = typeof args[0] === 'string' ? [args[0]] : Array.from(args[0]);
      if (args[1] === 'readwrite' && stores.includes('acceptances')) throw new DOMException('Storage full', 'QuotaExceededError');
      return original.apply(this, args);
    };
    prototype.restoreQuota = () => { prototype.transaction = original; delete prototype.restoreQuota; };
  });

  await dialog.getByTestId('accept').click();
  await expect(dialog.getByRole('alert')).toContainText('本机存储空间不足');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('accept')).toBeEnabled();

  await page.evaluate(() => (IDBDatabase.prototype as IDBDatabase & { restoreQuota?: () => void }).restoreQuota?.());
  await dialog.getByTestId('accept').click();
  await expect(dialog.getByTestId('record-meal')).toBeVisible();
});
