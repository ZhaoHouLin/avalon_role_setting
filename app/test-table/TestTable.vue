<script setup>
// Test table: one page, several phone frames, each holding only its own seat.
const { app } = useRuntimeConfig()
const playUrl = `${app.baseURL}play/`
const KEEP = 'avalon-test-table'

const count = ref(5)
const shape = ref('round')
const zoom = ref(0.6)
const SIZES = { phone: { w: 360, h: 640, label: '手機 360×640' }, tablet: { w: 768, h: 1024, label: '平板 768×1024' } }
const size = ref('phone')
const box = computed(() => SIZES[size.value])
const botRest = ref(true)
const slots = ref([])
const roomCode = ref('')
const message = ref('選人數，按「建房並讓所有格子加入」')
const working = ref(false)
const frames = new Map()
let generation = 0

const keep = () => sessionStorage.setItem(KEEP, JSON.stringify({ code: roomCode.value, count: slots.value.length, bots: slots.value.filter((s) => s.bot).map((s) => s.slot) }))
const frameSrc = (code) => (code ? `${playUrl}?room=${code}` : playUrl)

function makeSlots(n, code = '') {
  generation += 1
  slots.value = Array.from({ length: n }, (_, i) => ({ slot: i + 1, key: `${generation}-${i + 1}`, src: frameSrc(code), hello: false, bot: false, status: {} }))
}

function send(slot, command) {
  frames.get(slot)?.contentWindow?.postMessage({ target: 'avalon-seat', ...command }, location.origin)
}
const sendAll = (command) => slots.value.forEach((item) => send(item.slot, command))

function onMessage(event) {
  if (event.origin !== location.origin || event.data?.source !== 'avalon-seat') return
  const item = slots.value.find((candidate) => candidate.slot === event.data.slot)
  if (!item || event.source !== frames.get(item.slot)?.contentWindow) return
  if (event.data.type === 'hello') {
    item.hello = true
    if (item.wantBot) send(item.slot, { cmd: 'bot', on: true })
  }
  if (event.data.type === 'status') {
    item.status = event.data
    item.bot = event.data.bot
  }
}

const until = (check, ms = 20000) => new Promise((resolve, reject) => {
  const started = Date.now()
  const timer = setInterval(() => {
    if (check()) { clearInterval(timer); resolve() } else if (Date.now() - started > ms) { clearInterval(timer); reject(new Error('timeout')) }
  }, 150)
})

async function build() {
  if (working.value) return
  working.value = true
  roomCode.value = ''
  makeSlots(count.value)
  try {
    message.value = '等每一格載入…'
    await until(() => slots.value.every((item) => item.hello))
    message.value = '第 1 格建房中…'
    send(1, { cmd: 'create', name: '玩家1', table: shape.value })
    await until(() => slots.value[0].status.phase === 'lobby' && slots.value[0].status.code)
    const code = slots.value[0].status.code
    roomCode.value = code
    // One at a time, so that the seat order is the order of the frames.
    for (const item of slots.value.slice(1)) {
      message.value = `第 ${item.slot} 格加入中…`
      send(item.slot, { cmd: 'join', code, name: `玩家${item.slot}` })
      await until(() => item.status.phase === 'lobby' && item.status.code === code)
    }
    if (botRest.value) slots.value.slice(1).forEach((item) => send(item.slot, { cmd: 'bot', on: true }))
    message.value = `房碼 ${code}，大家都進房了。人操作的格子按「準備好了」，房主（第 1 格）按「開始」`
  } catch {
    message.value = '有一格沒有回應。看看那一格的畫面，或重新建房'
  } finally {
    working.value = false
    keep()
  }
}

function setBot(item, on) {
  send(item.slot, { cmd: 'bot', on })
  item.bot = on
  keep()
}

watch(() => slots.value.map((item) => item.bot).join(), () => { if (roomCode.value) keep() })

