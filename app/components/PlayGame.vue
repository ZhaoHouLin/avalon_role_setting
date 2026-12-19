<script setup>
import { guide, questTrack, historyRows, skipState, ending, candidates, mySeat, pickSeat } from '~/utils/game-guide.js'
import { tableMarks, noteOptions } from '~/utils/table-view.js'

const props = defineProps({
  view: { type: Object, required: true },
  live: { type: Object, default: null },
  serverNow: { type: Number, required: true },
  busy: { type: String, default: '' },
  problem: { type: Object, default: null },
  notes: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['act', 'note'])

const SKIP_DOES = {
  team: '換下一位當隊長，不算否決',
  vote: '沒投的人不計票，直接開票',
  quest: '沒出牌的隊員代出成功',
  assassin: '刺客沒動作就照離線處理'
}
const TABS = [
  { id: 'table', label: '桌子' },
  { id: 'role', label: '我的角色' },
  { id: 'history', label: '紀錄' }
]

const game = computed(() => props.view.game)
const players = computed(() => props.view.players)
const me = computed(() => mySeat(props.view))
const isHost = computed(() => players.value[me.value - 1]?.isHost)
const text = computed(() => guide(props.view, props.live))
const track = computed(() => questTrack(game.value, players.value.length))
const rows = computed(() => historyRows(game.value, players.value))
const skip = computed(() => (game.value.stage === 'over' ? null : skipState(props.live, isHost.value, props.serverNow)))
const result = computed(() => (game.value.stage === 'over' && game.value.ended ? ending(game.value, players.value) : null))
const targets = computed(() => (game.value.canAssassinate ? candidates(props.view) : []))
const onTeam = computed(() => game.value.team?.includes(me.value))
const leader = computed(() => players.value[game.value.leader - 1]?.name ?? '')
const marks = computed(() => tableMarks(game.value, players.value.length))
const options = computed(() => noteOptions(players.value.length))
const noteLabels = computed(() => Object.fromEntries(options.value.map((option) => [option.id, option.short])))
const center = computed(() => (game.value.stage === 'over' ? '結束' : { team: '組隊', vote: '投票', quest: '出任務', assassin: '刺殺' }[game.value.stage] ?? ''))

// Which page a phone shows; on a tablet all of them sit side by side.
const tab = ref('table')
// The seat whose guess is being picked, and whether guesses are drawn on the table.
const noteSeat = ref(0)
const showNotes = ref(true)
const noteName = computed(() => players.value[noteSeat.value - 1]?.name ?? '')

function openNote(seat) {
  noteSeat.value = noteSeat.value === seat ? 0 : seat
}

function setNote(value) {
  emit('note', noteSeat.value, value)
  noteSeat.value = 0
}

// Choices stay on this phone until they are sent.
const picked = ref([])
const pending = ref(null) // { type, body, label }
const note = ref('')
const asking = ref('')

// The seat the assassin has tapped, waiting for the confirmation.
const aim = ref(0)
// While this phone chooses seats, a tap on the table either chooses ('pick') or writes a note ('note').
const tapMode = ref('pick')
// Said when the leader taps one more seat than the team takes.
const full = ref('')

watch(() => game.value.step, () => {
  picked.value = []
  aim.value = 0
  full.value = ''
  pending.value = null
  note.value = ''
  asking.value = ''
})

const pickNote = computed(() => {
  const missing = game.value.teamSize - picked.value.length
  if (missing > 0) return `還差 ${missing} 人`
  if (missing < 0) return `多選了 ${-missing} 人`
  return '人數剛好'
})

// When it is this phone's turn to pick seats, the table picks them; notes wait.
const choosing = computed(() => {
  if (game.value.stage === 'team' && game.value.leader === me.value) return { kind: 'team', chosen: picked.value, allowed: null }
  if (game.value.stage === 'assassin' && game.value.canAssassinate) return { kind: 'assassin', chosen: aim.value ? [aim.value] : [], allowed: targets.value }
  return null
})
watch(() => choosing.value?.kind, (kind) => {
  if (!kind) return
  tab.value = 'table'
  noteSeat.value = 0
  tapMode.value = 'pick'
}, { immediate: true })

function setMode(mode) {
  tapMode.value = mode
  noteSeat.value = 0
  full.value = ''
}

function onChoose(seat) {
  if (choosing.value?.kind === 'team') togglePick(seat)
  else if (choosing.value?.kind === 'assassin') aim.value = aim.value === seat ? 0 : seat
}

function sendAssassin() {
  if (!aim.value || !targets.value.includes(aim.value)) return
  emit('act', 'assassinate', { step: game.value.step, seat: aim.value })
}

function togglePick(seat) {
  const next = pickSeat(picked.value, seat, game.value.teamSize)
  picked.value = next.picked
  full.value = next.full ? `已經選滿 ${game.value.teamSize} 人，先點已選的人取消` : ''
}

function sendTeam() {
  if (picked.value.length !== game.value.teamSize) return
  emit('act', 'team', { step: game.value.step, seats: picked.value })
}

function choose(type, body, label) {
  note.value = ''
  pending.value = { type, body: { step: game.value.step, ...body }, label }
}

function confirm() {
  const choice = pending.value
  pending.value = null
  // Both sides see the same two cards; only this phone is told that good cannot fail.
  if (choice.type === 'quest' && choice.body.success === false && props.view.role?.allegiance !== 'evil') {
    note.value = '正義方只能出成功，請改按「成功」'
    return
  }
  emit('act', choice.type, choice.body)
}

function sendSimple(type) {
  asking.value = ''
  emit('act', type, { step: game.value.step })
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
</script>

<template>
  <div class="game">
    <!-- Score, rejections and the leader, always in view -->
    <div class="play-panel game-board">
      <p class="stage-step">{{ text.heading }}</p>
      <ol class="quest-track" aria-label="任務進度">
        <li v-for="q in track" :key="q.quest" class="quest-dot" :class="[q.result, { current: q.current }]">
          <span class="quest-size">{{ q.size }}</span>
          <span class="quest-label">{{ q.result === 'success' ? '成功' : q.result === 'fail' ? '失敗' : `第 ${q.quest} 次` }}</span>
          <span v-if="q.twoFails" class="quest-star" title="要兩張失敗才算失敗">＊兩張失敗</span>
        </li>
      </ol>
      <p class="play-meta">
        否決 {{ game.rejects }} ／ 5<template v-if="game.stage !== 'over'"> · 隊長 {{ leader }}</template>
        <template v-if="game.failsNeeded === 2 && game.stage !== 'over'"> · 這次要兩張失敗才算失敗</template>
      </p>
    </div>

    <!-- Whom we wait for and what this phone should do -->
    <div class="play-panel game-guide" role="status">
      <p v-if="text.waiting" class="guide-waiting">{{ text.waiting }}</p>
      <p class="guide-task">{{ text.task }}</p>
      <p v-if="text.absent" class="play-meta">{{ text.absent }}</p>
    </div>

    <!-- What there is to do sits above the pages, so it is never on a page out of view -->
    <div class="game-act">
      <div v-if="problem" class="play-problem" role="alert">
        <strong>{{ problem.title }}</strong>
        <p>{{ problem.next }}</p>
      </div>
      <p v-if="note" class="play-problem" role="alert"><strong>{{ note }}</strong></p>

      <!-- Confirmation before anything that cannot be taken back -->
      <div v-if="pending" class="play-panel game-confirm">
        <h2 class="play-title small">確定{{ pending.label }}？</h2>
        <p class="play-meta">送出後不能改</p>
        <div class="choice-row">
          <button class="play-button" type="button" :disabled="!!busy" @click="confirm">確定送出</button>
          <button class="play-button quiet" type="button" @click="pending = null">重選</button>
        </div>
      </div>

      <!-- Team -->
      <div v-else-if="game.stage === 'team' && game.leader === me" class="play-panel">
        <h2 class="play-title small">選 {{ game.teamSize }} 人出任務</h2>
        <p class="play-meta">直接點桌上的座位選人（可以選自己），再點一次取消；選好在桌子下面按「送出隊伍」</p>
        <p class="play-meta strong">已選 {{ picked.length }} ／ 需要 {{ game.teamSize }}</p>
      </div>

      <!-- Vote -->
      <div v-else-if="game.stage === 'vote'" class="play-panel">
        <h2 class="play-title small">隊伍：{{ game.team.map((seat) => players[seat - 1]?.name).join('、') }}</h2>
        <div v-if="game.myVote === null" class="choice-row">
          <button class="play-button" type="button" :disabled="!!busy" @click="choose('vote', { approve: true }, '投「贊成」')">贊成</button>
          <button class="play-button quiet" type="button" :disabled="!!busy" @click="choose('vote', { approve: false }, '投「反對」')">反對</button>
        </div>
        <p v-else class="play-meta strong">你投了{{ game.myVote ? '贊成' : '反對' }}</p>
        <p class="play-meta">已投 {{ game.voted.length }} ／ {{ players.length }} · 全部投完才一起公開</p>
      </div>

      <!-- Quest: every member sees the same two cards -->
      <div v-else-if="game.stage === 'quest'" class="play-panel">
        <h2 class="play-title small">出任務：{{ game.team.map((seat) => players[seat - 1]?.name).join('、') }}</h2>
        <template v-if="onTeam">
          <div v-if="game.myCard === null" class="choice-row">
            <button class="play-button" type="button" :disabled="!!busy" @click="choose('quest', { success: true }, '出「成功」')">成功</button>
            <button class="play-button quiet" type="button" :disabled="!!busy" @click="choose('quest', { success: false }, '出「失敗」')">失敗</button>
          </div>
          <p v-else class="play-meta strong">你已出牌</p>
        </template>
        <p class="play-meta">已出 {{ game.played.length }} ／ {{ game.team.length }} · 只公開成功和失敗各幾張，不公開是誰出的</p>
      </div>

      <!-- Assassination -->
      <div v-else-if="game.stage === 'assassin'" class="play-panel">
        <template v-if="game.canAssassinate">
          <h2 class="play-title small">誰是梅林？</h2>
          <p class="play-meta">直接點桌上的座位選人，在桌子下面確認後才送出</p>
        </template>
        <h2 v-else class="play-title small">刺客正在選</h2>
      </div>

      <!-- The end -->
      <div v-else-if="result" class="play-panel game-end" :class="result.winner">
        <h2 class="play-title">{{ result.title }}</h2>
        <p class="play-meta">{{ result.reason }}</p>
        <ul class="play-list">
          <li v-for="item in result.roles" :key="item.name" class="play-player">
            <span class="player-name">{{ item.name }}</span>
            <span class="tag" :class="item.allegiance === 'evil' ? 'offline' : 'online'">{{ item.role }}</span>
          </li>
        </ul>
        <button v-if="isHost" class="play-button" type="button" :disabled="!!busy" @click="sendSimple('rematch')">再玩一場</button>
      </div>

    </div>

    <!-- Pages on a phone -->
    <div class="game-tabs" role="tablist" aria-label="切換畫面">
      <button
        v-for="item in TABS" :id="`tab-${item.id}`" :key="item.id" class="game-tab" type="button" role="tab"
        :aria-selected="tab === item.id" :aria-controls="`page-${item.id}`" @click="tab = item.id"
      >{{ item.label }}</button>
    </div>

    <!-- The table -->
    <div id="page-table" class="play-panel game-page page-table" :class="{ hidden: tab !== 'table' }" role="tabpanel" aria-labelledby="tab-table">
      <div v-if="choosing" class="tap-mode" role="group" aria-label="點座位要做什麼">
        <span class="tap-mode-label">點座位：</span>
        <button class="tap-mode-button" type="button" :aria-pressed="tapMode === 'pick'" @click="setMode('pick')">選人</button>
        <button class="tap-mode-button" type="button" :aria-pressed="tapMode === 'note'" @click="setMode('note')">記筆記</button>
      </div>
      <p v-if="choosing" class="choose-hint" role="status">{{ tapMode === 'note' ? `現在點座位是記筆記（${choosing.kind === 'team' ? '隊伍' : '刺殺對象'}不會變）` : choosing.kind === 'team' ? '現在點座位是選隊員' : '現在點座位是選刺殺對象' }}</p>
      <PlayTable
        :players="players" :me="me" :shape="view.table" :marks="marks" :presence="live?.presence ?? []"
        :notes="notes" :note-labels="noteLabels" :show-notes="showNotes" :can-note="true" :open="noteSeat" :center="center"
        :choose="choosing" :tap-notes="!!choosing && tapMode === 'note'" @seat="openNote" @choose="onChoose"
      />
      <div v-if="choosing?.kind === 'team'" class="pick-bar">
        <p class="play-meta" role="status">已選 {{ picked.length }} ／ 需要 {{ game.teamSize }} · {{ pickNote }}</p>
        <p v-if="full" class="pick-full" role="alert">{{ full }}</p>
        <button class="play-button" type="button" :disabled="!!busy || picked.length !== game.teamSize" @click="sendTeam">送出隊伍</button>
      </div>
      <div v-else-if="choosing?.kind === 'assassin'" class="pick-bar">
        <p class="play-meta" role="status">{{ aim ? `要刺殺 ${players[aim - 1]?.name} 嗎？送出後不能改` : '還沒選人' }}</p>
        <div class="choice-row">
          <button class="play-button" type="button" :disabled="!!busy || !aim" @click="sendAssassin">確定刺殺</button>
          <button v-if="aim" class="play-button quiet" type="button" @click="aim = 0">重選</button>
        </div>
      </div>
      <div v-if="noteSeat && (!choosing || tapMode === 'note')" class="note-picker">
        <h2 class="play-title small">我猜 {{ noteName }} 是</h2>
        <div class="note-options">
          <button
            v-for="option in options" :key="option.id" class="pick-button" type="button"
            :aria-pressed="notes[noteSeat] === option.id" @click="setNote(option.id)"
          >{{ option.label }}</button>
        </div>
        <div class="choice-row">
          <button class="play-button quiet" type="button" @click="setNote(null)">清除</button>
          <button class="play-button quiet" type="button" @click="noteSeat = 0">關閉</button>
        </div>
      </div>
      <p v-if="!choosing || tapMode === 'note'" class="play-meta">點別人的座位可以記下你猜他是什麼。筆記只存在這支手機，不會送出去</p>
      <button class="text-button" type="button" @click="showNotes = !showNotes">{{ showNotes ? '先把筆記藏起來' : '顯示筆記' }}</button>
    </div>

    <!-- This phone's own role card -->
    <div id="page-role" class="game-page page-role" :class="{ hidden: tab !== 'role' }" role="tabpanel" aria-labelledby="tab-role">
      <slot />
    </div>

    <!-- History -->
    <div id="page-history" class="play-panel game-page page-history game-history" :class="{ hidden: tab !== 'history' }" role="tabpanel" aria-labelledby="tab-history">
      <h2 class="play-title small">紀錄：每次的隊伍、投票和任務結果</h2>
      <p v-if="!rows.length" class="play-meta">還沒有紀錄</p>
      <ol v-else class="history-list">
        <li v-for="(row, index) in rows" :key="index" :class="row.kind">
          <template v-if="row.kind === 'vote'">
            <strong>第 {{ row.quest }} 次任務 · 隊長 {{ row.leader }} · {{ row.approved ? '通過' : '否決' }}</strong>
            <span>隊伍：{{ row.team.join('、') }}</span>
            <span>贊成：{{ row.approve.join('、') || '沒有' }}</span>
            <span>反對：{{ row.reject.join('、') || '沒有' }}</span>
          </template>
          <template v-else>
            <strong>第 {{ row.quest }} 次任務 · {{ row.success ? '成功' : '失敗' }}</strong>
            <span>成功 {{ row.successes }} 張、失敗 {{ row.fails }} 張</span>
          </template>
        </li>
      </ol>
    </div>

    <!-- Waiting too long -->
    <div v-if="skip || (isHost && game.stage !== 'over')" class="play-panel game-tools">
      <template v-if="skip">
        <template v-if="skip.can">
          <button v-if="asking !== 'skip'" class="play-button quiet" type="button" :disabled="!!busy" @click="asking = 'skip'">略過這一步</button>
          <template v-else>
            <p class="play-meta">略過會{{ SKIP_DOES[game.stage] }}，全房都會看到是你按的</p>
            <div class="choice-row">
              <button class="play-button" type="button" :disabled="!!busy" @click="sendSimple('skip')">確定略過</button>
              <button class="play-button quiet" type="button" @click="asking = ''">取消</button>
            </div>
          </template>
        </template>
        <p v-else class="play-meta">有人一直不按的話：房主等 3 分鐘、其他人等 6 分鐘可以略過。你還要等 {{ clock(skip.wait) }}</p>
      </template>
      <template v-if="isHost && game.stage !== 'over'">
        <button v-if="asking !== 'abort'" class="text-button" type="button" :disabled="!!busy" @click="asking = 'abort'">中止這場</button>
        <template v-else>
          <p class="play-meta">中止後不算勝負、不公開角色，大家回到大廳</p>
          <div class="choice-row">
            <button class="play-button danger" type="button" :disabled="!!busy" @click="sendSimple('abort')">確定中止</button>
            <button class="play-button quiet" type="button" @click="asking = ''">取消</button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
