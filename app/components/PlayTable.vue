<script setup>
import { moveSeat, seatPlaces } from '~/utils/table-view.js'

const props = defineProps({
  players: { type: Array, required: true },
  me: { type: Number, default: 1 },
  shape: { type: String, default: 'round' },
  marks: { type: Array, default: () => [] },
  presence: { type: Array, default: () => [] },
  notes: { type: Object, default: () => ({}) },
  noteLabels: { type: Object, default: () => ({}) },
  // What this phone saw with the Lady of the Lake, by seat ('good' or 'evil'); only the holder has any.
  seen: { type: Object, default: () => ({}) },
  showNotes: { type: Boolean, default: true },
  // While seats are chosen, a tap writes a note instead (the chosen seats stay as they are).
  tapNotes: { type: Boolean, default: false },
  canNote: { type: Boolean, default: false },
  open: { type: Number, default: 0 },
  // The host in the lobby: a seat can be dragged anywhere around the table, or tapped and then
  // swapped with the next one tapped (`picked` waits for its partner).
  arrange: { type: Boolean, default: false },
  picked: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  // Picking seats on the table, for the team or the assassination: { kind, chosen, allowed }.
  // While it is on, tapping a seat picks it, never opens a note.
  choose: { type: Object, default: null },
  center: { type: String, default: '' },
  // A seat that could not be added because the team is full: it shakes once.
  refused: { type: Number, default: 0 }
})
const emit = defineEmits(['seat', 'swap', 'place', 'choose'])

const PRESENCE = { away: '斷線', offline: '離線' }
const CHOSEN = { team: '出任務', assassin: '刺殺', lady: '查他' }
const SIDE = { good: '正義', evil: '邪惡' }
// The same table on every phone; this phone only marks its own seat.
const places = computed(() => seatPlaces(props.players, props.shape))

// Dragging a seat. The seat stays under the pointer; dropped on another seat the two swap, dropped
// anywhere else it stays there, moved only as far as it must to clear the others while keeping the
// turn it was dropped at; with no room there, it takes that turn and the others move one place along
// (shown before letting go). Dropped well outside the table, or where it was, nothing changes.
const box = ref(null)
const drag = ref(null)
// Where every seat goes after the drop, shown until the room answers.
const pending = ref(null)
let dragged = false
let frame = 0
const MOVE = 8
const ON_SEAT = 28
// The list can change while a seat is dragged (somebody joins, leaves or moves to a new phone): the
// drag follows the player, and stops if that player is gone.
watch(() => props.players, () => {
  pending.value = null
  if (!drag.value) return
  if (!props.players.some((player) => player.id === drag.value.id)) drag.value = null
  else drag.value = { ...drag.value, target: null }
})
const indexOf = (id) => props.players.findIndex((player) => player.id === id)
watch(() => [props.busy, props.arrange], ([busy, arrange]) => {
  if (!busy) pending.value = null
  if (!arrange) drag.value = null
})

function targetAt(index, x, y, rect) {
  for (const [other, place] of places.value.entries()) {
    const dx = (Math.abs(place.x - x) * rect.width) / 100
    const dy = (Math.abs(place.y - y) * rect.height) / 100
    if (other !== index && dx < ON_SEAT && dy < ON_SEAT) return { kind: 'swap', seat: other + 1 }
  }
  const moved = moveSeat(props.shape, props.players, places.value, index, x, y)
  if (!moved) return null
  return { kind: 'place', moved, spot: moved.shown[index] }
}

function down(event, index) {
  dragged = false
  if (!props.arrange || props.busy || event.button > 0 || drag.value) return
  drag.value = { id: props.players[index].id, pointer: event.pointerId, sx: event.clientX, sy: event.clientY, x: places.value[index].x, y: places.value[index].y, moved: false, target: null }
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
  drag.value = { ...current, moved: true, x, y }
  // Where it would land is worked out once a frame, not on every pointer event.
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const index = indexOf(current.id)
    if (drag.value?.pointer === current.pointer && index >= 0) drag.value = { ...drag.value, target: targetAt(index, x, y, rect) }
  })
}

function up(event) {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) return
  cancelAnimationFrame(frame)
  drag.value = null
  if (!current.moved) return
  // A mouse release is followed by a click in the same turn; a finger lifted after a drag is not.
  dragged = true
  setTimeout(() => { dragged = false }, 0)
  if (event.type === 'pointercancel') return
  const rect = box.value.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * 100
  const y = ((event.clientY - rect.top) / rect.height) * 100
  // Who is dragged is looked up now: the list may have changed since the drag began.
  const index = indexOf(current.id)
  if (index < 0) return
  const target = targetAt(index, x, y, rect)
  if (!target) return
  if (target.kind === 'swap') {
    emit('swap', index + 1, target.seat)
    return
  }
  pending.value = target.moved.shown
  emit('place', target.moved)
}

function tap(seat, event) {
  // The click that ends a drag is not a tap; Enter or Space on a seat always is.
  if (dragged && event?.detail !== 0) { dragged = false; return }
  if (picking.value) {
    if (choosable(seat)) emit('choose', seat)
    return
  }
  if (tappable(seat)) emit('seat', seat)
}

// Where each seat is drawn right now: under the pointer while dragged, the others where they would
// go if it were dropped here.
const shown = computed(() => {
  const preview = drag.value?.target?.kind === 'place' ? drag.value.target.moved.shown : pending.value
  return places.value.map((place, index) => {
    if (drag.value?.moved && drag.value.id === props.players[index]?.id) return { x: drag.value.x, y: drag.value.y }
    return preview ? preview[index] : place
  })
})
// The drop marker, only where the seat would not land right under the pointer.
const dropSpot = computed(() => {
  const target = drag.value?.target
  if (target?.kind !== 'place' || !box.value) return null
  const rect = box.value.getBoundingClientRect()
  const off = Math.hypot(((target.spot.x - drag.value.x) * rect.width) / 100, ((target.spot.y - drag.value.y) * rect.height) / 100)
  return off > 3 ? target.spot : null
})
const swapWith = computed(() => (drag.value?.target?.kind === 'swap' ? drag.value.target.seat : 0))

