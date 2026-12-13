import {Workbox} from 'workbox-window';

export function registerPwa():void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const workbox=new Workbox('/sw.js',{updateViaCache:'none'});
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible') void workbox.update().catch(()=>{});
  });
  void workbox.register().catch(error=>console.error('Service worker registration failed',error));
}
