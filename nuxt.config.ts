import { fileURLToPath } from 'node:url'

const baseURL = process.env.NUXT_APP_BASE_URL || '/'
// The test table and its bots exist only in a build made with AVALON_TEST_TABLE=1.
const testTable = process.env.AVALON_TEST_TABLE === '1'
const basePath = (path: string) => `${baseURL.endsWith('/') ? baseURL.slice(0, -1) : baseURL}${path}`

export default defineNuxtConfig({
  compatibilityDate: '2026-12-14',
  devtools: { enabled: false },
  app: {
    baseURL,
    head: {
      title: '阿瓦隆｜祕密角色分配',
      htmlAttrs: { lang: 'zh-Hant' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#15110d' },
        { name: 'description', content: '不用主持人，為阿瓦隆玩家隨機分配角色並私密揭示身分。' }
      ]
    },
    pageTransition: { name: 'page', mode: 'out-in' }
  },
  nitro: {
    prerender: {
      routes: ['/5', '/6', '/7', '/8', '/9', '/10', '/fiveRoles', '/sixRoles', '/sevenRoles', '/eightRoles', '/nineRoles', '/tenRoles', '/play', '/rules', ...(testTable ? ['/test-table'] : [])]
    }
  },
  routeRules: {
    '/fiveRoles': { redirect: basePath('/5') },
    '/sixRoles': { redirect: basePath('/6') },
    '/sevenRoles': { redirect: basePath('/7') },
    '/eightRoles': { redirect: basePath('/8') },
    '/nineRoles': { redirect: basePath('/9') },
    '/tenRoles': { redirect: basePath('/10') }
  },
  runtimeConfig: {
    public: { multiplayerApi: process.env.NUXT_PUBLIC_MULTIPLAYER_API || '' }
  },
  hooks: {
    'pages:extend'(pages) {
      if (testTable) pages.push({ name: 'test-table', path: '/test-table', file: fileURLToPath(new URL('./app/test-table/TestTable.vue', import.meta.url)) })
    }
  },
  vite: { define: { __AVALON_TEST_TABLE__: JSON.stringify(testTable) } },
  css: ['~/assets/css/fonts.css', '~/assets/css/main.css']
})
