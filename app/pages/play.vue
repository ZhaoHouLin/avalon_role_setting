<script setup>
import { myChecks } from '~/utils/game-guide.js'
import { createMultiplayerApi, normalizeRoomCode, joinUrl, moveUrl, serverClock, secondsLeft, roomExists, claimClock } from '~/utils/multiplayer.js'
import { explain, explainClose, notice } from '~/utils/multiplayer-text.js'
import { connectRoom } from '~/utils/live-room.js'
import { createSeatStore } from '~/utils/seat-store.js'
import { createNoteStore, swapSeats, tableMarks } from '~/utils/table-view.js'
import { roleList } from '~/utils/avalon.js'

const config = useRuntimeConfig()
const baseURL = config.app.baseURL
const apiBase = config.public.multiplayerApi
const api = createMultiplayerApi(apiBase)
const route = useRoute()
const router = useRouter()

const CONNECTION = { connecting: '連線中', live: '已連線', retrying: '重新連線中' }

// Tokens, claim keys and move codes stay in plain variables: nothing here is rendered.
let store = createSeatStore(null)
let noteStore = createNoteStore(null)
// Whether this phone's storage holds the notes on screen; if it cannot, they live only in this page.
let notesKept = true
let seat = null
let room = null
let claimSecret = null
let pollTimer = null
let ticker = null
let stateVersion = 0
let unmounted = false
let tableSeat = null

const mode = ref('loading') // loading | entry | claim | room
const roomCode = ref('')
const view = ref(null)
const liveInfo = ref(null)
const conn = ref('connecting')
const closed = ref(null)
const offset = ref(0)
const tick = ref(Date.now())
const busy = ref('')
const problem = ref(null)
const copied = ref('')
const showLink = ref(false)
const transfer = ref(null)
// Leaving a game asks once more first; while the leave is on its way, the room's closing of this
// seat's connection is expected and not a problem to show.
const confirmLeave = ref(false)
const leavePanel = ref(null)
let leaving = false
const transferPanel = ref(null)
const linkedRoom = ref(false)
const form = reactive({ createName: '', createTable: 'round', joinCode: '', joinName: '' })
// This phone's guesses about the other seats; never sent anywhere.
const notes = ref({})
const claim = reactive({ step: 'pick', code: '', players: [], approvals: 0, needed: 2, until: 0, offset: 0, check: '', error: null })

const inviteUrl = computed(() => (import.meta.client && roomCode.value ? joinUrl(location.origin, baseURL, roomCode.value) : ''))
const players = computed(() => view.value?.players ?? [])
const me = computed(() => players.value.find((player) => player.id === view.value?.playerId) ?? null)
const inLobby = computed(() => view.value?.phase === 'lobby')
const inGame = computed(() => view.value?.phase === 'playing')
const connLabel = computed(() => CONNECTION[conn.value])
const isOffline = (index) => liveInfo.value?.presence?.[index] === 'offline'
const startReason = computed(() => {
  if (players.value.length < 5 || players.value.length > 10) return '要 5 到 10 人才能開始'
  if (players.value.some((player) => !player.ready)) return '要全員都按「準備好了」才能開始'
  const problem = view.value?.rules ? roleList(players.value.length, view.value.rules.roles).problem : null
  if (problem) return `角色和人數對不上：${problem}`
  return ''
})
const hostName = computed(() => players.value.find((player) => player.isHost)?.name ?? '')
const readyCount = computed(() => players.value.filter((player) => player.ready).length)
const lobbyMarks = computed(() => tableMarks(null, players.value.length, players.value))
const mySeatNumber = computed(() => players.value.findIndex((player) => player.id === view.value?.playerId) + 1)
const offlineOthers = computed(() => players.value.filter((player, index) => player.id !== me.value?.id && isOffline(index)))
const recent = computed(() => (liveInfo.value?.notices ?? []).slice(-3).reverse().map(notice).filter(Boolean))
const claims = computed(() => liveInfo.value?.claims ?? [])
const transferLeft = computed(() => (transfer.value ? secondsLeft(transfer.value.until, offset.value, tick.value) : 0))
const claimLeft = computed(() => secondsLeft(claim.until, claim.offset, tick.value))
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const claimLeftFor = (item) => secondsLeft(item.until, offset.value, tick.value)

