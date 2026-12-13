import { expect, test, type Page } from '@playwright/test';

const DB = 'eat-wishtoday-anonymous-v1';
const SCHOOL = '00000000-0000-4000-8000-000000000001';
const CAMPUS = '00000000-0000-4000-8000-000000000011';

async function openSeedPage(page: Page) {
  await page.route('**/__seed', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>seed</title>' }));
  await page.goto('/__seed');
}

async function readDatabase(page: Page) {
  return page.evaluate(async dbName => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const read = (store: string) => new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return {
        version: db.version,
        stores: [...db.objectStoreNames],
        acceptances: await read('acceptances'),
        meals: await read('meals'),
        preferences: await read('preferences'),
      };
    } finally { db.close(); }
  }, DB);
}

async function cacheEntries(page: Page) {
  return page.evaluate(async () => {
    const entries: Array<{ cache: string; path: string }> = [];
    for (const cache of await caches.keys()) {
      for (const request of await (await caches.open(cache)).keys()) {
        const url = new URL(request.url);
        entries.push({ cache, path: url.pathname + url.search });
      }
    }
    return entries;
  });
}

test('v4 upgrade removes favorites but keeps meals, preferences and valid decisions', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await openSeedPage(page);
  await page.evaluate(async ({ dbName, schoolId, campusId }) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(dbName, 3);
      request.onupgradeneeded = () => {
        for (const name of ['preferences', 'catalog', 'bootstrap', 'acceptances', 'meals', 'favorites']) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(['preferences', 'meals', 'acceptances', 'favorites'], 'readwrite');
        const offering = { id: 'offering-1', schoolId, dishName: '旧决定', price: '10.00', currency: 'CNY' };
        transaction.objectStore('preferences').put({ campusId, excludedDishIds: ['dish-x'], excludedStallIds: [] }, `anonymous:${schoolId}`);
        transaction.objectStore('meals').put({
          id: 'meal-1', schoolId, occurredAt: '2026-10-01T04:00:00.000Z', recordedAt: '2026-10-01T04:00:00.000Z',
          provenance: 'anonymous-local', snapshot: offering,
        }, `anonymous:${schoolId}:meal-1`);
        const row = (id: string, status: string, acceptedAt: string) => ({ id, schoolId, sessionId: 'session-1', status, acceptedAt, offering });
        transaction.objectStore('acceptances').put(row('old-superseded', 'superseded', '2026-07-01T00:00:00.000Z'), 'old-superseded');
        transaction.objectStore('acceptances').put(row('recent-superseded', 'superseded', '2026-10-01T00:00:00.000Z'), 'recent-superseded');
        transaction.objectStore('acceptances').put(row('old-active', 'active', '2026-07-01T00:00:00.000Z'), 'old-active');
        transaction.objectStore('acceptances').put(row('old-fulfilled', 'fulfilled', '2026-01-01T00:00:00.000Z'), 'old-fulfilled');
        transaction.objectStore('favorites').put({ id: 'offering-1', schoolId, dishName: '旧收藏' }, `anonymous:${schoolId}:offering-1`);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      };
    });
  }, { dbName: DB, schoolId: SCHOOL, campusId: CAMPUS });

  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  const state = await readDatabase(page);
  expect(state.version).toBe(4);
  expect(state.stores).not.toContain('favorites');
  expect(state.stores).toEqual(expect.arrayContaining(['preferences', 'catalog', 'bootstrap', 'acceptances', 'meals']));
  expect(state.meals.map(meal => meal.id)).toEqual(['meal-1']);
  expect(state.preferences[0]).toMatchObject({ campusId: CAMPUS, excludedDishIds: ['dish-x'] });
  expect(state.acceptances.map(row => row.id).sort()).toEqual(['old-active', 'old-fulfilled', 'recent-superseded']);
});

