<script setup>
import { guide, questTrack, historyRows, skipState, ending, candidates, mySeat } from '~/utils/game-guide.js'

const props = defineProps({
  view: { type: Object, required: true },
  live: { type: Object, default: null },
  serverNow: { type: Number, required: true },
  busy: { type: String, default: '' },
  problem: { type: Object, default: null }
})
const emit = defineEmits(['act'])

const SKIP_DOES = {
  team: '換下一位當隊長，不算否決',
  vote: '沒投的人不計票，直接開票',
  quest: '沒出牌的隊員代出成功',
  assassin: '刺客沒動作就照離線處理'
}
const PRESENCE = { online: '在線', away: '連線中斷', offline: '離線' }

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

// Choices stay on this phone until they are sent.
const picked = ref([])
const pending = ref(null) // { type, body, label }
const note = ref('')
const asking = ref('')

watch(() => game.value.step, () => {
  picked.value = []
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

function togglePick(seat) {
  picked.value = picked.value.includes(seat) ? picked.value.filter((item) => item !== seat) : [...picked.value, seat].sort((a, b) => a - b)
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

const statusOf = (seat) => {
  const g = game.value
  if (g.stage === 'vote') return g.voted.includes(seat) ? '已投' : '還沒投'
  if (g.stage === 'quest' && g.team.includes(seat)) return g.played.includes(seat) ? '已出牌' : '還沒出牌'
  return ''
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
      <ul class="pick-list">
        <li v-for="(player, index) in players" :key="player.id">
          <button class="pick-button" type="button" :aria-pressed="picked.includes(index + 1)" @click="togglePick(index + 1)">
            {{ player.name }}<em v-if="index + 1 === me">（你）</em>
          </button>
        </li>
      </ul>
      <p class="play-meta">已選 {{ picked.length }} ／ {{ game.teamSize }} · {{ pickNote }}</p>
      <button class="play-button" type="button" :disabled="!!busy || picked.length !== game.teamSize" @click="sendTeam">送出隊伍</button>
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
        <ul class="pick-list">
          <li v-for="seat in targets" :key="seat">
            <button class="pick-button" type="button" :disabled="!!busy" @click="choose('assassinate', { seat }, `刺殺 ${players[seat - 1]?.name}`)">{{ players[seat - 1]?.name }}</button>
          </li>
        </ul>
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

    <!-- This phone's own role card, under what there is to do -->
    <slot v-if="game.stage !== 'over'" />

    <!-- Everybody at the table -->
    <div class="play-panel">
      <h2 class="play-title small">玩家</h2>
      <ul class="play-list">
        <li v-for="(player, index) in players" :key="player.id" class="play-player">
          <span class="player-name">{{ player.name }}<em v-if="index + 1 === me">（你）</em></span>
          <span class="player-tags">
            <span v-if="game.stage !== 'over' && game.leader === index + 1" class="tag host">隊長</span>
            <span v-if="game.team?.includes(index + 1)" class="tag">隊伍</span>
            <span v-if="statusOf(index + 1)" class="tag" :class="{ ready: statusOf(index + 1).startsWith('已') }">{{ statusOf(index + 1) }}</span>
            <span v-if="player.isHost" class="tag host">房主</span>
            <span class="tag" :class="live?.presence?.[index]">{{ PRESENCE[live?.presence?.[index]] ?? '' }}</span>
          </span>
        </li>
      </ul>
    </div>

    <!-- History -->
    <details class="play-panel game-history">
      <summary>紀錄：每次的隊伍、投票和任務結果</summary>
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
    </details>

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
