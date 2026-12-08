import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { previewSmoke } from './preview-smoke.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:58366';
const output = 'test-results/real-preview';
await previewSmoke(origin);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const [width, colorScheme] of [[360, 'light'], [430, 'dark'], [1280, 'light']]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const errors = [], profileRequests = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('requestfailed', request => {
        if (!request.url().startsWith('https://static.cloudflareinsights.com/')) errors.push(`${request.url()} ${request.failure()?.errorText}`);
      });
      page.on('response', response => {
        if (response.status() >= 400 && !response.url().startsWith('https://static.cloudflareinsights.com/') && !response.headers()['cf-speculation-refused']) {
          errors.push(`${response.status()} ${response.url()}`);
        }
      });
      page.on('console', message => {
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) errors.push(message.text());
      });
      page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/me') profileRequests.push(request.method()); });
      await page.goto(origin);
      await expect(page.getByRole('heading', { name: '下一餐，轻松决定' })).toBeVisible();
      await expect(page.getByText('正在更新菜单…', { exact: true })).toHaveCount(0);
      await page.screenshot({ path: `${output}/${width}-${colorScheme}-decide.png`, fullPage: true });
      await page.getByRole('link', { name: '发现', exact: true }).click();
      await expect(page.getByRole('heading', { name: '看看有什么' })).toBeVisible();
      await expect(page.getByText('正在更新菜单…', { exact: true })).toHaveCount(0);
      const availableFilter = page.getByRole('button', { name: '当前可选' });
      await expect(availableFilter).toHaveAttribute('aria-pressed', 'true');
      const allMenu = page.getByRole('button', { name: '查看全部菜单' });
      if (await allMenu.count()) await allMenu.click();
      else await availableFilter.click();
      await expect(availableFilter).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('main article').first()).toBeVisible();
      await page.screenshot({ path: `${output}/${width}-${colorScheme}-explore.png`, fullPage: true });
      const campus = page.getByRole('combobox', { name: '校区', exact: true });
      await campus.click();
      if (width >= 960) await page.screenshot({ path: `${output}/${width}-${colorScheme}-campus-select-open.png`, fullPage: true });
      const south = page.getByRole('option', { name: '南校区', exact: true });
      if (await south.count()) {
        await south.click();
        const southAllMenu = page.getByRole('button', { name: '查看全部菜单' });
        if (await southAllMenu.count()) await southAllMenu.click();
        await expect(page.getByRole('button', { name: '当前可选' })).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('main article').first()).toBeVisible();
      } else await page.keyboard.press('Escape');
      await page.getByRole('link', { name: '历史', exact: true }).click();
      await expect(page.getByRole('link', { name: '去选一餐' })).toBeVisible();
      await page.screenshot({ path: `${output}/${width}-${colorScheme}-history.png`, fullPage: true });
      await page.getByRole('link', { name: '外观设置', exact: true }).click();
      await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: '我的账号', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /登录/ })).toHaveCount(0);
      await page.screenshot({ path: `${output}/${width}-${colorScheme}-appearance.png`, fullPage: true });
      assert.deepEqual(profileRequests, [], 'Anonymous preview must not request the protected profile');
      assert.deepEqual(errors, [], 'Clean Chromium must have no application Console errors');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Preview must not overflow');
      console.log(JSON.stringify({ origin, width, colorScheme, secureContext: await page.evaluate(() => isSecureContext), errors, profileRequests, screenshots: output }));
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
