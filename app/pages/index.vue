<script setup>
import { createSeatStore } from '~/utils/seat-store.js'
import { createMultiplayerApi, roomExists } from '~/utils/multiplayer.js'

const playerCounts = [5, 6, 7, 8, 9, 10]
const { app } = useRuntimeConfig()
const tableUrl = computed(() => `${app.baseURL}roles/round-table.svg`)
const multiplayerApi = useRuntimeConfig().public.multiplayerApi
const lastRoom = ref('')

onMounted(async () => {
  if (!multiplayerApi) return
  let store
  try { store = createSeatStore(window.localStorage) } catch { return /* blocked storage: nothing to go back to */ }
  const code = store.last()
  if (!code || !store.load(code)) return
  lastRoom.value = code
  // A room that has been cleared away is not offered again; one that cannot be checked still is.
  if ((await roomExists(createMultiplayerApi(multiplayerApi), code)) === false) {
    store.forget(code)
    lastRoom.value = ''
  }
})
</script>

<template>
  <section class="landing">
    <div class="landing-copy">
      <h1>今夜，<br><em>幾人入席？</em></h1>
      <p class="landing-description">選好人數後，手機沿著圓桌傳遞。<br>每個人只看見自己的身分，不需主持人。</p>
      <div v-if="multiplayerApi" class="multi-entry">
        <NuxtLink class="multi-link" to="/play">多人連線（每人一支手機） <LineIcon name="arrow-up-right" /></NuxtLink>
        <NuxtLink v-if="lastRoom" class="multi-link quiet" :to="{ path: '/play', query: { room: lastRoom } }">回到房間 {{ lastRoom }}</NuxtLink>
      </div>
      <NuxtLink class="rules-link" to="/rules">規則說明 <LineIcon name="arrow-right" /></NuxtLink>
      <div class="landing-footnote"><span>一場遊戲</span><span>五至十位玩家</span><span>不需主持人</span></div>
    </div>

    <div class="setup-stage">
      <div class="stage-header">
        <div><p class="stage-step">第一步 <span>／</span> 設定席次</p><h2>今夜有幾位玩家？</h2></div>
        <img class="table-stamp" :src="tableUrl" alt="" width="74" height="74" loading="eager">
      </div>
      <div class="player-grid" aria-label="選擇玩家人數">
        <NuxtLink v-for="count in playerCounts" :key="count" class="player-option" :to="`/${count}`" :aria-label="`${count} 位玩家，開始分配角色`">
          <span class="player-count">{{ String(count).padStart(2, '0') }}</span>
          <span class="player-label">位玩家</span>
          <LineIcon name="arrow-up-right" class="option-arrow" />
        </NuxtLink>
      </div>
      <div class="stage-footer"><span class="seal-mini" aria-hidden="true">✳</span><p>選定人數後，按席次逐一私下揭牌。<br><strong>請其他玩家暫時移開視線。</strong></p></div>
      <div class="stage-edging" aria-hidden="true"><span></span><span></span></div>
    </div>
  </section>
</template>
