<script setup>
import { seatPositions } from '~/utils/table-view.js'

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
  // The host moving seats around: every seat can be tapped, and `picked` waits for its partner.
  arrange: { type: Boolean, default: false },
  picked: { type: Number, default: 0 },
  center: { type: String, default: '' }
})
const emit = defineEmits(['seat'])

const PRESENCE = { away: '斷線', offline: '離線' }
// The same table on every phone; this phone only marks its own seat.
const places = computed(() => seatPositions(props.players.length, props.shape))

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
  <div class="table-view" :class="shape">
    <div class="table-top" aria-hidden="true"><span>{{ center }}</span></div>
    <ol class="seat-ring" :aria-label="`${shape === 'square' ? '方桌' : '圓桌'}，照座位順序`">
      <li
        v-for="(item, index) in seats"
        :key="item.player.id"
        class="seat-spot"
        :style="{ left: `${places[index].x}%`, top: `${places[index].y}%` }"
      >
        <component
          :is="tappable(item.seat) ? 'button' : 'div'"
          class="seat-card"
          :class="{ me: item.seat === me, leader: item.mark.leader, team: item.mark.team, open: open === item.seat, picked: arrange && picked === item.seat, [`p-${presence[index]}`]: !!presence[index] }"
          :type="tappable(item.seat) ? 'button' : undefined"
          :aria-label="item.label"
          :aria-expanded="!arrange && tappable(item.seat) ? open === item.seat : undefined"
          :aria-pressed="arrange ? picked === item.seat : undefined"
          @click="tappable(item.seat) && emit('seat', item.seat)"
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
        </component>
      </li>
    </ol>
  </div>
  <p class="play-meta table-legend"><strong>從 1 號開始順時針坐，隊長也照這個方向輪</strong><br>★ 房主 · 框線加粗的是你 · 黃底是這次的隊伍</p>
</template>
