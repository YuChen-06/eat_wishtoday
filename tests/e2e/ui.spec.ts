import { expect, test, type Page, type TestInfo } from '@playwright/test';


async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
});

for (const width of [320, 390, 430, 768, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`student shell ${width}px ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const errors: string[] = [];
    const privateRequests: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^\/api\/(?!v1\/(?:bootstrap|offerings|announcements)(?:\/|$))/.test(new URL(request.url()).pathname)) privateRequests.push(request.url()); });
    await page.goto('/');
    await expect(page.getByTestId('draw')).toBeEnabled();
    const drawBox = await page.getByTestId('draw').boundingBox();
    expect(drawBox).not.toBeNull();
    expect(drawBox!.y + drawBox!.height).toBeLessThan(844);
    const navigation = page.getByRole('navigation', { name: '主要导航' });
    await expect(navigation.getByRole('link')).toHaveCount(3);
    const selected = navigation.getByRole('link', { name: '决定', exact: true });
    const unselected = navigation.getByRole('link', { name: '发现', exact: true });
    await expect(selected).toHaveAttribute('aria-current', 'page');
    await expect(unselected).not.toHaveAttribute('aria-current', 'page');
    // Selection is carried by icon and label colour, never by a pill or outline around the icon.
    await expect(unselected).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    if (width < 960) await expect(selected).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    else expect(await selected.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    await expect(selected).toHaveCSS('border-top-width', '0px');
    const marker = selected.locator('.navigation-icon');
    await expect(marker).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const markerEdges = await marker.evaluate(node => {
      const style = getComputedStyle(node);
      return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth];
    });
    expect(markerEdges).toEqual(['0px', '0px', '0px', '0px']);
    expect(await marker.evaluate(node => getComputedStyle(node).borderTopLeftRadius)).toBe('0px');
    const markerBox = (await marker.boundingBox())!;
    const unselectedMarkerBox = (await unselected.locator('.navigation-icon').boundingBox())!;
    expect(markerBox.width).toBe(unselectedMarkerBox.width);
    expect(markerBox.height).toBe(unselectedMarkerBox.height);
    // Phone tabs sit in one row, so the icon box must not move when selected.
    if (width < 960) expect(markerBox.y).toBe(unselectedMarkerBox.y);
    const selectedColors = await Promise.all([selected, unselected].map(link => link.evaluate(node => getComputedStyle(node).color)));
    expect(selectedColors[0]).not.toBe(selectedColors[1]);
    expect(await selected.evaluate(node => getComputedStyle(node).fontWeight)).toBe(await unselected.evaluate(node => getComputedStyle(node).fontWeight));
    for (const link of await navigation.getByRole('link').all()) {
      const box = await link.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
      const icon = await link.locator('svg').boundingBox();
      expect(icon!.width).toBeGreaterThanOrEqual(22);
      expect(icon!.width).toBeLessThanOrEqual(26);
    }
    await noOverflow(page);
    const contrasts = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement);
      const luminance = (name: string) => {
        const value = styles.getPropertyValue(name).trim().replace('#', '');
        const hex = value.length === 3 ? [...value].map(char => char + char).join('') : value;
        const values = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
        return values[0]! * .2126 + values[1]! * .7152 + values[2]! * .0722;
      };
      return [['--color-text', '--color-bg'], ['--color-text-secondary', '--color-surface'], ['--color-on-primary', '--color-primary'], ['--color-warning', '--color-warning-container'], ['--color-danger', '--color-danger-container'], ['--color-control-border', '--color-surface']].map(([a, b]) => {
        const first = luminance(a!), second = luminance(b!);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
      });
    });
    for (const contrast of contrasts.slice(0, -1)) expect(contrast).toBeGreaterThanOrEqual(4.5);
    expect(contrasts.at(-1)).toBeGreaterThanOrEqual(3);
    await screenshot(page, info, 'decide');
    await navigation.getByRole('link', { name: '发现', exact: true }).click();
    await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(2);
    await noOverflow(page);
    await screenshot(page, info, 'explore');
    await navigation.getByRole('link', { name: '历史', exact: true }).click();
    await expect(page.getByRole('link', { name: '去选一餐' })).toBeVisible();
    await expect(page.getByText('正在加载校区…', { exact: true })).toHaveCount(0);
    await noOverflow(page);
    await screenshot(page, info, 'history-empty');
    await navigation.getByRole('link', { name: '决定', exact: true }).click();
    await page.getByTestId('draw').click();
    await page.getByTestId('accept').click();
    await page.getByRole('dialog').getByTestId('record-meal').click();
    await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
    await noOverflow(page);
    await screenshot(page, info, 'history-record');
    expect(errors).toEqual([]);
    expect(privateRequests).toEqual([]);
  });
}

test('selected navigation uses a short colour transition and stops moving with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.goto('/');
  const link = page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '决定', exact: true });
  const style = await link.evaluate(node => {
    const css = getComputedStyle(node);
    return { duration: css.transitionDuration, property: css.transitionProperty, transform: css.transform };
  });
  expect(style.property).toContain('color');
  expect(style.duration).toBe('0.16s');
  expect(style.transform).toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => link.evaluate(node => getComputedStyle(node).transitionDuration)).toBe('0s');
});

test('tab links keep their selected state across deep links, browser back and fast switching', async ({ page }) => {
  await page.goto('/history');
  const navigation = page.getByRole('navigation', { name: '主要导航' });
  const tab = (name: string) => navigation.getByRole('link', { name, exact: true });
  await expect(tab('历史')).toHaveAttribute('aria-current', 'page');
  await tab('发现').click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(tab('发现')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page).toHaveURL(/\/history$/);
  await expect(tab('历史')).toHaveAttribute('aria-current', 'page');
  for (const [name, url] of [['决定', /\/$/], ['发现', /\/explore$/], ['历史', /\/history$/], ['决定', /\/$/]] as const) {
    await tab(name).click();
    await expect(page).toHaveURL(url);
  }
  await expect(navigation.getByRole('link')).toHaveCount(3);
  await expect(tab('决定')).toHaveAttribute('aria-current', 'page');
  await expect(tab('历史')).not.toHaveAttribute('aria-current', 'page');
  // The fixed bar stays reachable after scrolling a long list.
  await tab('发现').click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = (await navigation.boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBeGreaterThanOrEqual(840);
  await tab('历史').click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(tab('历史')).toHaveAttribute('aria-current', 'page');
});

test.describe('intercepted visual states', () => {
  // SW intercepts cannot be overridden by page.route; offline integration stays in vertical-slice.spec.ts.
  test.use({ serviceWorkers: 'block' });

test('loading and resolved-empty screens stay separate; keyboard dialog closes with Escape', async ({ page }, info) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/bootstrap', async route => { await held; await route.continue(); });
  await page.goto('/history');
  await expect(page.getByText('正在加载校区…', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '去选一餐' })).toHaveCount(0);
  await screenshot(page, info, 'history-loading');
  release();
  await expect(page.getByRole('link', { name: '去选一餐' })).toBeVisible();
  await expect(page.getByText('正在加载校区…', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: '去选一餐' }).click();
  await expect(page.getByTestId('draw')).toBeEnabled();
  for (let tab = 0; tab < 16 && !await page.getByTestId('draw').evaluate(node => node === document.activeElement); tab++) await page.keyboard.press('Tab');
  await expect(page.getByTestId('draw')).toBeFocused();
  const outline = await page.getByTestId('draw').evaluate(node => getComputedStyle(node).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('draw')).toBeFocused();
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), items: [], nextCursor: null } });
  });
  await page.reload();
  await expect(page.getByTestId('draw')).toBeDisabled();
  await expect(page.getByText(/^当前校区暂无菜单。?$/)).toBeVisible();
  await expect(page.getByText('正在加载菜单…', { exact: true })).toHaveCount(0);
  await screenshot(page, info, 'decide-empty');
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect(page.getByText(/^当前校区暂无菜单。?$/)).toBeVisible();
  await screenshot(page, info, 'explore-empty');
});

test('failed refresh keeps the saved revision until a live catalog succeeds', async ({ page }) => {
  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), generatedAt: '2026-10-10T04:00:00Z' } });
  });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.route('**/api/v1/offerings?*', route => route.abort());
  await page.reload();
  const cachedStatus = page.getByRole('status').filter({ hasText: '离线菜单' });
  await expect(cachedStatus).toBeVisible();
  await expect(cachedStatus).toContainText('2 天前保存');
  await expect(page.getByText('菜单已更新。', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('draw')).toBeEnabled();

  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'x-catalog-source': 'cache' }, json: { ...await response.json(), catalogRevision: '999', items: [], nextCursor: null } });
  });
  const staleResponse = page.waitForResponse(response => response.headers()['x-catalog-source'] === 'cache');
  await cachedStatus.getByRole('button', { name: '重新加载' }).click();
  await staleResponse;
  await expect(cachedStatus).toBeVisible();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect(page.getByText('菜单已更新。', { exact: true })).toHaveCount(0);

  await page.route('**/api/v1/offerings?*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), catalogRevision: '999', items: [], nextCursor: null } });
  });
  await cachedStatus.getByRole('button', { name: '重新加载' }).click();
  await expect(cachedStatus).toHaveCount(0);
  await expect(page.getByText(/^当前校区暂无菜单。?$/)).toBeVisible();
  await expect(page.getByText('菜单已更新。', { exact: true })).toBeVisible();
});

test('a cold catalog failure offers retry without presenting an empty menu', async ({ page }) => {
  await page.route('**/api/v1/offerings?*', route => route.abort());
  await page.goto('/');
  const alert = page.getByRole('alert').filter({ hasText: '菜单暂时无法加载' });
  await expect(alert).toBeVisible();
  await expect(page.getByRole('heading', { name: /暂无/ })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '离线菜单' })).toHaveCount(0);
  await page.unroute('**/api/v1/offerings?*');
  await alert.getByRole('button', { name: '重试' }).click();
  await expect(page.getByTestId('draw')).toBeEnabled();
});

test('an unavailable IndexedDB still permits public browsing and gives concise feedback', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => { throw new DOMException('synthetic blocked storage', 'SecurityError'); };
  });
  await page.goto('/explore');
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await expect(page.getByText('本机存储暂不可用，菜单仍可浏览。')).toBeVisible();
  await expect(page.getByText('synthetic blocked storage')).toHaveCount(0);
  await page.getByRole('link', { name: '历史' }).click();
  await expect(page.getByText('暂时无法读取本机记录。')).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`long Chinese names at largest text size ${colorScheme}`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('eat-wishtoday.appearance.v1', JSON.stringify({ textSize: 'largest' })));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, bottom: 34, left: 0, right: 0 } });
    const longName = '龙子湖校区南区学生食堂三楼本地特色餐饮示范窗口';
    await page.route('**/api/v1/bootstrap', async route => {
      const response = await route.fetch();
      const bootstrap = await response.json();
      bootstrap.campuses[0].name = longName;
      await route.fulfill({ response, json: bootstrap });
    });
    await page.route('**/api/v1/offerings?*', async route => {
      const response = await route.fetch();
      const catalog = await response.json();
      catalog.items = [{ ...catalog.items[0], dishName: `${longName}手工牛肉烩面`, canteenName: longName, stallName: longName, pricingMode: 'variable', pricingNote: '¥1.48/50克', price: null, schedules: [{ weekday: 1, startMinute: 0, endMinute: 1439, overnight: false }], exceptions: [] }];
      await route.fulfill({ response, json: catalog });
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'largest');
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const draw = page.getByTestId('draw');
      await expect(draw).toBeEnabled();
      const drawBox = await draw.boundingBox();
      expect(drawBox!.y + drawBox!.height).toBeLessThan(760);
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`decide-${width}.png`) });
      await draw.click();
      const sheet = page.getByRole('dialog');
      await expect(sheet.locator('.reel-dish')).toHaveText(`${longName}手工牛肉烩面`);
      await expect(sheet.getByText('¥1.48/50克')).toBeVisible();
      await expect(sheet.getByTestId('accept')).toBeInViewport();
      await expect(sheet.getByTestId('reroll')).toBeInViewport();
      expect(await sheet.evaluate(node => parseFloat(getComputedStyle(node).paddingBottom))).toBeGreaterThanOrEqual(34);
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`sheet-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(draw).toBeFocused();
      await page.getByRole('link', { name: '发现', exact: true }).click();
      await expect(page.getByRole('heading', { name: `${longName}手工牛肉烩面` })).toBeVisible();
      await expect(page.getByText('¥1.48/50克').first()).toBeVisible();
      await noOverflow(page);
      expect(await page.getByRole('navigation', { name: '主要导航' }).evaluate(node => parseFloat(getComputedStyle(node).paddingBottom))).toBeGreaterThan(34);
      await page.screenshot({ path: info.outputPath(`explore-${width}.png`) });
      await page.getByRole('link', { name: '历史', exact: true }).click();
      await expect(page.getByRole('heading', { name: '还没有用餐记录' })).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`history-${width}.png`) });
      await page.getByRole('link', { name: '设置', exact: true }).click();
      await expect(page.getByRole('button', { name: '清除用餐记录' })).toBeVisible();
      await noOverflow(page);
      await page.getByRole('button', { name: '清除用餐记录' }).click();
      await expect(page.getByRole('alertdialog').getByRole('button', { name: '确认清除' })).toBeInViewport();
      await page.screenshot({ path: info.outputPath(`clear-${width}.png`) });
      await page.keyboard.press('Escape');
      await page.getByRole('link', { name: '决定', exact: true }).click();
    }
  });
}

});

