<script setup>
import { materialStyle } from '~/utils/materials.js'

const { app } = useRuntimeConfig()
// Wood, parchment and wax come from public/materials/, named once in utils/materials.js.
const materials = materialStyle(app.baseURL)
const sealUrl = computed(() => `${app.baseURL}roles/round-table.svg`)
const route = useRoute()
const isPlay = computed(() => route.path.replace(/\/$/, '') === '/play')
</script>

<template>
  <div class="site-shell" :style="materials">
    <header class="topbar">
      <NuxtLink class="brand" to="/" aria-label="阿瓦隆角色分配首頁">
        <img class="brand-seal" :src="sealUrl" alt="" width="42" height="42">
        <span class="brand-name">阿瓦隆<span>圓桌密儀</span></span>
      </NuxtLink>
      <div class="top-note"><span class="status-dot"></span> {{ isPlay ? '每人一支手機' : '一支手機，輪流查看' }}</div>
    </header>
    <main id="main-content"><NuxtPage /></main>
    <footer class="footer"><span>每個人的命運，都只在此刻揭曉。</span><span>{{ isPlay ? '座位憑證只存在這支手機' : '角色資料僅留在此裝置' }}</span></footer>
  </div>
</template>
