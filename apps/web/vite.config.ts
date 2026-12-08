import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import createPwaPlugin from './pwa.config.ts';
const proxy = { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? '3001'}`, changeOrigin: false, xfwd: true } };
const buildRevision = process.env.VITE_BUILD_REVISION ?? 'local';
const previewHost = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).hostname : 'localhost';
const extraPreviewHosts = (process.env.PREVIEW_ALLOWED_HOSTS ?? '').split(',').map(value => value.trim()).filter(Boolean);
export default defineConfig({ plugins: [react(), { name: 'build-revision', enforce: 'pre', transformIndexHtml: html => html.replace('__EAT_BUILD_REVISION__', buildRevision) }, createPwaPlugin()], server: { proxy }, preview: { proxy, allowedHosts: [...new Set([previewHost, ...extraPreviewHosts])] }, build: { sourcemap: false } });
