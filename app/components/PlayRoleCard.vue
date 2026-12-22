<script setup>
import { knownText } from '~/utils/game-guide.js'

const props = defineProps({
  role: { type: Object, default: null },
  players: { type: Array, default: () => [] },
  // The side the game says this seat is on now; only a Lancelot's can differ from the card.
  side: { type: String, default: '' },
  // What this seat saw with the Lady of the Lake: secret, so it shows only while the card is held.
  checks: { type: Array, default: () => [] }
})
const now = computed(() => props.side || props.role?.allegiance)
const moved = computed(() => !!props.role && now.value !== props.role.allegiance)
// Whom this role knows, by the names on the table.
const knows = computed(() => knownText(props.role, props.players))
const myName = computed(() => props.players[(props.role?.seat ?? 0) - 1]?.name ?? '')

const held = ref(false)
const card = ref(null)

const show = () => { held.value = true }
const hide = () => { held.value = false }

// A finger that slides off keeps its pointer on the card, so leaving is checked by position.
function move(event) {
  const rect = card.value?.getBoundingClientRect()
  if (!rect) return
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) hide()
}

function onVisibility() {
  if (document.hidden) hide()
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('blur', hide)
  window.addEventListener('pagehide', hide)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('blur', hide)
  window.removeEventListener('pagehide', hide)
})
</script>

<template>
  <div
    ref="card"
    class="dealer-card hold-card"
    :class="held && role ? `role-card ${now}` : 'handoff-card'"
    tabindex="0"
    role="button"
    :aria-pressed="held"
    @pointerdown.prevent="show"
    @pointerup="hide"
    @pointercancel="hide"
    @pointerleave="hide"
    @pointermove="move"
    @contextmenu.prevent
    @keydown.space.prevent="show"
    @keydown.enter.prevent="show"
    @keyup.space="hide"
    @keyup.enter="hide"
    @blur="hide"
  >
    <template v-if="!held || !role">
      <!-- The same sealed letter on every phone: nothing here depends on the role. -->
      <span class="letter-fold" aria-hidden="true"></span>
      <span class="letter-wax" aria-hidden="true"></span>
      <h1>按住查看<br><em>你的身分</em></h1>
      <p class="card-prompt">確認旁人看不見螢幕。放開就會蓋回去。</p>
    </template>

    <template v-else>
      <span class="seal-break" aria-hidden="true"><i></i><i></i></span>
      <div class="role-topline">
        <span class="role-allegiance" :class="now">{{ now === 'good' ? '亞瑟陣營' : '莫德雷德陣營' }}{{ moved ? '（換邊後）' : '' }}</span>
        <span class="role-seat">{{ myName }}</span>
      </div>
      <RoleArt :role-id="role.id" :seat="role.seat" :alt="`${role.name}角色圖`" class="revealed-art" />
      <p class="role-caption">你的命運</p>
      <h1 class="role-title">{{ role.name }}</h1>
      <p class="role-description">{{ role.description }}</p>
      <p v-if="moved" class="role-switched">翻到「換邊」了：你現在是{{ now === 'good' ? '正義' : '邪惡' }}陣營，出任務照現在的陣營出牌，勝負也跟著現在的陣營算。</p>
      <div v-if="knows" class="knowledge-box">
        <span class="knowledge-label">你掌握的資訊</span><p>{{ knows }}</p>
      </div>
      <p v-else class="knowledge-muted">{{ role.allegiance === 'evil' ? '你獨自潛伏，不知道其他邪惡玩家的身分。' : '你沒有額外的情報。' }}</p>
      <div v-if="checks.length" class="knowledge-box lady-seen">
        <span class="knowledge-label">你用湖中女神查到的</span>
        <p v-for="check in checks" :key="check.quest" class="lady-seen-row" :class="check.side">{{ check.text }}</p>
      </div>
    </template>
  </div>
</template>
