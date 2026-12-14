<script setup>
import { ROLE_SETS, dealRoles } from '~/utils/avalon.js'

const props = defineProps({ playerCount: { type: Number, required: true } })
const roles = ref([])
const currentIndex = ref(0)
const revealed = ref(false)
const finished = ref(false)
const currentRole = computed(() => roles.value[currentIndex.value])
const evilCount = computed(() => (ROLE_SETS[props.playerCount] || []).filter(role => role.allegiance === 'evil').length)

function shuffle() {
  roles.value = dealRoles(props.playerCount)
  currentIndex.value = 0
  revealed.value = false
  finished.value = false
}
function advance() {
  if (!revealed.value) {
    revealed.value = true
    return
  }
  if (currentIndex.value === roles.value.length - 1) {
    finished.value = true
    revealed.value = false
    return
  }
  currentIndex.value += 1
  revealed.value = false
}
function showSeats() {
  finished.value = false
  currentIndex.value = roles.value.length - 1
  revealed.value = true
}

onMounted(shuffle)
</script>

<template>
  <section class="dealer-wrap">
    <div class="dealer-heading"><NuxtLink class="back-link" to="/">← 更改人數</NuxtLink><span class="game-tag">{{ playerCount }} PLAYERS · {{ evilCount }} EVIL</span></div>
    <div v-if="!finished" class="dealer-card" :class="{ 'is-hidden': !revealed }" aria-live="polite">
      <template v-if="!revealed">
        <span class="card-emblem" aria-hidden="true">✳</span>
        <p class="eyebrow">PLAYER {{ String(currentIndex + 1).padStart(2, '0') }} OF {{ String(playerCount).padStart(2, '0') }}</p>
        <h1>交給<span>第 {{ currentIndex + 1 }} 位</span></h1>
        <p class="card-prompt">請確認只有你能看見螢幕，準備好後揭開角色。</p>
        <button class="primary-button reveal-button" type="button" @click="advance">查看我的角色 <span aria-hidden="true">↗</span></button>
        <p class="privacy-note">✦ 其他玩家請先移開視線</p>
      </template>
      <template v-else-if="currentRole">
        <div class="role-topline"><span class="role-allegiance" :class="currentRole.allegiance">{{ currentRole.allegiance === 'good' ? '正義陣營' : '邪惡陣營' }}</span><span class="role-seat">座位 {{ currentRole.seat }}</span></div>
        <p class="eyebrow">YOUR SECRET IDENTITY</p>
        <span class="role-sigil" :class="currentRole.allegiance" aria-hidden="true">{{ currentRole.allegiance === 'good' ? '✧' : '✦' }}</span>
        <h1 class="role-title">{{ currentRole.name }}</h1>
        <p class="role-description">{{ currentRole.description }}</p>
        <div v-if="currentRole.hint" class="knowledge-box"><span class="knowledge-label">你掌握的資訊</span><p>{{ currentRole.hint }}</p></div>
        <p v-else class="knowledge-muted">{{ currentRole.allegiance === 'evil' ? '你不知道其他邪惡玩家的身分。' : '你沒有額外的座位資訊。' }}</p>
        <button class="primary-button" type="button" @click="advance">{{ currentIndex === playerCount - 1 ? '收起角色，查看座位' : '記住了，交給下一位' }} <span aria-hidden="true">→</span></button>
        <p class="privacy-note">看完請收起手機，再交給下一位。</p>
      </template>
    </div>
    <div v-else class="dealer-card seat-summary">
      <p class="eyebrow">THE TABLE IS SET</p><span class="role-sigil good" aria-hidden="true">♜</span>
      <h1>全員就位。</h1><p class="card-prompt">身份已分配完成，現在開始你們的阿瓦隆之夜。</p>
      <div class="seat-list"><div v-for="role in roles" :key="role.seat" class="seat-row"><span class="seat-index">{{ String(role.seat).padStart(2, '0') }}</span><span>座位 {{ role.seat }}</span><span class="seat-role" :class="role.allegiance">{{ role.name }}</span></div></div>
      <button class="primary-button" type="button" @click="shuffle">重新洗牌 <span aria-hidden="true">⟳</span></button>
      <button class="text-button" type="button" @click="showSeats">再次查看座位表</button>
    </div>
    <div class="progress-track" role="progressbar" :aria-valuenow="finished ? playerCount : currentIndex" :aria-valuemin="0" :aria-valuemax="playerCount" :aria-label="`已分配 ${finished ? playerCount : currentIndex} 位玩家`"><span :style="{ width: `${finished ? 100 : (currentIndex / playerCount) * 100}%` }"></span></div>
    <p class="progress-caption">{{ finished ? '角色分配完成' : `已完成 ${currentIndex} / ${playerCount} 位` }}</p>
  </section>
</template>
