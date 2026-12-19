<script setup>
import { knownText } from '~/utils/game-guide.js'

const props = defineProps({
  role: { type: Object, default: null },
  players: { type: Array, default: () => [] }
})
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
    :class="held && role ? `role-card ${role.allegiance}` : 'handoff-card'"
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
      <RoleArt role-id="sealed" alt="封存的角色牌" class="sealed-art" />
      <h1>按住查看<br><em>你的身分</em></h1>
      <p class="card-prompt">確認旁人看不見螢幕。放開就會蓋回去。</p>
    </template>

    <template v-else>
      <div class="role-topline">
        <span class="role-allegiance" :class="role.allegiance">{{ role.allegiance === 'good' ? '亞瑟陣營' : '莫德雷德陣營' }}</span>
        <span class="role-seat">{{ myName }}</span>
      </div>
      <RoleArt :role-id="role.id" :alt="`${role.name}角色徽章`" class="revealed-art" />
      <p class="role-caption">你的命運</p>
      <h1 class="role-title">{{ role.name }}</h1>
      <p class="role-description">{{ role.description }}</p>
      <div v-if="knows" class="knowledge-box">
        <span class="knowledge-label">你掌握的資訊</span><p>{{ knows }}</p>
      </div>
      <p v-else class="knowledge-muted">{{ role.allegiance === 'evil' ? '你獨自潛伏，不知道其他邪惡玩家的身分。' : '你沒有額外的情報。' }}</p>
    </template>
  </div>
</template>
