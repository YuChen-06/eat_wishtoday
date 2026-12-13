/// <reference lib="webworker" />
import {precacheAndRoute,createHandlerBoundToURL,cleanupOutdatedCaches} from 'workbox-precaching';
import {registerRoute} from 'workbox-routing';
import {NetworkFirst,CacheFirst} from 'workbox-strategies';
import {ExpirationPlugin} from 'workbox-expiration';
declare const self: ServiceWorkerGlobalScope & {__WB_MANIFEST:Array<{url:string;revision:string|null}>};
self.addEventListener('install',()=>{ void self.skipWaiting(); });
self.addEventListener('activate',event=>{ event.waitUntil(self.clients.claim()); });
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
registerRoute(({url,request})=>url.origin===self.location.origin && request.method==='GET' && !request.headers.has('authorization') && allowedCatalog.has(url.pathname),new NetworkFirst({cacheName:'eat-public-catalog-v1',networkTimeoutSeconds:3,plugins:[publicResponse,new ExpirationPlugin({maxEntries:36,maxAgeSeconds:7*24*60*60,purgeOnQuotaError:true})]}));
registerRoute(({url,request})=>url.origin===self.location.origin && request.method==='GET' && !request.headers.has('authorization') && /^\/images\/public\/[a-zA-Z0-9_./-]+\.(?:png|jpg|jpeg|webp|avif|svg)$/.test(url.pathname),new CacheFirst({cacheName:'eat-public-images-v1',plugins:[publicResponse,new ExpirationPlugin({maxEntries:64,maxAgeSeconds:7*24*60*60,purgeOnQuotaError:true})]}));