function onState(message) {
  // A message about a later step makes an old complaint moot.
  if (message.state?.game?.step !== view.value?.game?.step) problem.value = null
  stateVersion += 1
  view.value = message.state
  liveInfo.value = message.live
  offset.value = serverClock(message.now)
  closed.value = null
}

function onEnd(code) {
  if (leaving) return
  closed.value = { code, ...explainClose(code) }
  if (code === 4001 || code === 4401 || code === 4404) {
    store.forget(roomCode.value)
    noteStore.clear(roomCode.value)
    seat = null
    room?.close()
    room = null
    transfer.value = null
  }
}

function enterRoom(code, data) {
  // An answer that arrives after the page was left must not open anything.
  if (unmounted) return
  stopPolling()
  roomCode.value = code
  seat = data
  view.value = null
  liveInfo.value = null
  closed.value = null
  transfer.value = null
  problem.value = null
  conn.value = 'connecting'
  mode.value = 'room'
  room?.close()
  leaving = false
  confirmLeave.value = false
  room = connectRoom({
    baseUrl: apiBase, code, token: data.token, playerId: data.playerId,
    onState, onStatus: (status) => { conn.value = status }, onEnd,
    checkRoom: () => roomExists(api, code)
  })
  router.replace({ path: route.path, query: { room: code } })
}

function toEntry(code = '') {
  room?.close()
  room = null
  seat = null
  stopPolling()
  roomCode.value = ''
  view.value = null
  liveInfo.value = null
  closed.value = null
  transfer.value = null
  problem.value = null
  form.joinCode = code
  linkedRoom.value = !!code
  mode.value = 'entry'
  router.replace({ path: route.path, query: code ? { room: code } : {} })
}

// Runs one request. The same call can be offered again from the error box.
async function run(name, action, task) {
  if (busy.value) return
  busy.value = name
  problem.value = null
  const version = stateVersion
  try {
    await task(version)
  } catch (error) {
    problem.value = {
      ...explain(error, action),
      again: () => run(name, action, task),
      moved: action === 'join' && error?.status === 409 && error?.message === 'Game already started'
    }
  } finally {
    busy.value = ''
  }
}

// An HTTP answer only fills the gap until the live message arrives, and never overwrites a newer one.
function adopt(partial, version) {
  if (version === stateVersion && view.value) view.value = { ...view.value, ...partial }
}

const validName = (text) => text.length >= 1 && [...text].length <= 24

function createRoom() {
  return run('create', 'create', async () => {
    const name = form.createName.trim()
    if (!validName(name)) throw Object.assign(new Error('Name must be 1 to 24 characters'), { status: 400 })
    const result = await api.createRoom(name, form.createTable === 'square' ? 'square' : 'round')
    const data = { token: result.token, playerId: result.playerId }
    store.save(result.roomCode, data)
    enterRoom(result.roomCode, data)
  })
}

function joinRoom() {
  return run('join', 'join', async () => {
    const code = normalizeRoomCode(form.joinCode)
    if (!code) {
      problem.value = { title: '房碼不正確', next: '房碼是 8 個英文字母或數字，請再確認一次', again: null, moved: false }
      return
    }
    const name = form.joinName.trim()
    if (!validName(name)) throw Object.assign(new Error('Name must be 1 to 24 characters'), { status: 400 })
    const result = await api.joinRoom(code, name)
    const data = { token: result.token, playerId: result.playerId }
    store.save(code, data)
    enterRoom(code, data)
  })
}

function toggleReady() {
  return run('ready', 'ready', async (version) => {
    const result = await api.setReady(roomCode.value, seat.token, !me.value?.ready)
    adopt({ players: result.players }, version)
  })
}

