import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// Captures the main student and admin screens at phone and desktop sizes for design review; set TOUR_DIR to keep the images.
const dir = process.env.TOUR_DIR;
async function shot(page: Page, name: string, info: import('@playwright/test').TestInfo) {
  await page.waitForLoadState('networkidle');
  const path = dir ? `${dir}/${name}.png` : info.outputPath(`${name}.png`);
  if (dir) mkdirSync(dir, { recursive: true });
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
}

const schoolId = '00000000-0000-4000-8000-000000000001';
const campusId = '00000000-0000-4000-8000-000000000011';
const campus = { id: campusId, slug: 'north', name: '北校区', sortOrder: 0, enabled: true, archivedAt: null, revision: 1 };
const offeringRow = { id: '00000000-0000-4000-8000-000000000060', dishId: '00000000-0000-4000-8000-000000000050', stallId: '00000000-0000-4000-8000-000000000040', pricingMode: 'fixed', enabled: true, archivedAt: null, revision: 1, dishName: '番茄炒蛋', stallName: '家常窗口', canteenName: '一号食堂', campusId, currentPrice: '8.00' };

async function adminApp(page: Page) {
  await page.route('**/api/v1/bootstrap', route => route.fulfill({ json: { school: { id: schoolId, name: '测试学校', timezone: 'Asia/Shanghai' }, campuses: [{ id: campusId, name: '北校区' }], catalogRevision: '1' } }));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.route('**/api/admin-auth/session', route => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/admin/catalog/offerings?**', route => route.fulfill({ json: { items: [offeringRow], nextCursor: null } }));
  await page.route('**/api/v1/admin/data-quality?**', route => route.fulfill({ json: { items: [{ rule: 'offering_no_current_price', resourceType: 'offering', resourceId: '00000000-0000-4000-8000-000000000500', label: '红烧肉 · 家常窗口', reason: '固定价格供应项未设置当前有效价格', severity: 'error' }, { rule: 'stall_no_wayfinding', resourceType: 'stall', resourceId: '00000000-0000-4000-8000-000000000502', label: '家常窗口', reason: '窗口缺少找路照片', severity: 'warning' }], counts: { offering_no_current_price: 1, offering_inactive_parent: 0, offering_no_image: 4, stall_no_wayfinding: 1, dish_without_active_offering: 0 }, nextCursor: null } }));
  await page.route('**/api/v1/admin/audit?**', route => route.fulfill({ json: { timezone: 'Asia/Shanghai', items: [{ id: '00000000-0000-4000-8000-000000000900', occurredAt: '2026-10-10T01:00:00.000Z', actorId: '00000000-0000-4000-8000-000000000901', actorLabel: '管理员', action: 'update', resourceType: 'offering', resourceId: offeringRow.id, requestId: 'req-test', metadata: { label: '番茄炒蛋', changedFields: ['enabled'] } }], nextCursor: null } }));
  await page.route('**/api/v1/admin/submissions?**', route => route.fulfill({ json: { items: [{ id: '00000000-0000-4000-8000-000000000088', kind: 'offering_correction', status: 'pending', stallId: null, offeringId: offeringRow.id, message: '菜单价格与窗口标价不一致', mediaId: null, resolutionReason: null, createdAt: '2026-10-11T02:00:00.000Z', updatedAt: '2026-10-11T02:00:00.000Z', resolvedAt: null, submitterLabel: '学生', targetLabel: '番茄炒蛋' }], nextCursor: null } }));
  await page.route('**/api/v1/admin/announcements?**', route => route.fulfill({ json: { items: [{ id: '00000000-0000-4000-8000-000000000099', campusId, title: '一起完善菜单', message: '告诉我们哪里需要改进', enabled: true, dismissible: true, startsAt: null, endsAt: null, ctaLabel: '提建议', ctaPath: '/feedback', revision: 1, archivedAt: null }], nextCursor: null } }));
}

async function studentTour(page: Page, tag: string, scheme: 'light' | 'dark', info: import('@playwright/test').TestInfo) {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-14T04:30:00Z'));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await shot(page, `${scheme}-${tag}-decide`, info);
  const draw = page.getByRole('button', { name: /帮我选|抽一个|开始/ }).first();
  if (await draw.isVisible()) { await draw.click(); await page.getByRole('dialog').waitFor({ timeout: 5000 }).catch(() => {}); await shot(page, `${scheme}-${tag}-result`, info); await page.keyboard.press('Escape'); }
  await page.getByRole('link', { name: '发现' }).click();
  await expect(page.getByRole('searchbox').first()).toBeVisible();
  await shot(page, `${scheme}-${tag}-explore`, info);
  const offering = page.locator('a[href^="/offerings/"]').first();
  if (await offering.count()) { await offering.click(); await page.waitForURL(/\/offerings\//); await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(); await shot(page, `${scheme}-${tag}-detail`, info); }
  await page.getByRole('link', { name: '历史' }).click();
  await page.waitForURL(/\/history$/);
  await expect(page.getByRole('heading', { name: '我的用餐记录' })).toBeVisible();
  await shot(page, `${scheme}-${tag}-history`, info);
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await page.waitForURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await shot(page, `${scheme}-${tag}-appearance`, info);
}

const adminRoutes = [
  ['/admin/catalog/offerings', 'catalog'],
  ['/admin/quality', 'quality'],
  ['/admin/submissions', 'submissions'],
  ['/admin/announcements', 'announcements'],
  ['/admin/audit', 'audit'],
  ['/admin/import', 'import']
] as const;

async function adminTour(page: Page, tag: string, scheme: 'light' | 'dark', info: import('@playwright/test').TestInfo) {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-14T04:30:00Z'));
  await adminApp(page);
  for (const [route, name] of adminRoutes) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, `${scheme}-${tag}-admin-${name}`, info);
  }
}

for (const [width, height, tag] of [[390, 844, 'mobile'], [1440, 900, 'desktop']] as const) for (const scheme of ['light', 'dark'] as const) {
  test(`student visual tour ${width}px ${scheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await studentTour(page, tag, scheme, info);
  });
  test(`admin visual tour ${width}px ${scheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await adminTour(page, tag, scheme, info);
  });
}
