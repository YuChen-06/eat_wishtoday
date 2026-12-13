import {VitePWA, type ManifestOptions} from 'vite-plugin-pwa';
export const webManifest: Partial<ManifestOptions> = {
  name:'今天吃什么',
  short_name:'今天吃什么',
  description:'校园食堂决策与私人饮食记录',
  lang:'zh-CN',
  id:'/',
  start_url:'/',
  scope:'/',
  display:'standalone',
  theme_color:'#f7f8f7',
  background_color:'#f7f8f7',
  icons:[
    {src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
    {src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
    {src:'/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
  ],
};
export default function createPwaPlugin() {
  return VitePWA({strategies:'injectManifest',srcDir:'src',filename:'sw.ts',injectRegister:false,registerType:'prompt',
    injectManifest:{globPatterns:['**/*.{js,css,html,svg,png,woff2}'],maximumFileSizeToCacheInBytes:2*1024*1024,rollupFormat:'iife'},
    manifest:webManifest,
    devOptions:{enabled:false}
  });
}
