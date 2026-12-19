<script setup>
import { edgeAt, edgePoint, orderByPlace, placeSeat, seatPlaces } from '~/utils/table-view.js'

const props = defineProps({
  players: { type: Array, required: true },
  me: { type: Number, default: 1 },
  shape: { type: String, default: 'round' },
  marks: { type: Array, default: () => [] },
  presence: { type: Array, default: () => [] },
  notes: { type: Object, default: () => ({}) },
  noteLabels: { type: Object, default: () => ({}) },
  showNotes: { type: Boolean, default: true },
  canNote: { type: Boolean, default: false },
  open: { type: Number, default: 0 },
  // The host moving seats around: a seat can be dragged anywhere on the table edge, or tapped
  // and then swapped with the next one tapped (`picked` waits for its partner).
  arrange: { type: Boolean, default: false },
  picked: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  center: { type: String, default: '' }
})
const emit = defineEmits(['seat', 'swap', 'place'])

const PRESENCE = { away: '斷線', offline: '離線' }
// The same table on every phone; this phone only marks its own seat.
const places = computed(() => seatPlaces(props.players, props.shape))

// Dragging a seat while arranging. The seat follows the pointer; dropped on another seat the two
// swap, dropped near the edge it goes there and the others make room. Anywhere else, nothing changes.
const box = ref(null)
const drag = ref(null)
// The places just dropped, shown until the room answers.
const pending = ref(null)
let dragged = false
const MOVE = 8
const ON_SEAT = 28
const NEAR_EDGE = 60
watch(() => props.players, () => { pending.value = null })
watch(() => [props.busy, props.arrange], ([busy, arrange]) => {
  if (!busy) pending.value = null
  if (!arrange) drag.value = null
})

function targetAt(index, x, y, rect) {
  if (x < -8 || x > 108 || y < -8 || y > 108) return null
  for (const [other, place] of places.value.entries()) {
    const dx = (Math.abs(place.x - x) * rect.width) / 100
    const dy = (Math.abs(place.y - y) * rect.height) / 100
    if (dx < ON_SEAT && dy < ON_SEAT) return other === index ? null : { kind: 'swap', seat: other + 1 }
  }
  const edge = edgeAt(props.shape, x, y)
  if (edge.distance > NEAR_EDGE) return null
  const at = placeSeat(props.shape, places.value.map((place) => place.at), index, edge.at)
  if (at.every((value, other) => Math.abs(value - places.value[other].at) < 1e-9)) return null
  return { kind: 'place', at, spot: edgePoint(props.shape, at[index]) }
}

function down(event, index) {
  dragged = false
  if (!props.arrange || props.busy || event.button > 0 || drag.value) return
  drag.value = { index, pointer: event.pointerId, sx: event.clientX, sy: event.clientY, x: places.value[index].x, y: places.value[index].y, moved: false, target: null }
  event.currentTarget.setPointerCapture?.(event.pointerId)
}

function move(event) {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) return
  if (!current.moved && Math.hypot(event.clientX - current.sx, event.clientY - current.sy) < MOVE) return
  event.preventDefault()
  const rect = box.value.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * 100
  const y = ((event.clientY - rect.top) / rect.height) * 100
  drag.value = { ...current, moved: true, x, y, target: targetAt(current.index, x, y, rect) }
}

function up(event) {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) return
  drag.value = null
  if (!current.moved) return
  // A mouse release is followed by a click in the same turn; a finger lifted after a drag is not.
  dragged = true
  setTimeout(() => { dragged = false }, 0)
  const { target } = current
  if (!target || event.type === 'pointercancel') return
  if (target.kind === 'swap') {
    emit('swap', current.index + 1, target.seat)
    return
  }
  pending.value = target.at
  emit('place', orderByPlace(props.players, target.at))
}

function tap(seat, event) {
  // The click that ends a drag is not a tap; Enter or Space on a seat always is.
  if (dragged && event?.detail !== 0) { dragged = false; return }
  if (tappable(seat)) emit('seat', seat)
}