test('service worker keeps only public catalog responses and drops the legacy media cache', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await openSeedPage(page);
  await page.evaluate(async () => {
    const cache = await caches.open('eat-public-images-v1');
    await cache.put('/api/v1/media/00000000-0000-4000-8000-000000000999', new Response('legacy media'));
  });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).includes('eat-public-images-v1'))).toBe(false);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('eat-public-catalog-v1')).keys()).some(request => new URL(request.url).pathname === '/api/v1/offerings'))).toBe(true);

  await page.evaluate(async () => {
    await fetch('/api/v1/media/00000000-0000-4000-8000-000000000999');
    await fetch('/api/v1/bootstrap?private-probe=1', { headers: { Authorization: 'Bearer invalid' } }).catch(() => null);
    await fetch('/api/v1/admin/audit', { headers: { Authorization: 'Bearer invalid' } }).catch(() => null);
  });
  const navigation = await context.newPage();
  const response = await navigation.goto('/admin', { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  expect(response?.fromServiceWorker()).toBe(false);
  await navigation.close();

  const entries = await cacheEntries(page);
  expect(entries.filter(entry => /^\/api\/v1\/media\//.test(entry.path))).toEqual([]);
  expect(entries.filter(entry => /^\/(?:admin|api\/v1\/admin|api\/v1\/auth)(?:\/|$)/.test(entry.path))).toEqual([]);
  expect(entries.filter(entry => entry.path.includes('private-probe'))).toEqual([]);
  const catalog = entries.filter(entry => entry.cache === 'eat-public-catalog-v1');
  expect(catalog.length).toBeGreaterThan(0);
  expect(catalog.every(entry => entry.path.startsWith('/api/v1/bootstrap') || entry.path.startsWith('/api/v1/offerings'))).toBe(true);
  expect((await page.evaluate(() => caches.keys())).some(name => /image/i.test(name))).toBe(false);
});

test('offline catalog still draws and records a meal', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('eat-public-catalog-v1')).keys()).some(request => new URL(request.url).pathname === '/api/v1/offerings'))).toBe(true);

  await context.route('**/api/v1/**', route => route.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: '离线菜单' })).toBeVisible();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.getByTestId('draw').click();
  await page.getByTestId('accept').click();
  await expect(page.getByText('已决定，待记录')).toBeVisible();
  await page.getByRole('dialog').getByTestId('record-meal').click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  const meals = (await readDatabase(page)).meals;
  expect(meals).toHaveLength(1);
});

test('an update check and stale-chunk reload never drop a committed meal', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', {
      configurable: true,
      value: async () => {
        const scope = window as unknown as { __persistCalls?: number };
        scope.__persistCalls = (scope.__persistCalls ?? 0) + 1;
        return true;
      },
    });
  });
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { __persistCalls?: number }).__persistCalls)).toBeUndefined();
  await page.evaluate(() => { (window as unknown as { __alive?: string }).__alive = 'before-update'; });
  await page.getByTestId('draw').click();
  await page.getByTestId('accept').click();
  await expect(page.getByText('已决定，待记录')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __persistCalls?: number }).__persistCalls)).toBe(1);

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration(); await registration?.update(); });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __alive?: string }).__alive)).toBe('before-update');
  await expect(page.getByText('已决定，待记录')).toBeVisible();

  await page.getByRole('dialog').getByTestId('record-meal').click();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { __persistCalls?: number }).__persistCalls)).toBe(1);

  const loaded = page.waitForEvent('load');
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError'))).catch(() => {});
  await loaded;
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
  await page.evaluate(() => { (window as unknown as { __alive?: string }).__alive = 'after-reload'; });
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError'))).catch(() => {});
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __alive?: string }).__alive)).toBe('after-reload');

  // A real second worker activates while this page keeps its old controller; the page is
  // not reloaded or claimed and its committed meal survives the later navigation.
  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js?build=next'); });
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL ?? '')).toContain('build=next');
  expect(await page.evaluate(() => (window as unknown as { __alive?: string }).__alive)).toBe('after-reload');
  await page.reload();
  await expect(page.getByTestId('meal-history-record')).toHaveCount(1);
});

test('a blocked v3 to v4 upgrade fails fast and recovers after the old tab closes', async ({ page, context }) => {
  const holder = await context.newPage();
  await context.route('**/__holder', route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><script>
      const request = indexedDB.open('${DB}', 3);
      request.onupgradeneeded = () => {
        for (const name of ['preferences','catalog','bootstrap','acceptances','meals','favorites']) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => { window.held = request.result; };
    </script>`,
  }));
  await holder.goto('/__holder');
  await holder.waitForFunction(() => Boolean((window as unknown as { held?: IDBDatabase }).held));

  await page.goto('/');
  // A blocked upgrade is surfaced through the local-read alert instead of hanging the UI.
  await expect(page.getByTestId('draw')).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByRole('alert').filter({ hasText: /本机存储暂时不可用|无法读取本机的待记录决定/ })).toBeVisible();

  await holder.close();
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByTestId('draw')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('quota failures surface an actionable storage message', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-12T04:00:00Z'));
  await page.goto('/');
  await expect(page.getByTestId('draw')).toBeEnabled();
  await page.evaluate(() => {
    Object.defineProperty(IDBObjectStore.prototype, 'put', {
      configurable: true,
      value() { throw new DOMException('synthetic quota', 'QuotaExceededError'); },
    });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert').filter({ hasText: '本机存储空间不足' })).toBeVisible();
});
