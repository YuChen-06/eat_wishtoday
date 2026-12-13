import {Workbox} from 'workbox-window';

export function registerPwa():void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // updateViaCache:'none' keeps the worker script itself out of the HTTP cache.
  // The worker calls skipWaiting, but this page intentionally does not listen for
  // `controlling`/`controllerchange` and never reloads on an update. A new build is
  // used on the next navigation, so local writes started on this page finish normally.
  const workbox=new Workbox('/sw.js',{updateViaCache:'none'});
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible') void workbox.update().catch(()=>{});
  });
  void workbox.register().catch(error=>console.error('Service worker registration failed',error));
}
