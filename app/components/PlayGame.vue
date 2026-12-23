<script setup>
import { guide, questTrack, historyRows, skipState, ending, candidates, mySeat, pickSeat, ladyChoices, lancelotState, ladySeen, SIDE_NAMES } from '~/utils/game-guide.js'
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
  assassin: '刺客沒動作就照離線處理',
  lady: '這次湖中女神不查，留在原來的人手上'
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
const options = computed(() => noteOptions(players.value.length, game.value.setup?.roles))
const noteLabels = computed(() => Object.fromEntries(options.value.map((option) => [option.id, option.short])))
const center = computed(() => (game.value.stage === 'over' ? '結束' : { team: '組隊', vote: '投票', quest: '出任務', assassin: '刺殺', lady: '湖中女神' }[game.value.stage] ?? ''))
// The Lady of the Lake: who holds her, whom this phone may look at, and what it has seen.
const ladyHolder = computed(() => (game.value.lady ? players.value[game.value.lady.holder - 1]?.name ?? '' : ''))
const ladyTurn = computed(() => game.value.stage === 'lady' && game.value.lady?.holder === me.value)
const ladyTargets = computed(() => (ladyTurn.value ? ladyChoices(game.value, players.value.length) : []))
// The last look, open to all, while the quest after it is under way.
const lastCheck = computed(() => {
  const check = game.value.lady?.checks?.at(-1)
  if (!check || game.value.stage === 'over' || check.quest !== game.value.quest - 1) return null
  const holder = players.value[check.holder - 1]?.name ?? ''
  const target = players.value[check.target - 1]?.name ?? ''
  // The holder's own phone is told the side; it says so here, in the open, as the boss asked.
  const result = check.holder === me.value && SIDE_NAMES[check.side] ? { side: check.side, text: `你查到的：${target} 是${SIDE_NAMES[check.side]}陣營` } : null
  return check.target ? { mine: check.holder === me.value, looked: true, result, text: `${holder} 用湖中女神查了 ${target}` } : { mine: false, looked: false, result: null, text: `${holder} 這次沒有用湖中女神` }
})
// Seats this phone looked at with the Lady, marked with their side on its own table for the whole game.
const seen = computed(() => ladySeen(game.value, me.value))
const lancelot = computed(() => lancelotState(game.value))
// Whether this phone's Lancelot must fail now, in the game where the evil one has no choice.
const mustFail = computed(() => game.value.lancelot?.variant === 2 && game.value.side === 'evil' && !!props.view.role?.id?.startsWith('lancelot-'))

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
  if (ladyTurn.value) return { kind: 'lady', chosen: aim.value ? [aim.value] : [], allowed: ladyTargets.value }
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
  else if (choosing.value?.kind === 'assassin' || choosing.value?.kind === 'lady') aim.value = aim.value === seat ? 0 : seat
}

function sendLady() {
  if (!aim.value || !ladyTargets.value.includes(aim.value)) return
  emit('act', 'lady', { step: game.value.step, seat: aim.value })
}

function sendAssassin() {
  if (!aim.value || !targets.value.includes(aim.value)) return
  emit('act', 'assassinate', { step: game.value.step, seat: aim.value })
}

// The seat that was refused because the team is full shakes once.
const refused = ref(0)
let refusedTimer = 0
function togglePick(seat) {
  const next = pickSeat(picked.value, seat, game.value.teamSize)
  picked.value = next.picked
  full.value = next.full ? `已經選滿 ${game.value.teamSize} 人，先點已選的人取消` : ''
  clearTimeout(refusedTimer)
  refused.value = 0
  if (next.full) {
    nextTick(() => { refused.value = seat })
    refusedTimer = setTimeout(() => { refused.value = 0 }, 400)
  }
}
onBeforeUnmount(() => clearTimeout(refusedTimer))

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
  // A Lancelot's side can change, so the side the game reports now is what counts.
  if (choice.type === 'quest' && choice.body.success === false && (game.value.side ?? props.view.role?.allegiance) !== 'evil') {
    note.value = '正義方只能出成功，請改按「成功」'
    return
  }
  if (choice.type === 'quest' && choice.body.success === true && mustFail.value) {
    note.value = '你現在是邪惡的藍斯洛特，這個玩法一定要出失敗，請改按「失敗」'
    return
  }
  emit('act', choice.type, choice.body)
}

