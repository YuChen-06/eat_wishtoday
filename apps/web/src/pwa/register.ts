import {Workbox} from 'workbox-window';

const RELOAD_KEY='eat-wishtoday:controller-reload-at';
const MIN_RELOAD_GAP=30_000;

export function registerPwa():void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const hadController=Boolean(navigator.serviceWorker.controller);
  const workbox=new Workbox('/sw.js',{updateViaCache:'none'});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!hadController) return;
    try {
      const previous=Number(sessionStorage.getItem(RELOAD_KEY));
      const now=Date.now();
      if(Number.isFinite(previous) && previous>0 && now-previous<MIN_RELOAD_GAP) return;
      sessionStorage.setItem(RELOAD_KEY,String(now));
    } catch { return; }
    window.location.reload();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible') void workbox.update().catch(()=>{});
  });
  void workbox.register().catch(error=>console.error('Service worker registration failed',error));
}
