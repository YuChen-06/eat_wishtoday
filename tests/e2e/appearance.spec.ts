import { expect, test, type Page, type TestInfo } from '@playwright/test';

const key = 'eat-wishtoday.appearance.v1';
const accentIds = ['jade', 'ocean', 'iris', 'amber', 'rose', 'graphite'];
const schemes = ['light', 'dark'] as const;

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}

test('appearance applies the canvas, chrome and text size before the bundle loads', async ({ page }) => {
  await page.addInitScript(storageKey => localStorage.setItem(storageKey, '{"appearance":"dark","accent":"amber","textSize":"largest"}'), key);
  await page.route('**/*', route => {
    const request = route.request();
    return (request.resourceType() === 'script' && !request.url().endsWith('/appearance-init.js')) || request.resourceType() === 'stylesheet' ? route.abort() : route.continue();
  });
  await page.goto('/settings');
  const root = page.locator('html');
  await expect(page.locator('#root')).toBeEmpty();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-accent', 'amber');
  await expect(root).toHaveAttribute('data-text-size', 'largest');
  await expect(root).toHaveCSS('color-scheme', 'dark');
  await expect(root).toHaveCSS('background-color', 'rgb(25, 28, 30)');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#191c1e');
});

test('appearance follows system and rejects invalid storage', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(({ storageKey }) => {
    if (!sessionStorage.getItem('appearance-test-seeded')) {
      localStorage.setItem(storageKey, '{"appearance":"system","accent":"ocean"}');
      sessionStorage.setItem('appearance-test-seeded', 'true');
    }
  }, { storageKey: key });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(root).toHaveAttribute('data-accent', 'ocean');
  await expect(root).toHaveAttribute('data-text-size', 'standard');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f8f7');
  const manifestUrl = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(await (await page.request.get(manifestUrl!)).json()).toMatchObject({ theme_color: '#f7f8f7', background_color: '#f7f8f7' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#191c1e');
  await expect(root).toHaveCSS('color-scheme', 'dark');
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe(await root.evaluate(node => getComputedStyle(node).getPropertyValue('--color-bg').trim()));
  await page.evaluate(storageKey => localStorage.setItem(storageKey, '{"appearance":"sepia","accent":"invalid"}'), key);
  await page.reload();
  await expect(root).toHaveAttribute('data-appearance', 'system');
  await expect(root).toHaveAttribute('data-accent', 'jade');
  await expect(root).toHaveAttribute('data-theme', 'dark');
});

test('anonymous users can change and persist appearance with keyboard controls', async ({ page }, info) => {
  const privateRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/me') privateRequests.push(request.method()); });
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.goto('/');
  const settingsLink = page.getByRole('link', { name: '设置', exact: true });
  await expect(settingsLink).toBeVisible();
  await settingsLink.click();
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '主要导航' })).toBeVisible();
  await screenshot(page, info, 'appearance-picker-mobile');
  const mode = page.getByRole('combobox', { name: '外观模式' });
  await mode.click();
  await page.getByRole('option', { name: '深色' }).click();
  await expect(mode).toHaveAttribute('aria-expanded', 'false');
  await expect(mode).toBeFocused();
  const iris = page.getByRole('button', { name: '鸢尾' });
  await iris.focus();
  await expect(iris).toBeFocused();
  await page.keyboard.press('Space');
  await expect(iris).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'iris');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.getByRole('button', { name: '鸢尾' })).toHaveAttribute('aria-pressed', 'true');
  expect(privateRequests).toEqual([]);
});


test('standard and large text keep the settings and portal usable on phones', async ({ page }, info) => {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/settings');
  const size = page.getByRole('combobox', { name: '文字大小' });
  for (const [textSize, label] of [['standard', '标准'], ['largest', '大字']]) {
    await size.click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-text-size', textSize);
    for (const scheme of schemes) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await expect(size).toBeVisible();
        await screenshot(page, info, `settings-${width}-${scheme}-${textSize}`);
        if (width === 320) {
          await size.focus();
          await page.keyboard.press('ArrowDown');
          const portal = page.getByRole('listbox');
          await expect(portal).toBeVisible();
          await expect(portal).toHaveCSS('color-scheme', scheme);
          await expect(portal.locator('[data-highlighted]')).toHaveCSS('outline-style', 'solid');
          await screenshot(page, info, `select-${width}-${scheme}-${textSize}`);
          await page.keyboard.press('Escape');
          await expect(size).toBeFocused();
        }
      }
    }
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'largest');
  await expect(size).toHaveText('大字');
});

