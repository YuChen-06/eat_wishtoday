import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: './tests/e2e', timeout: 30000, use: { baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173', browserName: 'chromium', viewport: { width: 390, height: 844 }, trace: 'retain-on-failure' }, reporter: [['list']] });
