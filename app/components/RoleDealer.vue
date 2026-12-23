<script setup>
import { OPTION_NAMES, OPTIONAL_ROLES, ROLES, dealRoles, defaultRoles, roleList } from '~/utils/avalon.js'

const props = defineProps({ playerCount: { type: Number, required: true } })
// Which optional roles go in; the rest of the table gets loyal servants and minions.
const picked = ref(defaultRoles(props.playerCount))
const choosing = ref(true)
const list = computed(() => roleList(props.playerCount, picked.value))
const summary = (side) => {
  const counts = new Map()
  for (const id of list.value.ids.filter((item) => ROLES[item].allegiance === side)) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].map(([id, n]) => (n > 1 ? `${ROLES[id].name} ×${n}` : ROLES[id].name)).join('、')
}
function togglePick(id) {
  picked.value = picked.value.includes(id) ? picked.value.filter((item) => item !== id) : OPTIONAL_ROLES.filter((item) => item === id || picked.value.includes(item))
}
const roles = ref([])
const currentIndex = ref(0)
const revealed = ref(false)
const finished = ref(false)
const currentRole = computed(() => roles.value[currentIndex.value])
const { app } = useRuntimeConfig()
const sealedArt = computed(() => `${app.baseURL}roles/sealed.svg`)
const assignedCount = computed(() => finished.value ? props.playerCount : currentIndex.value)

function shuffle() {
  if (list.value.problem) return
  roles.value = dealRoles(props.playerCount, Math.random, picked.value)
  choosing.value = false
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
  finished.value = true
}

function chooseAgain() {
  choosing.value = true
  finished.value = false
  revealed.value = false
}
</script>

<template>
  <section class="dealer-wrap">
    <div class="dealer-heading">
      <NuxtLink class="back-link" to="/"><LineIcon name="arrow-left" /> 更改人數</NuxtLink>
      <span class="game-tag">{{ playerCount }} 位玩家 <span>／</span> 角色分配</span>
    </div>

    <div v-if="choosing" class="dealer-card dealer-setup">
      <p class="stage-step">發牌前 <span>／</span> 選角色</p>
      <h1>這局有<br><em>哪些角色？</em></h1>
      <p class="card-prompt">梅林、刺客一定有，其他位置補亞瑟的忠臣和莫德雷德的爪牙。</p>
      <fieldset class="rule-group dealer-rules">
        <legend class="play-label">加入哪些角色</legend>
        <label v-for="id in OPTIONAL_ROLES" :key="id" class="rule-check">
          <input type="checkbox" :checked="picked.includes(id)" @change="togglePick(id)">
          <span class="rule-name">{{ OPTION_NAMES[id] }}</span>
        </label>
      </fieldset>
      <div v-if="!list.problem" class="rule-summary dealer-summary">
        <p><strong class="good">正義</strong>：{{ summary('good') }}</p>
        <p><strong class="evil">邪惡</strong>：{{ summary('evil') }}</p>
      </div>
      <p v-else class="rule-problem" role="alert">{{ list.problem }}</p>
      <p class="dealer-reminder">湖中女神、藍斯洛特的忠誠牌是遊戲中才進行的規則，這裡只發角色，請在桌上照規則進行。</p>
      <div class="dealer-start"><button class="primary-button" type="button" :disabled="!!list.problem" @click="shuffle">開始發牌 <LineIcon name="arrow-right" /></button></div>
    </div>

    <div v-else-if="!finished" class="dealer-card" :class="revealed ? `role-card ${currentRole?.allegiance}` : 'handoff-card'" aria-live="polite">
      <template v-if="!revealed">
        <p class="stage-step">席次 {{ String(currentIndex + 1).padStart(2, '0') }} <span>／</span> {{ String(playerCount).padStart(2, '0') }}</p>
        <span class="letter-fold" aria-hidden="true"></span>
        <span class="letter-wax" aria-hidden="true"></span>
        <h1>請交給<br><em>第 {{ currentIndex + 1 }} 位玩家</em></h1>
        <p class="card-prompt">確認旁人看不見螢幕，再揭開你的身分。</p>
        <button class="primary-button reveal-button" type="button" @click="advance">只讓我看見 <LineIcon name="arrow-up-right" /></button>
        <p class="privacy-note"><span class="privacy-dot"></span> 其餘玩家請移開視線</p>
      </template>

      <template v-else-if="currentRole">
        <span class="seal-break" aria-hidden="true"><i></i><i></i></span>
        <div class="role-topline">
          <span class="role-allegiance" :class="currentRole.allegiance">{{ currentRole.allegiance === 'good' ? '亞瑟陣營' : '莫德雷德陣營' }}</span>
          <span class="role-seat">座位 {{ String(currentRole.seat).padStart(2, '0') }}</span>
        </div>
        <RoleArt :role-id="currentRole.id" :seat="currentRole.seat" :alt="`${currentRole.name}角色圖`" class="revealed-art" />
        <p class="role-caption">你的命運</p>
        <h1 class="role-title">{{ currentRole.name }}</h1>
        <p class="role-description">{{ currentRole.description }}</p>
        <div v-if="currentRole.hint" class="knowledge-box">
          <span class="knowledge-label">你掌握的資訊</span><p>{{ currentRole.hint }}</p>
        </div>
        <p v-else class="knowledge-muted">{{ currentRole.allegiance === 'evil' ? '你獨自潛伏，不知道其他邪惡玩家的身分。' : '你沒有額外的座位資訊。' }}</p>
        <button class="primary-button" type="button" @click="advance">{{ currentIndex === playerCount - 1 ? '收起角色，查看座位' : '記住了，交給下一位' }} <LineIcon name="arrow-right" /></button>
        <p class="privacy-note">看完請收起手機，再交給下一位。</p>
      </template>
    </div>

    <div v-else class="dealer-card seat-summary">
      <p class="stage-step">圓桌已就位 <span>／</span> THE TABLE IS SET</p>
      <RoleArt role-id="round-table" alt="圓桌圖騰" class="summary-art" />
      <h1>全員入席。</h1>
      <p class="card-prompt">角色已分配完成，今夜的故事正式開始。</p>
      <div class="seat-list">
        <div v-for="role in roles" :key="role.seat" class="seat-row">
          <span class="seat-index">{{ String(role.seat).padStart(2, '0') }}</span>
          <RoleArt :role-id="role.id" :seat="role.seat" :alt="''" class="seat-art" />
          <span class="seat-label">座位 {{ role.seat }}</span>
          <span class="seat-role" :class="role.allegiance">{{ role.name }}</span>
        </div>
      </div>
      <button class="primary-button" type="button" @click="shuffle">重新洗牌 <LineIcon name="refresh" /></button>
      <button class="text-button" type="button" @click="chooseAgain">改選角色</button>
      <button class="text-button" type="button" @click="showSeats">再次查看座位表</button>
    </div>

    <div class="progress-track" role="progressbar" :aria-valuenow="assignedCount" :aria-valuemin="0" :aria-valuemax="playerCount" :aria-label="`已分配 ${assignedCount} 位玩家，共 ${playerCount} 位`">
      <span :style="{ transform: `scaleX(${assignedCount / playerCount})` }"></span>
    </div>
    <p class="progress-caption">{{ finished ? '角色分配完成' : `已完成 ${assignedCount} ／ ${playerCount} 位` }}</p>
  </section>
</template>