test('Account shows Admin entry only when server profile grants capability', async ({ page }) => {
  await page.route('**/api/v1/auth/providers', route => route.fulfill({ json: { henau: true } }));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { id: 'user-test' } } }));
  await page.route('**/api/v1/bootstrap', route => route.fulfill({ json: { school: { id: 'school-test', name: '测试学校', timezone: 'Asia/Shanghai' }, campuses: [], catalogRevision: '1' } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: 'user-test', schoolId: 'school-test', nickname: '测试用户', defaultCampusId: null, revision: 1, email: null, schoolIdentityProvider: null, adminAccess: true } }));
  await page.goto('/account');
  await expect(page.getByRole('link', { name: '管理后台' })).toBeVisible();
  await page.route('**/api/v1/me', route => route.fulfill({ json: { id: 'user-test', schoolId: 'school-test', nickname: '测试用户', defaultCampusId: null, revision: 1, email: null, schoolIdentityProvider: null, adminAccess: false } }));
  await page.reload();
  await expect(page.getByRole('link', { name: '管理后台' })).toHaveCount(0);
});

test('representative appearance screenshots cover mobile and desktop variants', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.goto('/');
  const mobile = [
    { appearance: 'light', accent: 'jade', name: 'decide-jade-light-mobile' },
    { appearance: 'dark', accent: 'jade', name: 'decide-jade-dark-mobile' },
    { appearance: 'light', accent: 'ocean', name: 'decide-ocean-light-mobile' },
    { appearance: 'dark', accent: 'ocean', name: 'decide-ocean-dark-mobile' },
    { appearance: 'dark', accent: 'iris', name: 'decide-iris-dark-mobile' },
  ];
  for (const variant of mobile) {
    await page.evaluate(({ storageKey, appearance, accent }) => localStorage.setItem(storageKey, JSON.stringify({ appearance, accent })), { storageKey: key, ...variant });
    await page.goto('/');
    await expect(page.getByTestId('draw')).toBeEnabled();
    await screenshot(page, info, variant.name);
  }
  await page.evaluate(storageKey => localStorage.setItem(storageKey, '{"appearance":"light","accent":"jade"}'), key);
  await page.goto('/');
  await page.getByTestId('draw').click();
  await expect(page.getByTestId('reroll')).toBeEnabled();
  await screenshot(page, info, 'decision-result-jade-light-mobile');
  await page.evaluate(storageKey => localStorage.setItem(storageKey, '{"appearance":"dark","accent":"iris","textSize":"largest"}'), key);
  await page.goto('/');
  await page.getByTestId('draw').click();
  const result = page.getByRole('dialog', { name: '抽取结果' });
  await expect(page.getByTestId('reroll')).toBeEnabled();
  await expect(result).toHaveCSS('color-scheme', 'dark');
  await screenshot(page, info, 'decision-result-iris-dark-large-mobile');
  await result.getByRole('button', { name: '更多操作' }).focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu');
  await expect(menu).toHaveCSS('color-scheme', 'dark');
  await expect(menu.locator('[data-highlighted]')).toHaveCSS('outline-style', 'solid');
  await screenshot(page, info, 'decision-menu-iris-dark-large-mobile');
  await page.keyboard.press('Escape');
  await page.getByTestId('accept').click();
  await result.getByTestId('record-meal').click();
  const toast = page.locator('.feedback-toast');
  await expect(toast).toContainText('已保存用餐记录');
  await expect(toast).toHaveCSS('color-scheme', 'dark');
  await screenshot(page, info, 'decision-toast-iris-dark-large-mobile');
  await page.evaluate(storageKey => localStorage.setItem(storageKey, '{"appearance":"light","accent":"rose"}'), key);
  await page.goto('/explore');
  await page.getByRole('button', { name: '当前可选' }).click();
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await screenshot(page, info, 'explore-rose-light-mobile');

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const variant of [
    { appearance: 'light', accent: 'jade', name: 'decide-jade-light-desktop' },
    { appearance: 'dark', accent: 'graphite', name: 'decide-graphite-dark-desktop' },
  ]) {
    await page.evaluate(({ storageKey, appearance, accent }) => localStorage.setItem(storageKey, JSON.stringify({ appearance, accent })), { storageKey: key, ...variant });
    await page.goto('/');
    await expect(page.getByTestId('draw')).toBeEnabled();
    await screenshot(page, info, variant.name);
  }
});

