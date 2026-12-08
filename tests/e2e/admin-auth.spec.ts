import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.use({ trace: 'off' });

test('Admin signs in with a provisioned password, writes an audited change and signs out', async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const databaseName = new URL(process.env.DATABASE_URL ?? 'postgres://localhost/').pathname;
  if (!/^\/stage03_e2e_[a-f0-9]{32}$/.test(databaseName)) throw new Error('Run via npm run test:e2e with an isolated test database');
  const username = `browser-admin-${randomUUID()}`;
  const password = randomBytes(32).toString('base64url');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ['apps/api/dist/auth/admin-credential-command.js', 'create', username], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('Admin fixture provisioning failed')));
    child.stdin.end(`${password}\n`);
  });

  const path = '/admin/catalog/dishes';
  const forged = { 'cf-access-authenticated-user-email': 'admin@example.test', 'x-forwarded-user': 'admin' };
  await page.setExtraHTTPHeaders(forged);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: '运营后台登录' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '管理导航' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('admin-password-login.png'), animations: 'disabled' });
  const before = await page.request.post('/api/v1/admin/catalog/dishes', { headers: { origin: baseURL! }, data: { name: 'Denied dish' } });
  expect(before.status()).toBe(401);
  expect(before.headers()['cache-control']).toContain('no-store');

  await page.getByLabel('用户名').fill(username.toUpperCase());
  await page.getByLabel('密码').fill(randomBytes(32).toString('base64url'));
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('用户名或密码错误');

  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '菜品', exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  const cookie = (await page.context().cookies()).find(item => item.name === 'eat-admin.session_token');
  expect(cookie ? { httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, path: cookie.path } : null)
    .toEqual({ httpOnly: true, secure: false, sameSite: 'Strict', path: '/api/' });
  const session = await page.request.get('/api/admin-auth/session');
  expect(session.status()).toBe(204);
  expect(session.headers()['cache-control']).toContain('no-store');
  await page.reload();
  await expect(page.getByRole('heading', { name: '菜品', exact: true })).toBeVisible();
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await page.screenshot({ path: info.outputPath(`admin-catalog-${colorScheme}.png`), animations: 'disabled' });
  }

  const dish = `后台测试菜品 ${randomUUID()}`;
  await page.getByRole('button', { name: '新建菜品' }).click();
  await page.getByLabel('名称', { exact: true }).fill(dish);
  await page.getByLabel('菜品键').fill(`auth-check-${randomUUID()}`);
  const write = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/admin/catalog/dishes' && response.request().method() === 'POST');
  await page.getByRole('button', { name: '保存' }).click();
  expect((await write).status()).toBe(201);
  await expect(page.getByRole('status')).toContainText('已创建');
  await page.getByRole('link', { name: '操作日志', exact: true }).click();
  await expect(page.getByText(dish, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '退出后台' }).click();
  await expect(page.getByRole('heading', { name: '运营后台登录' })).toBeVisible();
  const replay = await page.request.get('/api/admin-auth/session', { headers: { cookie: `${cookie!.name}=${cookie!.value}` } });
  expect(replay.status()).toBe(401);
  expect(replay.headers()['cache-control']).toContain('no-store');
});
