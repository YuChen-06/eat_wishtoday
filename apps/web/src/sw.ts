/// <reference lib="webworker" />
import {precacheAndRoute,createHandlerBoundToURL,cleanupOutdatedCaches} from 'workbox-precaching';
import {registerRoute} from 'workbox-routing';
import {NetworkFirst,NetworkOnly} from 'workbox-strategies';
import {ExpirationPlugin} from 'workbox-expiration';
declare const self: ServiceWorkerGlobalScope & {__WB_MANIFEST:Array<{url:string;revision:string|null}>};
// skipWaiting applies a new worker immediately, but existing pages are neither claimed
// nor reloaded here. They keep running the loaded build and pick up the new worker on
// their next navigation, so an update cannot interrupt an in-flight local write.
self.addEventListener('install',()=>{ void self.skipWaiting(); });
self.addEventListener('activate',event=>{
  // Older builds cached public media under this name with CacheFirst. Media can be
  // revoked by the Admin, so drop that cache and leave media outside the SW cache.
  event.waitUntil(caches.delete('eat-public-images-v1'));
});
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(({request,url})=>{
  if(request.mode!=='navigate' || url.origin!==self.location.origin) return false;
  try { return !/^\/(?:api|admin|auth)(?:\/|$)/i.test(decodeURIComponent(url.pathname)); }
  catch { return false; }
},createHandlerBoundToURL('/index.html'));
const allowedCatalog=new Set(['/api/v1/bootstrap','/api/v1/offerings']);
const publicResponse={requestWillFetch:async({request}:{request:Request})=>new Request(request,{credentials:'omit'}),cachedResponseWillBeUsed:async({cachedResponse}:{cachedResponse?:Response})=>{
  if (!cachedResponse) return undefined;
  const headers=new Headers(cachedResponse.headers); headers.set('X-Catalog-Source','cache');
  return new Response(cachedResponse.body,{status:cachedResponse.status,statusText:cachedResponse.statusText,headers});
},cacheWillUpdate:async({response}:{response:Response})=>{
  const control=response.headers.get('cache-control') ?? '';
  return response.ok && /\bpublic\b/i.test(control) && !/\b(?:private|no-store)\b/i.test(control) ? response : null;
}};
// Only complete public catalog responses are cached, each page separately. use-catalog
// rejects a paginated pass whose revision changes and labels every Workbox-sourced
// response as cache, so the IDB snapshot is never presented as a live revision.
registerRoute(({url,request})=>url.origin===self.location.origin && request.method==='GET' && !request.headers.has('authorization') && allowedCatalog.has(url.pathname),new NetworkFirst({cacheName:'eat-public-catalog-v1',networkTimeoutSeconds:3,plugins:[publicResponse,new ExpirationPlugin({maxEntries:36,maxAgeSeconds:7*24*60*60,purgeOnQuotaError:true})]}));
// Public media is revocable and frequently replaced. Do not put it in Cache Storage:
// the HTTP cache already bounds it to the API's short public max-age.
registerRoute(({url,request})=>url.origin===self.location.origin && request.method==='GET' && !request.headers.has('authorization') && /^\/api\/v1\/media\/[^/]+$/.test(url.pathname),new NetworkOnly());