test('all accent and appearance pairs preserve computed WCAG contrast', async ({ page }, info) => {
  await page.goto('/settings');
  await expect(page.locator('.accent-swatch')).toHaveCount(accentIds.length);
  await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.id = 'contrast-fixture';
    fixture.innerHTML = `
      <table class="admin-table"><tbody>
        <tr data-row="hover"><td>目录 <span class="admin-status" data-status="archived">已归档</span></td></tr>
        <tr data-row="selected" aria-selected="true"><td>目录 <span class="admin-status" data-status="archived">已归档</span></td></tr>
      </tbody></table>
      <div class="status-banner">提醒</div><div class="error-banner">错误<button class="text-button">重试</button></div><div class="notice">成功</div>
      <div class="account-card"><input placeholder="搜索"><textarea placeholder="备注"></textarea>
        <button class="primary-button">抽取</button><button class="secondary-button">再试</button><button class="secondary-button danger-button">删除</button>
        <button class="select-trigger">外观模式</button><button class="filter-chip" aria-pressed="true">筛选</button>
      </div>
      <div class="select-content"><div class="select-item" data-highlighted>跟随系统</div></div>
      <div class="action-menu-content"><div role="menuitem" data-highlighted>更多操作</div></div>
      <div class="feedback-toast">已保存</div>
      <form class="announcement-editor"><label class="checkbox-label"><input type="checkbox">关闭</label><label class="checkbox-label"><input type="checkbox" checked>开启</label></form>`;
    document.body.append(fixture);
  });
  await page.locator('[data-row="hover"]').hover();
  const results = await page.evaluate(() => {
    const root = document.documentElement;
    const probe = document.createElement('span');
    document.body.append(probe);
    const rgb = (value: string) => {
      if (!/^(rgba?\(|color\(srgb )/.test(value)) throw new Error(`Unsupported computed color ${value}`);
      const channels = value.match(/[\d.]+/g)!.map(Number);
      const divisor = value.startsWith('color(') ? 1 : 255;
      return { channels: channels.slice(0, 3).map(channel => channel / divisor), alpha: channels[3] ?? 1 };
    };
    const over = (value: string, under: number[]) => {
      const { channels, alpha } = rgb(value);
      return channels.map((channel, index) => channel * alpha + under[index]! * (1 - alpha));
    };
    const luminance = (values: number[]) => {
      const channels = values.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
      return channels[0]! * .2126 + channels[1]! * .7152 + channels[2]! * .0722;
    };
    const contrast = (first: string, second: number[]) => {
      const a = luminance(over(first, second)), b = luminance(second);
      return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    };
    const swatches = [...document.querySelectorAll<HTMLElement>('.accent-swatch')];
    const tone = (role: string) => {
      if (!getComputedStyle(root).getPropertyValue(`--color-${role}`).trim()) throw new Error(`Missing color role ${role}`);
      probe.style.color = `var(--color-${role})`;
      return getComputedStyle(probe).color;
    };
    const fixture = document.getElementById('contrast-fixture')!;
    const element = (selector: string) => fixture.querySelector(selector)!;
    return ['light', 'dark'].flatMap(theme => swatches.map(swatch => {
      const accent = swatch.dataset.accent!;
      root.dataset.theme = theme;
      root.dataset.accent = accent;
      const white = [1, 1, 1];
      const canvas = over(tone('bg'), white);
      const color = (surface: string) => over(tone(surface), canvas);
      const pairs: { role: string; ratio: number; minimum: number }[] = [];
      const measure = (role: string, foreground: string, backdrop: number[], minimum: number) => pairs.push({ role, ratio: contrast(foreground, backdrop), minimum });
      const effectiveBackground = (node: Element | null): number[] => node ? over(getComputedStyle(node).backgroundColor, effectiveBackground(node.parentElement)) : white;
      const roles = (foregrounds: string[], backdrops: string[], minimum: number) => {
        for (const foreground of foregrounds) for (const backdrop of backdrops) measure(`${foreground} / ${backdrop}`, tone(foreground), color(backdrop), minimum);
      };
      const surfaces = ['bg', 'surface', 'surface-raised', 'surface-container'];
      roles(['text', 'text-secondary', 'primary', 'danger', 'warning', 'success'], surfaces, 4.5);
      roles(['on-primary-container', 'primary', 'text-secondary'], ['primary-container'], 4.5);
      roles(['on-primary'], ['primary', 'primary-hover'], 4.5);
      for (const status of ['danger', 'warning', 'success']) roles([status], [`${status}-container`], 4.5);
      roles(['control-border', 'focus', 'primary', 'primary-hover'], [...surfaces, 'primary-container'], 3);
      roles(['surface'], ['control-border'], 3);
      for (const state of ['hover', 'selected']) {
        const row = element(`[data-row="${state}"]`);
        const archived = row.querySelector('.admin-status')!;
        const composite = effectiveBackground(archived);
        for (const role of ['text', 'text-secondary', 'primary', 'success', 'warning']) measure(`${role} / Admin row ${state}`, tone(role), composite, 4.5);
        measure(`focus / Admin row ${state}`, tone('focus'), composite, 3);
        const css = getComputedStyle(archived);
        const archivedColor = rgb(css.color);
        measure(`archived / Admin row ${state}`, `color(srgb ${archivedColor.channels.join(' ')} / ${archivedColor.alpha * Number(css.opacity)})`, composite, 4.5);
      }
      for (const selector of ['input[placeholder]', 'textarea', '.primary-button', '.secondary-button', '.danger-button', '.filter-chip', '.select-trigger', '.select-item', '[role="menuitem"]', '.status-banner', '.error-banner', '.error-banner .text-button', '.notice', '.feedback-toast']) {
        const node = element(selector);
        const css = getComputedStyle(node);
        measure(`${selector} text`, css.color, effectiveBackground(node), 4.5);
      }
      for (const selector of ['input[placeholder]', 'textarea', '.secondary-button', '.danger-button', '.filter-chip', '.select-trigger', '.select-content', '.action-menu-content', '.feedback-toast']) {
        const node = element(selector);
        const css = getComputedStyle(node);
        measure(`${selector} edge / outside`, css.borderTopColor, effectiveBackground(node.parentElement), 3);
        measure(`${selector} edge / inside`, css.borderTopColor, effectiveBackground(node), 3);
      }
      for (const selector of ['input[placeholder]', 'textarea']) {
        const node = element(selector);
        measure(`${selector} placeholder`, getComputedStyle(node, '::placeholder').color, effectiveBackground(node), 4.5);
      }
      for (const selector of ['.select-item', '[role="menuitem"]']) {
        const node = element(selector);
        measure(`${selector} highlighted outline`, getComputedStyle(node).outlineColor, effectiveBackground(node), 3);
      }
      for (const selector of ['.checkbox-label input:not(:checked)', '.checkbox-label input:checked']) {
        const node = element(selector);
        measure(`${selector} track`, getComputedStyle(node).backgroundColor, effectiveBackground(node.parentElement), 3);
        measure(`${selector} thumb`, getComputedStyle(node, '::after').backgroundColor, effectiveBackground(node), 3);
      }
      for (const backdrop of [...surfaces, 'white']) {
        const scrim = over(tone('scrim'), backdrop === 'white' ? white : color(backdrop));
        measure(`modal edge / scrim over ${backdrop}`, tone('modal-edge'), scrim, 3);
      }
      for (const preview of swatches) {
        const css = getComputedStyle(preview);
        measure(`${preview.dataset.accent} preview / surface`, css.backgroundColor, color('surface'), 3);
        measure(`${preview.dataset.accent} preview / selected surface`, css.backgroundColor, color('primary-container'), 3);
        measure(`${preview.dataset.accent} preview check`, css.color, over(css.backgroundColor, color('surface')), 3);
      }
      return { theme, accent, pairs, colorScheme: getComputedStyle(root).colorScheme, primary: tone('primary'), preview: getComputedStyle(swatch).backgroundColor };
    }));
  });
  await info.attach('contrast', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  expect(results).toHaveLength(schemes.length * accentIds.length);
  for (const result of results) {
    for (const pair of result.pairs) {
      expect.soft(pair.ratio, `${result.theme}/${result.accent}/${pair.role}`).toBeGreaterThanOrEqual(pair.minimum);
    }
    expect(result.colorScheme).toBe(result.theme);
    expect(result.preview, `${result.theme}/${result.accent} preview matches the applied accent`).toBe(result.primary);
  }
  for (const scheme of schemes) expect(new Set(results.filter(result => result.theme === scheme).map(result => result.primary)).size).toBe(accentIds.length);
});