const startGame = () => run('start', 'start', () => api.startGame(roomCode.value, seat.token))

function setRules(rules) {
  return run('rules', 'rules', async (version) => {
    adopt(await api.setRules(roomCode.value, seat.token, rules), version)
  })
}

// A game action; the live message follows, the HTTP answer only fills the gap.
function act(type, body) {
  return run(type, type, async (version) => {
    adopt(await api.act(roomCode.value, seat.token, type, body), version)
  })
}

// Notes belong to one game. The lobby, which every seat passes through before the next deal, clears
// them. While a game runs they are read back from storage at every step, so a tab that slept through
// the lobby drops what another tab on this phone cleared.
watch(() => [view.value?.phase, view.value?.playerId, view.value?.game?.step, roomCode.value], () => {
  const current = view.value
  if (!current) return
  if (current.phase !== 'playing') {
    noteStore.clear(roomCode.value)
    notesKept = true
    notes.value = {}
    return
  }
  if (notesKept) notes.value = noteStore.load(roomCode.value, current)
})

function setNote(seatNumber, value) {
  const next = { ...notes.value }
  if (value) next[seatNumber] = value
  else delete next[seatNumber]
  notes.value = next
  notesKept = noteStore.save(roomCode.value, view.value, next)
}

// The host in the lobby moves seats: a seat dragged anywhere around the table, or the first seat
// tapped waiting for a second one, then the two swap.
const arranging = computed(() => inLobby.value && !!me.value?.isHost)
const pickedId = ref('')
const pickedSeat = computed(() => players.value.findIndex((player) => player.id === pickedId.value) + 1)
const arrangeHint = computed(() => {
  if (!pickedSeat.value) return '按住座位拖到大家實際坐的地方，放開就停在那裡；拖到別人身上就互換。也可以點一個人、再點另一個人互換'
  const who = pickedSeat.value === mySeatNumber.value ? '你' : players.value[pickedSeat.value - 1].name
  return `已選 ${who}，再點要換過去的位子（點同一位取消）`
})
watch([arranging, pickedSeat], ([on, seatNumber]) => {
  if (!on || !seatNumber) pickedId.value = ''
})

function pickSeat(seatNumber) {
  const target = players.value[seatNumber - 1]
  if (!arranging.value || busy.value || !target) return
  const first = pickedSeat.value
  if (!first) {
    pickedId.value = target.id
    return
  }
  pickedId.value = ''
  if (first === seatNumber) return
  return swapTwo(first, seatNumber)
}

function swapTwo(a, b) {
  pickedId.value = ''
  if (!arranging.value || busy.value || a === b || !players.value[a - 1] || !players.value[b - 1]) return
  const order = swapSeats(players.value, a, b)
  return run('seats', 'seats', async (version) => {
    adopt(await api.moveSeats(roomCode.value, seat.token, order), version)
  })
}

function placeSeats({ order, spots }) {
  pickedId.value = ''
  if (!arranging.value || busy.value) return
  return run('seats', 'seats', async (version) => {
    adopt(await api.moveSeats(roomCode.value, seat.token, order, spots), version)
  })
}

function kick(playerId) {
  return run('kick', 'kick', async (version) => {
    adopt(await api.kickPlayer(roomCode.value, seat.token, playerId), version)
  })
}

function leave() {
  return run('leave', 'leave', async () => {
    await api.leaveRoom(roomCode.value, seat.token)
    store.forget(roomCode.value)
    noteStore.clear(roomCode.value)
    toEntry('')
  })
}

// Leaving a game: the room counts the seat as offline at once and tells everybody. The seat stays on
// this phone, so a mistaken press can come back with it (leaving the lobby forgets it).
function leaveGame() {
  return run('leave', 'leave', async () => {
    leaving = true
    try {
      await api.leaveRoom(roomCode.value, seat.token)
    } catch (error) {
      leaving = false
      throw error
    }
    room?.close()
    room = null
    confirmLeave.value = false
    transfer.value = null
    closed.value = { code: 'left', ...explainClose('left') }
  })
}

