<script setup>
import { LANCELOT_NAMES, LANCELOT_NOTES, LANCELOT_VARIANTS, OPTION_NAMES, OPTIONAL_ROLES, ROLES, roleList } from '~/utils/avalon.js'

// The roles and rules of the next game. The host ticks them; everybody else sees the same list.
const props = defineProps({
  rules: { type: Object, required: true },
  count: { type: Number, required: true },
  editable: { type: Boolean, default: false },
  busy: { type: Boolean, default: false }
})
const emit = defineEmits(['change'])

const SIDE = { percival: '正義', morgana: '邪惡', mordred: '邪惡', oberon: '邪惡', lancelot: '一好一壞' }
const playable = computed(() => props.count >= 5 && props.count <= 10)
const list = computed(() => (playable.value ? roleList(props.count, props.rules.roles) : { ids: [], problem: null }))

// "亞瑟的忠臣 ×2": the same role once, with how many.
function names(ids) {
  const counts = new Map()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].map(([id, n]) => (n > 1 ? `${ROLES[id].name} ×${n}` : ROLES[id].name)).join('、')
}
const good = computed(() => list.value.ids.filter((id) => ROLES[id].allegiance === 'good'))
const evil = computed(() => list.value.ids.filter((id) => ROLES[id].allegiance === 'evil'))
const hasLancelot = computed(() => props.rules.roles.includes('lancelot'))

// What is sent keeps "the usual" (null) for whatever the host has not touched.
const kept = () => ({
  roles: props.rules.custom.roles ? props.rules.roles : null,
  lady: props.rules.custom.lady ? props.rules.lady : null,
  lancelot: props.rules.lancelot
})
function toggleRole(id) {
  const roles = props.rules.roles.includes(id) ? props.rules.roles.filter((item) => item !== id) : [...props.rules.roles, id]
  emit('change', { ...kept(), roles: OPTIONAL_ROLES.filter((item) => roles.includes(item)) })
}
const toggleLady = () => emit('change', { ...kept(), lady: !props.rules.lady })
const setLancelot = (variant) => emit('change', { ...kept(), lancelot: variant })
const reset = () => emit('change', { roles: null, lady: null, lancelot: props.rules.lancelot })
</script>

<template>
  <div class="play-panel rules-panel">
    <h2 class="play-title small">角色和規則</h2>
    <p class="play-meta">梅林、刺客一定有；其他位置自動補「亞瑟的忠臣」和「莫德雷德的爪牙」</p>

    <template v-if="editable">
      <fieldset class="rule-group" :disabled="busy">
        <legend class="play-label">加入哪些角色</legend>
        <label v-for="id in OPTIONAL_ROLES" :key="id" class="rule-check">
          <input type="checkbox" :checked="rules.roles.includes(id)" @change="toggleRole(id)">
          <span class="rule-name">{{ OPTION_NAMES[id] }}</span>
          <span class="rule-side" :class="SIDE[id] === '正義' ? 'good' : SIDE[id] === '邪惡' ? 'evil' : ''">{{ SIDE[id] }}</span>
        </label>
      </fieldset>
      <fieldset v-if="hasLancelot" class="rule-group" :disabled="busy">
        <legend class="play-label">藍斯洛特怎麼玩</legend>
        <label v-for="variant in LANCELOT_VARIANTS" :key="variant" class="rule-radio">
          <input type="radio" name="lancelot-variant" :checked="rules.lancelot === variant" @change="setLancelot(variant)">
          <span><strong>{{ LANCELOT_NAMES[variant] }}</strong><small>{{ LANCELOT_NOTES[variant] }}</small></span>
        </label>
      </fieldset>
      <fieldset class="rule-group" :disabled="busy">
        <legend class="play-label">規則</legend>
        <label class="rule-radio">
          <input type="checkbox" :checked="rules.lady" @change="toggleLady">
          <span><strong>湖中女神</strong><small>第 2、3、4 次任務後，拿著湖中女神的人可以查一個人是正義還是邪惡（7 人以上建議開）</small></span>
        </label>
      </fieldset>
    </template>

    <div class="rule-summary" aria-live="polite">
      <template v-if="!playable"><p>人數到 5 人才排得出角色（現在 {{ count }} 人）</p></template>
      <template v-else-if="!list.problem">
        <p><strong class="good">正義 {{ good.length }}</strong>：{{ names(good) }}</p>
        <p><strong class="evil">邪惡 {{ evil.length }}</strong>：{{ names(evil) }}</p>
      </template>
      <p>湖中女神：{{ rules.lady ? '開' : '不開' }}<template v-if="hasLancelot"> · 藍斯洛特：{{ LANCELOT_NAMES[rules.lancelot] }}</template></p>
    </div>
    <p v-if="list.problem" class="rule-problem" role="alert">{{ list.problem }}</p>
    <button v-if="editable && (rules.custom.roles || rules.custom.lady)" class="text-button" type="button" :disabled="busy" @click="reset">改回這個人數的預設</button>
    <p v-if="!editable" class="play-meta">房主可以調整；人數變了，預設的角色會跟著變</p>
  </div>
</template>