// Where each seat is drawn right now: under the pointer while dragged, and the others where
// they would go if it were dropped here.
const shown = computed(() => {
  const preview = drag.value?.target?.kind === 'place' ? drag.value.target.at : pending.value
  return places.value.map((place, index) => {
    if (drag.value?.moved && drag.value.index === index) return { x: drag.value.x, y: drag.value.y }
    return preview ? edgePoint(props.shape, preview[index]) : place
  })
})
const dropSpot = computed(() => (drag.value?.target?.kind === 'place' ? drag.value.target.spot : null))
const swapWith = computed(() => (drag.value?.target?.kind === 'swap' ? drag.value.target.seat : 0))

function seatInfo(index) {
  const seat = index + 1
  const player = props.players[index]
  const mark = props.marks[index] ?? {}
  const tags = [mark.leader && '隊長', mark.team && '隊伍'].filter(Boolean)
  const status = [mark.mark, mark.played && `${mark.played === '已出' ? '已出牌' : '還沒出牌'}`].filter(Boolean)
  const away = PRESENCE[props.presence[index]] ?? ''
  const note = props.showNotes && seat !== props.me ? props.noteLabels[props.notes[seat]] ?? '' : ''
  const words = [`${seat} 號`, seat === props.me ? `${player.name}（你）` : player.name, player.isHost && '房主', ...tags, ...status, away && (away === '斷線' ? '連線中斷' : '離線'), note && `我猜：${note}`]
  return { seat, player, mark, tags, status, away, note, label: words.filter(Boolean).join('，') }
}
const seats = computed(() => props.players.map((_, index) => seatInfo(index)))
const tappable = (seat) => props.arrange || (props.canNote && seat !== props.me)
</script>

<template>
  <div ref="box" class="table-view" :class="[shape, { arranging: arrange, dragging: drag?.moved }]" @contextmenu="arrange && $event.preventDefault()">
    <div class="table-top" aria-hidden="true"><span>{{ center }}</span></div>
    <ol class="seat-ring" :aria-label="`${shape === 'square' ? '方桌' : '圓桌'}，照座位順序`">
      <li
        v-for="(item, index) in seats"
        :key="item.player.id"
        class="seat-spot"
        :class="{ lifted: drag?.moved && drag.index === index }"
        :style="{ left: `${shown[index].x}%`, top: `${shown[index].y}%` }"
      >
        <component
          :is="tappable(item.seat) ? 'button' : 'div'"
          class="seat-card"
          :class="{ me: item.seat === me, leader: item.mark.leader, team: item.mark.team, open: open === item.seat, picked: arrange && picked === item.seat, target: swapWith === item.seat, [`p-${presence[index]}`]: !!presence[index] }"
          :type="tappable(item.seat) ? 'button' : undefined"
          :aria-label="item.label"
          :aria-expanded="!arrange && tappable(item.seat) ? open === item.seat : undefined"
          :aria-pressed="arrange ? picked === item.seat : undefined"
          @click="tap(item.seat, $event)"
          @pointerdown="down($event, index)"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
        >
          <span class="seat-name"><span class="seat-no">{{ item.seat }}</span><span v-if="item.player.isHost" class="seat-host">★</span>{{ item.seat === me ? '你' : item.player.name }}</span>
          <span v-if="item.tags.length" class="seat-tags">
            <span v-for="tag in item.tags" :key="tag" class="seat-tag" :class="{ leader: tag === '隊長' }">{{ tag }}</span>
          </span>
          <span v-if="item.mark.mark || item.mark.played || item.away" class="seat-marks">
            <span v-if="item.mark.mark" class="seat-mark" :class="item.mark.vote ?? (item.mark.mark.startsWith('已') ? 'done' : '')">{{ item.mark.mark }}</span>
            <span v-if="item.mark.played" class="seat-mark" :class="{ done: item.mark.played === '已出' }">{{ item.mark.played === '已出' ? '已出' : '未出' }}</span>
            <span v-if="item.away" class="seat-mark away">{{ item.away }}</span>
          </span>
          <span v-if="item.note" class="seat-note">猜 {{ item.note }}</span>
          <span v-if="swapWith === item.seat" class="seat-drop-label">換位</span>
        </component>
      </li>
    </ol>
    <div v-if="dropSpot" class="seat-drop" :style="{ left: `${dropSpot.x}%`, top: `${dropSpot.y}%` }" aria-hidden="true">放這裡</div>
  </div>
  <p class="play-meta table-legend"><strong>從 1 號開始順時針坐，隊長也照這個方向輪</strong><br>★ 房主 · 框線加粗的是你 · 黃底是這次的隊伍</p>
</template>