async function askLeave() {
  confirmLeave.value = true
  // On a desktop the question sits at the end of the page; bring it into view.
  await nextTick()
  leavePanel.value?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

function backToGame() {
  if (seat) enterRoom(roomCode.value, seat)
}

function makeTransfer() {
  return run('transfer', 'transfer', async () => {
    const result = await api.transferSeat(roomCode.value, seat.token)
    transfer.value = { url: moveUrl(location.origin, baseURL, roomCode.value, result.code), until: result.expiresAt }
    // The panel sits at the end of the page; bring the QR code into view.
    await nextTick()
    transferPanel.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  })
}

function approve(item) {
  return run(`approve-${item.id}`, 'approve', async (version) => {
    adopt(await api.approveClaim(roomCode.value, seat.token, item.id), version)
  })
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(inviteUrl.value)
    copied.value = '已複製連結'
  } catch {
    copied.value = '無法自動複製，請長按下方連結來複製'
    showLink.value = true
  }
}

function resume() {
  closed.value = null
  conn.value = 'connecting'
  room?.retry()
}

function rejoin() {
  const code = roomCode.value
  toEntry(code)
}

// --- A phone that has lost its seat asks for it back -------------------------------------

function stopPolling() {
  clearInterval(pollTimer)
  pollTimer = null
}

function openClaim() {
  return run('claim-list', 'claim-seat', async () => {
    const code = normalizeRoomCode(form.joinCode)
    if (!code) {
      problem.value = { title: '房碼不正確', next: '房碼是 8 個英文字母或數字，請再確認一次', again: null, moved: false }
      return
    }
    const result = await api.getRoom(code)
    claim.code = code
    claim.players = result.players.map(({ id, name }) => ({ id, name }))
    claim.step = 'pick'
    claim.error = null
    mode.value = 'claim'
  })
}

function chooseSeat(playerId) {
  return run('claim-seat', 'claim-seat', async () => {
    const result = await api.requestSeat(claim.code, playerId, store.load(claim.code)?.token ?? '')
    claimSecret = { id: result.claim, key: result.key }
    claim.check = result.check
    claim.approvals = result.approvals
    claim.needed = result.needed
    claim.until = result.expiresAt
    claim.offset = claimClock(result.expiresAt)
    claim.error = null
    claim.step = 'wait'
    startPolling()
  })
}

function startPolling() {
  stopPolling()
  pollTimer = setInterval(pollOnce, 2000)
}

let polling = false
async function pollOnce() {
  if (polling || !claimSecret) return
  polling = true
  try {
    const result = await api.pollSeat(claim.code, claimSecret.id, claimSecret.key)
    if (!result.done) {
      claim.approvals = result.approvals
      claim.needed = result.needed
      claim.until = result.expiresAt
      return
    }
    stopPolling()
    const data = { token: result.token, playerId: result.state.playerId }
    claimSecret = null
    store.save(claim.code, data)
    enterRoom(claim.code, data)
  } catch (error) {
    stopPolling()
    claim.error = { ...explain(error, 'poll'), canResume: error?.status === 0 }
  } finally {
    polling = false
  }
}

function resumePolling() {
  claim.error = null
  startPolling()
}

function askAgain() {
  stopPolling()
  claimSecret = null
  claim.error = null
  return openClaim()
}

function backToEntry() {
  stopPolling()
  claimSecret = null
  mode.value = 'entry'
  problem.value = null
}

// --- Start up ----------------------------------------------------------------------------

function readMoveCode(current) {
  const match = /^#move=([^&]+)/.exec(current.hash ?? '')
  if (!match) return null
  // The code must not stay in the address bar, the history or the router's memory.
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
  router.replace({ path: current.path, query: current.query, hash: '' })
  return decodeURIComponent(match[1])
}

