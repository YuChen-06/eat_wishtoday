import { expect, test, type Page, type TestInfo } from '@playwright/test';

const key = 'eat-wishtoday.appearance.v1';

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}

test('appearance initializes before app render, follows system, and rejects invalid storage', async ({ page }) => {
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
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#fafafa');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#101a1e');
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
  await page.reload();
  await expect(page.getByRole('button', { name: '鸢尾' })).toHaveAttribute('aria-pressed', 'true');
  expect(privateRequests).toEqual([]);
});


test('bounded text size persists and remains usable at narrow mobile widths', async ({ page }) => {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.setViewportSize({width:320,height:760});await page.goto('/settings');
  const size=page.getByRole('combobox',{name:'文字大小'});await size.click();await page.getByRole('option',{name:'大字'}).click();await expect(page.locator('html')).toHaveAttribute('data-text-size','largest');
  for(const width of [320,430]){await page.setViewportSize({width,height:844});const widths=await page.evaluate(()=>({document:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));expect(widths.document).toBeLessThanOrEqual(widths.viewport);await expect(size).toBeVisible();}
  await page.reload();expect(await page.evaluate(storageKey=>JSON.parse(localStorage.getItem(storageKey)??'{}').textSize,key)).toBe('largest');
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

test('all accent and appearance pairs preserve semantic contrast roles', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(() => {
    const root = document.documentElement;
    const luminance = (value: string) => {
      const hex = value.replace('#', '').trim();
      const normalized = hex.length === 3 ? [...hex].map(char => char + char).join('') : hex;
      const channels = [0, 2, 4].map(index => parseInt(normalized.slice(index, index + 2), 16) / 255).map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
      return channels[0]! * .2126 + channels[1]! * .7152 + channels[2]! * .0722;
    };
    const contrast = (first: string, second: string) => {
      const a = luminance(first), b = luminance(second);
      return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    };
    const accents = ['jade', 'ocean', 'iris', 'amber', 'rose', 'graphite'];
    const themes = ['light', 'dark'];
    return themes.flatMap(theme => accents.map(accent => {
      root.dataset.theme = theme; root.style.colorScheme = theme; root.dataset.accent = accent;
      const css = getComputedStyle(root);
      const color = (name: string) => css.getPropertyValue(name).trim();
      return {
        theme, accent,
        textBackground: contrast(color('--color-text'), color('--color-bg')),
        textSurface: contrast(color('--color-text'), color('--color-surface')),
        textRaised: contrast(color('--color-text'), color('--color-surface-raised')),
        secondaryBackground: contrast(color('--color-text-secondary'), color('--color-bg')),
        secondarySurface: contrast(color('--color-text-secondary'), color('--color-surface-raised')),
        primaryContainer: contrast(color('--color-primary'), color('--color-primary-container')),
        onPrimaryContainer: contrast(color('--color-on-primary-container'), color('--color-primary-container')),
        primaryButton: contrast(color('--color-on-primary'), color('--color-primary')),
        focusBackground: contrast(color('--color-primary'), color('--color-bg')),
        controlBorder: contrast(color('--color-control-border'), color('--color-surface')),
        danger: contrast(color('--color-danger'), color('--color-danger-container')),
        warning: contrast(color('--color-warning'), color('--color-warning-container')),
        success: contrast(color('--color-success'), color('--color-success-container')),
        colorScheme: css.colorScheme,
        background: color('--color-bg'), surface: color('--color-surface'), raised: color('--color-surface-raised'),
        primary: color('--color-primary'), container: color('--color-primary-container'), focus: color('--color-focus'), dangerColor: color('--color-danger'),
      };
    }));
  });
  for (const result of results) {
    for (const role of ['textBackground', 'textSurface', 'textRaised', 'secondaryBackground', 'secondarySurface', 'primaryContainer', 'onPrimaryContainer', 'primaryButton', 'danger', 'warning', 'success'] as const) {
      expect(result[role], `${result.theme}/${result.accent}/${role}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(result.focusBackground, `${result.theme}/${result.accent}/focusBackground`).toBeGreaterThanOrEqual(3);
    expect(result.controlBorder, `${result.theme}/${result.accent}/controlBorder`).toBeGreaterThanOrEqual(3);
    expect(result.colorScheme).toBe(result.theme);
    expect(result.background).not.toBe(result.surface);
    expect(result.surface).not.toBe(result.raised);
    expect(result.primary).not.toBe('');
    expect(result.container).not.toBe('');
    expect(result.focus).not.toBe('');
  }
  for (const theme of ['light', 'dark']) {
    const family = results.filter(result => result.theme === theme);
    const jade = family.find(result => result.accent === 'jade')!;
    for (const accent of ['ocean', 'iris', 'amber', 'rose', 'graphite']) {
      const variant = family.find(result => result.accent === accent)!;
      if (theme === 'light') {
        expect(variant.background, `${theme}/${accent} stays near-white`).toBe('#fafafa');
        expect(variant.surface, `${theme}/${accent} card stays white`).toBe('#fff');
      } else {
        expect(variant.background, `${theme}/${accent} surface scheme`).not.toBe(jade.background);
        expect(variant.surface, `${theme}/${accent} card scheme`).not.toBe(jade.surface);
      }
      expect(variant.primary).not.toBe(jade.primary);
      expect(variant.dangerColor).toBe(jade.dangerColor);
    }
  }
});
