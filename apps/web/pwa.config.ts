import {VitePWA} from 'vite-plugin-pwa';
export default function createPwaPlugin() {
  return VitePWA({strategies:'injectManifest',srcDir:'src',filename:'sw.ts',injectRegister:false,registerType:'prompt',
    injectManifest:{globPatterns:['**/*.{js,css,html,svg,png,woff2}'],maximumFileSizeToCacheInBytes:2*1024*1024,rollupFormat:'iife'},
    manifest:{name:'今天吃什么',short_name:'今天吃什么',description:'校园食堂决策与私人饮食记录',theme_color:'#f5f7f6',background_color:'#f5f7f6',display:'standalone',start_url:'/',scope:'/'},
    devOptions:{enabled:false}
  });
}