function onVisible() {
  if (!document.hidden && room && !closed.value) room.retry()
}

function onOnline() {
  if (room && !closed.value) room.retry()
}

onMounted(() => {
  let storage = null
  try { storage = window.localStorage } catch { /* blocked storage: seats are simply not remembered */ }
  let slot = null
  if (__AVALON_TEST_TABLE__) slot = /^avalon-table-(\d{1,2})$/.exec(window.name)?.[1] ?? null
  store = createSeatStore(storage, slot ? `t${slot}:` : '')
  noteStore = createNoteStore(storage, slot ? `t${slot}:` : '')
  if (__AVALON_TEST_TABLE__ && slot) attachToTable(Number(slot))
  ticker = setInterval(() => { tick.value = Date.now() }, 1000)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  // A prerendered page is first mounted as plain /play; Nuxt puts back the real
  // address (?room=, #move=) only when hydration ends, so read it after that.
  onNuxtReady(start)
})

async function start() {
  if (unmounted) return
  const current = router.currentRoute.value
  const moveCode = readMoveCode(current)
  const linked = typeof current.query.room === 'string' ? current.query.room : null
  linkedRoom.value = !!linked
  const code = normalizeRoomCode(linked ?? '')
  form.joinCode = code ?? ''
  if (!apiBase) {
    mode.value = 'entry'
    return
  }
  if (code && moveCode) {
    mode.value = 'entry'
    await run('claim-code', 'claim-code', async () => {
      const result = await api.claimWithCode(code, moveCode)
      const data = { token: result.token, playerId: result.state.playerId }
      store.save(code, data)
      enterRoom(code, data)
    })
    return
  }
  const remembered = code ? store.load(code) : null
  if (code && remembered) {
    enterRoom(code, remembered)
    return
  }
  mode.value = 'entry'
}

// Test table only; the whole branch is left out of a normal build.
function attachToTable(slot) {
  if (!__AVALON_TEST_TABLE__) return
  import('~/test-table/seat.js').then(({ attachTableSeat }) => {
    if (unmounted) return
    tableSeat = attachTableSeat(slot, {
      view: () => view.value,
      live: () => liveInfo.value,
      busy: () => busy.value,
      conn: () => conn.value,
      roomCode: () => roomCode.value,
      create: (name, table) => { form.createName = name; form.createTable = table; return createRoom() },
      join: (code, name) => { form.joinCode = code; form.joinName = name; return joinRoom() },
      toggleReady,
      start: startGame,
      act
    })
  })
}
if (__AVALON_TEST_TABLE__) watch([view, liveInfo, busy, conn, roomCode], () => tableSeat?.update())

onBeforeUnmount(() => {
  unmounted = true
  tableSeat?.detach()
  clearInterval(ticker)
  stopPolling()
  room?.close()
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('online', onOnline)
})
</script>

