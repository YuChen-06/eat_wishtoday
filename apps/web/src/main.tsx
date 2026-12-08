import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { App } from './App';
import { FeedbackProvider } from './ui/Feedback';
import { initializeAppearance } from './appearance';
import { registerPwa } from './pwa/register';
import { shouldReloadAfterStaleChunk } from './stale-chunk';
import './styles.css';

const AdminApp = lazy(() => import('./admin/AdminApp').then(module => ({ default: module.AdminApp })));

window.addEventListener('vite:preloadError', event => {
  try {
    const key = 'eat-wishtoday:preload-reload-at';
    const now = Date.now();
    if (!shouldReloadAfterStaleChunk(sessionStorage.getItem(key), now)) return;
    event.preventDefault();
    sessionStorage.setItem(key, String(now));
    window.location.reload();
  } catch { /* Stale-chunk recovery is best-effort when session storage is unavailable. */ }
});

initializeAppearance();
registerPwa();
createRoot(document.getElementById('root')!).render(<React.StrictMode><BrowserRouter><FeedbackProvider><Routes><Route path="/admin/*" element={<Suspense fallback={null}><AdminApp /></Suspense>}/><Route path="*" element={<App />}/></Routes></FeedbackProvider></BrowserRouter></React.StrictMode>);