test('student navigation never attempts authentication even with a stale cookie', async ({ page }) => {
  const privateRequests: string[] = [];
  const unexpectedErrors: string[] = [];
  page.on('request', request => { if (/^\/api\/(?!v1\/(?:bootstrap|announcements|offerings)(?:\/|$))|\/offerings\/.*\/me$/.test(new URL(request.url()).pathname)) privateRequests.push(request.url()); });
  page.on('pageerror', error => unexpectedErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') unexpectedErrors.push(message.text()); });
  await page.addInitScript(() => { document.cookie = 'session=stale; path=/'; });
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
  await page.locator('.offering-card').first().getByRole('link').click();
  await expect(page.locator('.offering-detail')).toBeVisible();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '用餐记录' })).toBeVisible();
  await page.getByRole('link', { name: '历史', exact: true }).click();
  await expect(page.getByText('用餐记录仅保存在此设备。')).toBeVisible();
  expect(privateRequests).toEqual([]);
  expect(unexpectedErrors).toEqual([]);
});


test('closed-time empty state offers all menus for browsing, not choosing', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-10-10T16:00:00Z'));
  await page.route('**/api/v1/offerings?**', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.map((item: object) => ({ ...item, schedules: [{ weekday: 6, startMinute: 660, endMinute: 780, overnight: false }], exceptions: [] }));
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await expect(page.getByText('当前时段暂无可选菜品。', { exact: true })).toBeVisible();
  await expect(page.getByTestId('draw')).toBeDisabled();
  await screenshot(page, info, 'closed-time-decide');
  await page.getByRole('link', { name: '查看菜单' }).click();
  await expect.poll(() => page.locator('.offering-card').count()).toBeGreaterThan(3);
  await expect(page.locator('.offering-card').first().locator('.offering-card-content')).toBeEnabled();
  await screenshot(page, info, 'closed-time-all-menus');
});