<template>
  <section class="play-wrap">
    <div class="play-scroll" :class="{ wide: mode === 'room' && !!view }">
      <p v-if="mode === 'loading'" class="play-hint">載入中…</p>

      <div v-else-if="!apiBase" class="play-panel">
        <h1 class="play-title">多人連線尚未開啟</h1>
        <p class="play-hint">這個網站沒有設定多人連線的伺服器。</p>
        <NuxtLink class="play-button" to="/">回首頁</NuxtLink>
      </div>

      <!-- Create or join -->
      <template v-else-if="mode === 'entry'">
        <div v-if="problem" class="play-problem" role="alert">
          <strong>{{ problem.title }}</strong>
          <p>{{ problem.next }}</p>
          <div class="play-row">
            <button v-if="problem.again" class="play-button" type="button" @click="problem.again()">再試一次</button>
            <button v-if="problem.moved" class="play-button quiet" type="button" @click="openClaim">我換了手機（原本就在這房）</button>
          </div>
        </div>

        <form v-if="!linkedRoom" class="play-panel" @submit.prevent="createRoom">
          <h1 class="play-title">建立房間</h1>
          <label class="play-label" for="create-name">你的名字</label>
          <input id="create-name" v-model="form.createName" class="play-input" type="text" maxlength="24" autocomplete="off" placeholder="1 到 24 個字">
          <fieldset class="table-choice">
            <legend class="play-label">桌子</legend>
            <p class="play-meta table-choice-note">建房時選，建好後不能改；每支手機看到同一張桌子</p>
            <label><input v-model="form.createTable" type="radio" name="create-table" value="round"><span class="table-mini round" aria-hidden="true"></span>圓桌</label>
            <label><input v-model="form.createTable" type="radio" name="create-table" value="square"><span class="table-mini square" aria-hidden="true"></span>方桌</label>
          </fieldset>
          <button class="play-button" type="submit" :disabled="!!busy">{{ busy === 'create' ? '建立中…' : '建立房間' }}</button>
        </form>

        <form class="play-panel" @submit.prevent="joinRoom">
          <h1 class="play-title">加入房間</h1>
          <label class="play-label" for="join-code">房碼</label>
          <input id="join-code" v-model="form.joinCode" class="play-input code-input" type="text" autocomplete="off" autocapitalize="characters" placeholder="例如 ABCD 2345">
          <label class="play-label" for="join-name">你的名字</label>
          <input id="join-name" v-model="form.joinName" class="play-input" type="text" maxlength="24" autocomplete="off" placeholder="1 到 24 個字">
          <button class="play-button" type="submit" :disabled="!!busy">{{ busy === 'join' ? '加入中…' : '加入房間' }}</button>
          <button class="text-button" type="button" :disabled="!!busy" @click="openClaim">我換了手機（原本就在這房）</button>
        </form>
        <div class="play-row play-back"><NuxtLink class="text-button" to="/"><LineIcon name="arrow-left" /> 回首頁</NuxtLink><NuxtLink class="text-button" to="/rules">規則說明</NuxtLink></div>
      </template>

      <!-- A new phone asking for a seat -->
      <template v-else-if="mode === 'claim'">
        <div v-if="problem" class="play-problem" role="alert">
          <strong>{{ problem.title }}</strong>
          <p>{{ problem.next }}</p>
          <button v-if="problem.again" class="play-button" type="button" @click="problem.again()">再試一次</button>
        </div>

        <div v-if="claim.step === 'pick'" class="play-panel">
          <h1 class="play-title">哪一個是你？</h1>
          <p class="play-hint">選你原本的座位。只有離線的座位可以接回。</p>
          <ul class="play-list">
            <li v-for="player in claim.players" :key="player.id" class="play-player">
              <span class="player-name">{{ player.name }}</span>
              <button class="play-button small" type="button" :disabled="!!busy" @click="chooseSeat(player.id)">這是我</button>
            </li>
          </ul>
          <button class="text-button" type="button" @click="backToEntry"><LineIcon name="arrow-left" /> 返回</button>
        </div>

        <div v-else class="play-panel">
          <h1 class="play-title">等大家同意</h1>
          <p class="play-hint">請把這組數字唸給在場的人聽，等兩位在線玩家按同意</p>
          <p class="check-digits" aria-label="確認數字">{{ claim.check }}</p>
          <p class="play-meta">已同意 {{ claim.approvals }} ／ {{ claim.needed }} 位 · 剩下 {{ clock(claimLeft) }}</p>
          <div v-if="claim.error" class="play-problem" role="alert">
            <strong>{{ claim.error.title }}</strong>
            <p>{{ claim.error.next }}</p>
            <button v-if="claim.error.canResume" class="play-button" type="button" @click="resumePolling">再試一次</button>
          </div>
          <p v-else-if="claimLeft === 0" class="play-hint">申請已經過期。</p>
          <button class="play-button" type="button" :disabled="!!busy" @click="askAgain">重新申請</button>
          <button class="text-button" type="button" @click="backToEntry"><LineIcon name="arrow-left" /> 返回</button>
        </div>
      </template>

      <!-- In a room -->
      <template v-else>
        <div v-if="!closed" class="play-status" :class="conn" role="status"><span class="status-dot"></span>{{ connLabel }}</div>

        <div v-if="closed" class="play-problem" role="alert">
          <strong>{{ closed.title }}</strong>
          <p>{{ closed.next }}</p>
          <button v-if="closed.code === 4000 || closed.code === 'mismatch'" class="play-button" type="button" @click="resume">{{ closed.code === 4000 ? '在這裡繼續' : '再試一次' }}</button>
          <button v-else-if="closed.code === 4401" class="play-button" type="button" @click="rejoin">重新加入</button>
          <template v-else-if="closed.code === 'left'">
            <button class="play-button" type="button" @click="backToGame">回到這一局</button>
            <NuxtLink class="text-button" to="/">回首頁</NuxtLink>
          </template>
          <template v-else-if="closed.code === 4404">
            <button class="play-button" type="button" @click="toEntry('')">開新房間</button>
            <NuxtLink class="text-button" to="/">回首頁</NuxtLink>
          </template>
          <button v-else class="play-button" type="button" @click="toEntry('')">離開這個畫面</button>
        </div>

        <p v-if="!view && !closed" class="play-hint">正在取得房間資料…</p>

        <template v-if="view && !closed">
          <div v-if="problem && !inGame" class="play-problem" role="alert">
            <strong>{{ problem.title }}</strong>
            <p>{{ problem.next }}</p>
            <button v-if="problem.again" class="play-button" type="button" @click="problem.again()">再試一次</button>
          </div>

          <!-- What just happened in the room: who left, whose turn passed, who skipped -->
          <ul v-if="recent.length" class="play-notices" role="status">
            <li v-for="(line, index) in recent" :key="index">{{ line }}</li>
          </ul>

          <!-- Requests for a seat, shown to every connected player -->
          <div v-for="item in claims" :key="item.id" class="play-panel claim-card">
            <h2 class="play-title small">{{ item.name }} 的座位要換到新手機</h2>
            <p class="check-digits" aria-label="確認數字">{{ item.check }}</p>
            <p class="play-warning">請當面聽本人唸出這組數字再按同意</p>
            <p class="play-meta">
              已同意：{{ item.approvals.length ? item.approvals.join('、') : '還沒有人' }} · 剩下 {{ clock(claimLeftFor(item)) }}
            </p>
            <template v-if="item.name !== me?.name">
              <p v-if="item.approvals.includes(me?.name)" class="play-meta strong">你已同意</p>
              <button v-else class="play-button" type="button" :disabled="!!busy || conn !== 'live'" @click="approve(item)">同意</button>
            </template>
            <p v-else class="play-meta">這是你的座位</p>
          </div>

          <!-- Lobby -->
          <div v-if="inLobby" class="lobby-grid">
            <!-- Who hosts and how many are ready, the same banner on every phone -->
            <p class="lobby-banner" role="status">
              <span>房主 <b>{{ hostName }}</b></span>
              <span>已準備 <b>{{ readyCount }} ／ {{ players.length }}</b></span>
            </p>
            <div class="play-panel">
              <p class="stage-step">房碼</p>
              <p class="room-code" aria-label="房碼">{{ roomCode }}</p>
              <QrCode v-if="inviteUrl" :text="inviteUrl" label="加入房間的 QR code" />
              <button class="play-button quiet" type="button" @click="copyLink">複製連結</button>
              <p v-if="copied" class="play-meta" role="status">{{ copied }}</p>
              <p v-if="showLink" class="play-link">{{ inviteUrl }}</p>
            </div>

            <div class="play-panel lobby-table">
              <h2 class="play-title small">{{ view.table === 'square' ? '方桌' : '圓桌' }} · 玩家（{{ players.length }} ／ 10）</h2>
              <PlayTable :players="players" :me="mySeatNumber" :shape="view.table" :marks="lobbyMarks" :presence="liveInfo?.presence ?? []" :center="`${players.length} 人`" :arrange="arranging" :picked="pickedSeat" :busy="!!busy" @seat="pickSeat" @swap="swapTwo" @place="placeSeats" />
              <p v-if="arranging" class="play-meta arrange-hint" role="status">{{ arrangeHint }}</p>
              <p v-else class="play-meta">請照桌上的位置坐；房主可以照大家實際坐的位置調整</p>
              <ul v-if="me?.isHost && offlineOthers.length" class="play-list">
                <li v-for="player in offlineOthers" :key="player.id" class="play-player">
                  <span class="player-name">{{ player.name }}</span>
                  <span class="tag offline">離線</span>
                  <button class="play-button small danger" type="button" :disabled="!!busy" @click="kick(player.id)">移除</button>
                </li>
              </ul>
              <div class="lobby-actions" :class="{ both: me?.isHost }">
                <button class="play-button" :class="{ quiet: me?.isHost }" type="button" :disabled="!!busy" @click="toggleReady">{{ me?.ready ? '取消準備' : '準備好了' }}</button>
                <button v-if="me?.isHost" class="play-button" type="button" :disabled="!!busy || !!startReason" @click="startGame">開始</button>
              </div>
              <p v-if="me?.isHost && startReason" class="play-meta">{{ startReason }}</p>
            </div>

            <PlayRules v-if="view.rules" :rules="view.rules" :count="players.length" :editable="!!me?.isHost" :busy="!!busy" @change="setRules" />
          </div>

          <!-- Game running -->
          <template v-else-if="inGame && view.game">
            <PlayGame :view="view" :live="liveInfo" :server-now="tick + offset" :busy="busy" :problem="problem" :notes="notes" @act="act" @note="setNote">
              <PlayRoleCard :role="view.role" :players="players" :side="view.game.side ?? ''" :checks="myChecks(view.game, mySeatNumber, players)" />
            </PlayGame>
          </template>

          <!-- Moving to another phone while this one is at hand -->
          <div v-if="transfer" ref="transferPanel" class="play-panel">
            <h2 class="play-title small">用新手機掃這個 QR code</h2>
            <template v-if="transferLeft > 0">
              <QrCode :text="transfer.url" label="換手機的 QR code" />
              <p class="play-meta">只能用一次，剩下 {{ clock(transferLeft) }}</p>
            </template>
            <p v-else class="play-hint">已失效</p>
            <button class="play-button" type="button" :disabled="!!busy" @click="makeTransfer">重新產生</button>
            <button class="text-button" type="button" @click="transfer = null">關閉</button>
          </div>

          <div class="play-row end">
            <a class="text-button" :href="`${baseURL}rules/`" target="_blank" rel="noopener">規則說明（開新分頁）</a>
            <button v-if="!transfer" class="text-button" type="button" :disabled="!!busy" @click="makeTransfer">換手機</button>
            <button v-if="inLobby" class="text-button" type="button" :disabled="!!busy" @click="leave">離開房間</button>
            <button v-else-if="!confirmLeave" class="text-button" type="button" :disabled="!!busy" @click="askLeave">離開這局</button>
          </div>
          <div v-if="!inLobby && confirmLeave" ref="leavePanel" class="play-panel leave-confirm" role="alertdialog" aria-labelledby="leave-title">
            <p id="leave-title" class="play-title small">要離開這一局嗎？</p>
            <p class="play-hint">其他人會馬上看到你離開了，遊戲照離線處理：輪到你當隊長就換下一位，沒出的任務牌代出。之後用這支手機打開房間，還能回來。</p>
            <div class="choice-row">
              <button class="play-button danger" type="button" :disabled="!!busy" @click="leaveGame">確定離開</button>
              <button class="play-button quiet" type="button" :disabled="!!busy" @click="confirmLeave = false">不離開</button>
            </div>
          </div>
        </template>
      </template>
    </div>
  </section>
</template>