onMounted(() => {
  window.addEventListener('message', onMessage)
  // After a reload every frame goes back to its own remembered seat.
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP) ?? 'null')
    if (kept?.code && kept.count >= 5 && kept.count <= 10) {
      count.value = kept.count
      roomCode.value = kept.code
      makeSlots(kept.count, kept.code)
      slots.value.forEach((item) => { item.wantBot = kept.bots?.includes(item.slot) })
      message.value = `接回房間 ${kept.code}`
    }
  } catch { /* start fresh */ }
})
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <section class="table-page">
    <div class="table-bar">
      <h1 class="play-title">測試桌</h1>
      <label>人數
        <select v-model.number="count" :disabled="working">
          <option v-for="n in [5, 6, 7, 8, 9, 10]" :key="n" :value="n">{{ n }} 人</option>
        </select>
      </label>
      <label>桌子
        <select v-model="shape" :disabled="working">
          <option value="round">圓桌</option><option value="square">方桌</option>
        </select>
      </label>
      <label><input v-model="botRest" type="checkbox"> 第 2 格以後交給機器人</label>
      <button class="play-button small" type="button" :disabled="working" @click="build">建房並讓所有格子加入</button>
      <button class="play-button small quiet" type="button" :disabled="!roomCode" @click="sendAll({ cmd: 'ready' })">全部準備</button>
      <button class="play-button small quiet" type="button" :disabled="!roomCode" @click="sendAll({ cmd: 'start' })">開始</button>
      <button class="play-button small quiet" type="button" :disabled="!roomCode" @click="sendAll({ cmd: 'rematch' })">再玩一場</button>
      <label>寬度
        <select v-model="size">
          <option v-for="(item, key) in SIZES" :key="key" :value="key">{{ item.label }}</option>
        </select>
      </label>
      <label>縮放
        <select v-model.number="zoom">
          <option :value="1">100%</option><option :value="0.75">75%</option><option :value="0.6">60%</option><option :value="0.5">50%</option>
        </select>
      </label>
    </div>
    <p class="table-message" role="status">{{ message }}</p>
    <p class="play-meta">只在測試版出現。每一格是一支獨立的手機，只拿自己座位的憑證和畫面；機器人也只看自己那一格收到的資料。</p>
    <div class="table-grid">
      <div v-for="item in slots" :key="item.key" class="table-seat" :style="{ width: `${box.w * zoom}px` }">
        <div class="table-seat-head">
          <strong>第 {{ item.slot }} 格</strong>
          <span>{{ item.status.name || '—' }}</span>
          <label><input type="checkbox" :checked="item.bot" @change="setBot(item, $event.target.checked)"> 機器人</label>
        </div>
        <div class="table-frame" :style="{ width: `${box.w * zoom}px`, height: `${box.h * zoom}px` }">
          <iframe
            :ref="(el) => { if (el) frames.set(item.slot, el); else frames.delete(item.slot) }"
            :name="`avalon-table-${item.slot}`" :src="item.src" :title="`第 ${item.slot} 格`"
            :width="box.w" :height="box.h" :style="{ transform: `scale(${zoom})` }"
          ></iframe>
        </div>
      </div>
    </div>
  </section>
</template>

<style>
.table-page { width: 100%; padding: 12px; display: flex; flex-direction: column; gap: 8px; overflow: auto; }
.table-page .play-title { color: var(--gold); }
.table-page > .play-meta { color: var(--gold-soft); }
.table-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; color: var(--parch); font-size: 14px; }
.table-bar label { display: inline-flex; align-items: center; gap: 6px; }
.table-bar select { min-height: 32px; padding: 0 8px; border: 0; border-radius: 2px; background: var(--lacquer); box-shadow: inset 0 0 0 1px var(--gold-deep); color: var(--parch); }
.table-bar .play-button.quiet { color: var(--parch); box-shadow: inset 0 0 0 1.5px var(--gold-soft); }
.table-message { margin: 0; color: var(--parch); font-weight: 700; }
.table-grid { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
.table-seat { display: flex; flex-direction: column; gap: 4px; }
.table-seat-head { display: flex; justify-content: space-between; gap: 6px; color: var(--gold-soft); font-size: 12px; }
.table-seat-head strong { color: var(--parch); }
.table-frame { overflow: hidden; border: 1px solid var(--gold-deep); background: var(--hall); }
.table-frame iframe { border: 0; transform-origin: 0 0; display: block; }
</style>