function sendSimple(type) {
  asking.value = ''
  emit('act', type, { step: game.value.step })
}

// The holder's own result for the Lady's use after a quest, in the history.
function ladyRow(quest) {
  const check = game.value.lady?.checks?.find((item) => item.quest === quest)
  if (!check || check.holder !== me.value || !SIDE_NAMES[check.side]) return null
  return { side: check.side, text: `你查到的：${players.value[check.target - 1]?.name ?? ''} 是${SIDE_NAMES[check.side]}陣營` }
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
      <p class="play-meta board-meta">
        <span class="reject-pips" aria-hidden="true"><i v-for="n in 5" :key="n" :class="{ on: n <= game.rejects }"></i></span>否決 {{ game.rejects }} ／ 5<template v-if="game.stage !== 'over'"> · 隊長 {{ leader }}</template>
        <template v-if="game.failsNeeded === 2 && game.stage !== 'over'"> · 這次要兩張失敗才算失敗</template>
      </p>
      <p v-if="game.lady && game.stage !== 'over'" class="play-meta lady-line"><span class="lady-badge">女神</span>湖中女神在 {{ ladyHolder }}{{ game.lady.holder === me ? '（你）' : '' }} 手上</p>
      <p v-if="lancelot" class="play-meta lancelot-line">藍斯洛特：{{ lancelot.summary }}</p>
    </div>

    <!-- Open news: a loyalty card turned, and who looked at whom with the Lady -->
    <div v-if="lancelot?.news" class="play-panel lancelot-news" :class="{ switched: lancelot.switchNews }" role="status">
      <strong>{{ lancelot.news }}</strong>
      <!-- The same words on every phone, so that nobody looking on can tell who the Lancelots are. -->
      <p v-if="lancelot.switchNews" class="play-meta">兩位藍斯洛特：到「我的角色」按住，看自己現在是哪一邊</p>
    </div>
    <div v-if="lastCheck" class="play-panel lady-news" role="status">
      <strong>{{ lastCheck.text }}</strong>
      <p v-if="lastCheck.result" class="lady-result" :class="lastCheck.result.side">{{ lastCheck.result.text }}</p>
      <p v-else-if="lastCheck.looked" class="play-meta">查到什麼只有持有者知道，他可以說，也可以說謊</p>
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
          <button class="play-button quiet" type="button" :disabled="!!busy" @click="choose('vote', { approve: true }, '投「贊成」')">贊成</button>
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
            <button class="play-button quiet" type="button" :disabled="!!busy" @click="choose('quest', { success: true }, '出「成功」')">成功</button>
            <button class="play-button quiet" type="button" :disabled="!!busy" @click="choose('quest', { success: false }, '出「失敗」')">失敗</button>
          </div>
          <p v-else class="play-meta strong">你已出牌</p>
        </template>
        <p class="play-meta">已出 {{ game.played.length }} ／ {{ game.team.length }} · 只公開成功和失敗各幾張，不公開是誰出的</p>
      </div>

      <!-- The Lady of the Lake -->
      <div v-else-if="game.stage === 'lady'" class="play-panel">
        <template v-if="ladyTurn">
          <h2 class="play-title small">湖中女神：要查誰？</h2>
          <p class="play-meta">直接點桌上的座位選人，在桌子下面確認後才送出。只有你會看到結果；被查的人接著拿湖中女神</p>
        </template>
        <template v-else>
          <h2 class="play-title small">{{ ladyHolder }} 正在用湖中女神</h2>
          <p class="play-meta">結果只有他看得到，大家只會知道他查了誰</p>
        </template>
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

    <!-- The table -->
    <div id="page-table" class="play-panel game-page page-table" :class="{ hidden: tab !== 'table' }" role="tabpanel" aria-labelledby="tab-table">
      <div v-if="choosing" class="tap-mode" role="group" aria-label="點座位要做什麼">
        <span class="tap-mode-label">點座位：</span>
        <button class="tap-mode-button" type="button" :aria-pressed="tapMode === 'pick'" @click="setMode('pick')">選人</button>
        <button class="tap-mode-button" type="button" :aria-pressed="tapMode === 'note'" @click="setMode('note')">記筆記</button>
      </div>
      <p v-if="choosing" class="choose-hint" role="status">{{ tapMode === 'note' ? `現在點座位是記筆記（${{ team: '隊伍', assassin: '刺殺對象', lady: '要查的人' }[choosing.kind]}不會變）` : { team: '現在點座位是選隊員', assassin: '現在點座位是選刺殺對象', lady: '現在點座位是選要查的人（灰色的不能查）' }[choosing.kind] }}</p>
      <PlayTable
        :players="players" :me="me" :shape="view.table" :marks="marks" :presence="live?.presence ?? []"
        :notes="notes" :note-labels="noteLabels" :seen="seen" :show-notes="showNotes" :can-note="true" :open="noteSeat" :center="center"
        :choose="choosing" :tap-notes="!!choosing && tapMode === 'note'" :refused="refused" @seat="openNote" @choose="onChoose"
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
      <div v-else-if="choosing?.kind === 'lady'" class="pick-bar">
        <p class="play-meta" role="status">{{ aim ? `要查 ${players[aim - 1]?.name} 嗎？送出後不能改` : '還沒選人' }}</p>
        <div class="choice-row">
          <button class="play-button" type="button" :disabled="!!busy || !aim" @click="sendLady">確定查他</button>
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
        <li v-for="(row, index) in rows" :key="index" :class="[row.kind, row.kind === 'quest' ? (row.success ? 'won' : 'lost') : row.kind === 'vote' && !row.approved ? 'rejected' : '']">
          <span class="ledger-seal" aria-hidden="true"></span>
          <template v-if="row.kind === 'vote'">
            <strong>第 {{ row.quest }} 次任務 · 隊長 {{ row.leader }} · {{ row.approved ? '通過' : '否決' }}</strong>
            <span>隊伍：{{ row.team.join('、') }}</span>
            <span>贊成：{{ row.approve.join('、') || '沒有' }}</span>
            <span>反對：{{ row.reject.join('、') || '沒有' }}</span>
          </template>
          <template v-else-if="row.kind === 'quest'">
            <strong>第 {{ row.quest }} 次任務 · {{ row.success ? '成功' : '失敗' }}</strong>
            <span>成功 {{ row.successes }} 張、失敗 {{ row.fails }} 張</span>
          </template>
          <template v-else-if="row.kind === 'lady'">
            <strong>湖中女神 · {{ row.target ? `${row.holder} 查了 ${row.target}` : `${row.holder} 這次沒有用` }}</strong>
            <span v-if="row.seen && ladyRow(row.quest)" class="lady-seen-row" :class="ladyRow(row.quest).side">{{ ladyRow(row.quest).text }}</span>
          </template>
          <template v-else>
            <strong>第 {{ row.quest }} 次任務前翻忠誠牌 · {{ row.change ? '換邊' : '不變' }}</strong>
            <span>{{ row.change ? '兩位藍斯洛特交換陣營' : '兩位藍斯洛特陣營不變' }}</span>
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

    <!-- Pages on a phone: ribbon bookmarks that stay at the bottom edge while the page scrolls -->
    <div class="game-tabs" role="tablist" aria-label="切換畫面">
      <button
        v-for="item in TABS" :id="`tab-${item.id}`" :key="item.id" class="game-tab" type="button" role="tab"
        :aria-selected="tab === item.id" :aria-controls="`page-${item.id}`" @click="tab = item.id"
      >{{ item.label }}</button>
    </div>
  </div>
</template>
