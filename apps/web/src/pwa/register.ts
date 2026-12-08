import {Workbox} from 'workbox-window';
export function registerPwa():void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const workbox = new Workbox('/sw.js');
    void workbox.register().catch(error=>console.error('Service worker registration failed',error));
  }
}