const choosable = (seat) => !!props.choose && (!props.choose.allowed || props.choose.allowed.includes(seat))
// Whether a tap chooses a seat now, or writes a note.
const picking = computed(() => !!props.choose && !props.tapNotes)
const chosen = (seat) => !!props.choose?.chosen?.includes(seat)

function seatInfo(index) {
  const seat = index + 1
  const player = props.players[index]
  const mark = props.marks[index] ?? {}
  const tags = [mark.leader && '隊長', mark.team && '隊伍', mark.lady && '女神'].filter(Boolean)
  const status = [mark.mark, mark.played && `${mark.played === '已出' ? '已出牌' : '還沒出牌'}`].filter(Boolean)
  const away = PRESENCE[props.presence[index]] ?? ''
  const note = props.showNotes && seat !== props.me ? props.noteLabels[props.notes[seat]] ?? '' : ''
  const seen = SIDE[props.seen[seat]] ? props.seen[seat] : ''
  const words = [
    `從上方順時針第 ${seat} 位`, seat === props.me ? `${player.name}（你）` : player.name, player.isHost && '房主', ...tags, ...status,
    away && (away === '斷線' ? '連線中斷' : '離線'), seen && `湖中女神查到：${SIDE[seen]}`, note && `我猜：${note}`, chosen(seat) && `已選${CHOSEN[props.choose.kind]}`
  ]
  const chips = tags.length || mark.mark || mark.played || away || seen || note
  return { seat, player, mark, tags, status, away, note, seen, chips, label: words.filter(Boolean).join('，') }
}
const seats = computed(() => props.players.map((_, index) => seatInfo(index)))
const tappable = (seat) => (picking.value ? choosable(seat) : props.arrange || (props.canNote && seat !== props.me))
</script>

<template>
  <div ref="box" class="table-view" :class="[shape, { arranging: arrange, dragging: drag?.moved, choosing: picking }]" @contextmenu="arrange && $event.preventDefault()">
    <div class="table-top" aria-hidden="true"><span>{{ center }}</span></div>
    <ol class="seat-ring" :aria-label="`${shape === 'square' ? '方桌' : '圓桌'}，從上方順時針`">
      <li
        v-for="(item, index) in seats"
        :key="item.player.id"
        class="seat-spot"
        :class="{ lifted: drag?.moved && drag.id === item.player.id }"
        :style="{ left: `${shown[index].x}%`, top: `${shown[index].y}%` }"
      >
        <component
          :is="tappable(item.seat) ? 'button' : 'div'"
          class="seat-card"
          :class="{ me: item.seat === me, leader: item.mark.leader, team: item.mark.team, open: !picking && open === item.seat, picked: arrange && picked === item.seat, target: swapWith === item.seat, chosen: chosen(item.seat), refused: refused === item.seat, muted: picking && !choosable(item.seat), [`p-${presence[index]}`]: !!presence[index] }"
          :type="tappable(item.seat) ? 'button' : undefined"
          :aria-label="item.label"
          :aria-expanded="!arrange && !picking && tappable(item.seat) ? open === item.seat : undefined"
          :aria-pressed="arrange ? picked === item.seat : picking && choosable(item.seat) ? chosen(item.seat) : undefined"
          @click="tap(item.seat, $event)"
          @pointerdown="down($event, index)"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
        >
          <span class="seat-name"><span v-if="item.player.isHost" class="seat-host"><LineIcon name="crown" /></span>{{ item.seat === me ? '你' : item.player.name }}</span>
          <span v-if="chosen(item.seat)" class="seat-chosen">{{ CHOSEN[choose.kind] }}</span>
          <span v-if="swapWith === item.seat" class="seat-drop-label">換位</span>
          <!-- Everything said about a seat shares one wrapping block under the shield, so a seat stays
               short enough for its neighbours on the smallest table. -->
          <span v-if="item.chips" class="seat-chips">
            <span v-if="item.tags.length" class="seat-tags">
              <span v-for="tag in item.tags" :key="tag" class="seat-tag" :class="{ leader: tag === '隊長', lady: tag === '女神' }">{{ tag }}</span>
            </span>
            <span v-if="item.mark.mark || item.mark.played || item.away" class="seat-marks">
              <span v-if="item.mark.mark" class="seat-mark" :class="item.mark.vote ?? (item.mark.mark.startsWith('已') ? 'done' : '')">{{ item.mark.mark }}</span>
              <span v-if="item.mark.played" class="seat-mark" :class="{ done: item.mark.played === '已出' }">{{ item.mark.played === '已出' ? '已出' : '未出' }}</span>
              <span v-if="item.away" class="seat-mark away">{{ item.away }}</span>
            </span>
            <span v-if="item.seen" class="seat-seen" :class="item.seen">{{ SIDE[item.seen] }}</span>
            <span v-if="item.note" class="seat-note">猜 {{ item.note }}</span>
          </span>
        </component>
      </li>
    </ol>
    <div v-if="dropSpot" class="seat-drop" :style="{ left: `${dropSpot.x}%`, top: `${dropSpot.y}%` }" aria-hidden="true">放這裡</div>
  </div>
  <p class="play-meta table-legend"><strong>隊長照順時針輪</strong><br><LineIcon name="crown" class="legend-crown" /> 房主 · 框線加粗的是你 · 金色盾牌是這次的隊伍</p>
</template>
