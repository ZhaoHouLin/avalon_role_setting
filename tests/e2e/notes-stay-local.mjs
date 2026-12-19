// Automated check that guesses written on the table never leave the phone.
//
//   node tests/e2e/notes-stay-local.mjs <generated site dir> [chrome path] [--self-test-leak]
//
// With --self-test-leak the page is made to send its notes over HTTP and over the live connection to
// the room server, and over HTTP and a WebSocket to another host; the check has to fail: that shows
// it would catch a real leak.
//
// The site dir is the output of `nuxt generate` built with
// NUXT_APP_BASE_URL=/avalon_role_setting/ and NUXT_PUBLIC_MULTIPLAYER_API=https://rooms.example.
// A headless Chrome opens the real play page; the room server is replaced inside the page by a fake
// that answers like the real one and records every request and live message the page sends.
// Notes are written, a vote is sent, the page is reloaded and the room goes back to the lobby;
// then nothing the page sent may carry a note, and the page may have talked to no other host.
// Chrome's own record is read too: every request, every WebSocket opened and every frame sent on one.
// It stops on its own when the machine has less than 600 MB of memory available.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { dealRoles } from '../../app/utils/avalon.js'

const SELF_TEST = process.argv.includes('--self-test-leak')
const [SITE, CHROME = 'google-chrome'] = process.argv.slice(2).filter((arg) => arg !== '--self-test-leak')
if (!SITE || !existsSync(join(SITE, 'play'))) {
  console.error('用法：node tests/e2e/notes-stay-local.mjs <nuxt generate 的輸出目錄> [chrome 路徑]')
  process.exit(2)
}
const BASE = '/avalon_role_setting/'
const API = 'https://rooms.example'
const CODE = 'ABCD2345'
const NOTES = { 2: 'merlin', 3: 'evil' }
// Words a note could show up as, in any request or message.
const NOTE_WORDS = ['merlin', 'evil', '梅林', '壞人', 'avalon-notes', '"notes"']
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(!!ok)
  console.log(`${ok ? '過' : '不過'} ${name}${!ok && detail ? `  ${detail}` : ''}`)
}

// --- the room this phone is in: five players, seat 1 is this phone, a vote is open ---
const roles = dealRoles(5, (() => { let x = 7; return () => (x = (x * 9301 + 49297) % 233280) / 233280 })())
const players = [1, 2, 3, 4, 5].map((seat) => ({ id: `p-${seat}`, name: `玩家${seat}`, ready: true, isHost: seat === 1 }))
const view = {
  roomCode: CODE, phase: 'playing', table: 'round', players, playerId: 'p-1', role: roles[0],
  game: {
    id: 'g-1', step: 4, stage: 'vote', quest: 1, leader: 2, rejects: 0, teamSize: 2, failsNeeded: 1, team: [2, 3],
    voted: [], played: [], myVote: null, myCard: null, history: [], results: [], canAssassinate: false, ended: null, roles: null
  }
}
const lobby = {
  roomCode: CODE, phase: 'lobby', table: 'round', players: players.map((p) => ({ ...p, ready: false })), playerId: 'p-1', role: null, game: null
}

// Runs in the page before its own scripts, on every load.
const fake = `(() => {
  const API = ${JSON.stringify(API)}, CODE = ${JSON.stringify(CODE)}
  const view = ${JSON.stringify(view)}
  const out = window.__out = []
  const live = () => ({ presence: ['online', 'online', 'online', 'online', 'online'], skip: { host: Date.now() + 180000, anyone: Date.now() + 360000 }, notices: [], claims: [] })
  if (!localStorage.getItem('avalon-seat:' + CODE)) {
    localStorage.setItem('avalon-seat:' + CODE, JSON.stringify({ token: 't'.repeat(64), playerId: 'p-1' }))
    localStorage.setItem('avalon-seat:last', CODE)
  }
  let socket = null
  window.__push = (state) => socket?.onmessage?.({ data: JSON.stringify({ type: 'state', now: Date.now(), state, live: live() }) })
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith(API)) return realFetch(input, init)
    const method = (init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : ''
    out.push({ kind: 'http', method, url, body, headers: JSON.stringify(init.headers || {}) })
    const path = url.slice(API.length)
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
    const { playerId, role, game, ...room } = view
    if (method === 'GET' && path === '/api/rooms/' + CODE) return reply(200, room)
    if (method === 'GET' && path === '/api/rooms/' + CODE + '/me') return reply(200, view)
    if (method === 'POST' && path === '/api/rooms/' + CODE + '/vote') {
      const sent = JSON.parse(body)
      view.game = { ...view.game, myVote: sent.approve, voted: [1] }
      setTimeout(() => window.__push(view), 50)
      return reply(200, view)
    }
    return reply(404, { error: 'Not found' })
  }
  const RealSocket = window.WebSocket
  window.WebSocket = class {
    constructor(url) {
      if (!String(url).startsWith(API.replace(/^http/, 'ws'))) return new RealSocket(url)
      this.url = String(url); this.readyState = 0; socket = this
      out.push({ kind: 'ws-open', url: this.url })
      setTimeout(() => { this.readyState = 1; this.onopen?.({}) }, 20)
    }
    send(text) {
      out.push({ kind: 'ws', url: this.url, body: String(text) })
      if (text === 'ping') return setTimeout(() => this.onmessage?.({ data: 'pong' }), 5)
      if (JSON.parse(text).type === 'hello') setTimeout(() => window.__push(view), 20)
    }
    close() { this.readyState = 3 }
  }
})()`

// --- a static server for the generated site ---
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' }
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (!path.startsWith(BASE)) { res.writeHead(404); return res.end() }
  let file = normalize(join(SITE, path.slice(BASE.length)))
  if (!file.startsWith(normalize(SITE))) { res.writeHead(403); return res.end() }
  try { if (statSync(file).isDirectory()) file = join(file, 'index.html') } catch { /* answered below */ }
  try {
    const data = readFileSync(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(data)
  } catch { res.writeHead(404); res.end() }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const ORIGIN = `http://127.0.0.1:${server.address().port}`

// --- another host, for the self-test to leak to: takes any request and opens any WebSocket ---
const upgraded = []
const elsewhere = createServer((req, res) => {
  res.writeHead(204, { 'Access-Control-Allow-Origin': '*' })
  res.end()
})
elsewhere.on('upgrade', (req, sock) => {
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  sock.on('error', () => {})
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  upgraded.push(sock)
})
await new Promise((resolve) => elsewhere.listen(0, '127.0.0.2', resolve))
const ELSEWHERE = `127.0.0.2:${elsewhere.address().port}`

// --- headless Chrome over the DevTools protocol ---
const profile = mkdtempSync(join(tmpdir(), 'avalon-notes-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--metrics-recording-only', 'about:blank'], { stdio: 'ignore' })
let finished = false
function finish(code) {
  if (finished) return
  finished = true
  clearInterval(guard)
  try { chrome.kill('SIGKILL') } catch { /* already gone */ }
  for (const sock of upgraded) sock.destroy()
  server.close()
  elsewhere.close()
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }) } catch { /* left for the system */ } process.exit(code) }, 300)
}
// Memory guard: below 600 MB available, stop at once.
const available = () => { try { return Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024 } catch { return Infinity } }
let lowest = available()
const guard = setInterval(() => {
  const now = available(); lowest = Math.min(lowest, now)
  if (now < 600) { console.log(`可用記憶體剩 ${Math.round(now)} MB，低於 600 MB，停下來`); finish(75) }
}, 200)

let port = null
for (let i = 0; i < 100 && !port; i += 1) {
  try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n') } catch { await sleep(100) }
}
if (!port) { console.log('Chrome 沒有啟動'); finish(1) }
const socket = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let nextId = 1
const waiting = new Map()
const events = []
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  if (message.id && waiting.has(message.id)) {
    const { resolve, reject } = waiting.get(message.id); waiting.delete(message.id)
    message.error ? reject(new Error(message.error.message)) : resolve(message.result)
  } else if (message.method) events.push(message)
}
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = nextId++
  waiting.set(id, { resolve, reject })
  socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
})
const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
const page = (method, params) => send(method, params, sessionId)
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}
const until = async (expression, what, ms = 15000) => {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return
    await sleep(100)
  }
  throw new Error(`等不到：${what}`)
}
const click = async (selector, text) => {
  const done = await evaluate(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.offsetParent !== null && !e.disabled); const el = ${text ? `all.find((e) => e.innerText.trim() === ${JSON.stringify(text)})` : 'all[0]'}; if (!el) return false; el.click(); return true })()`)
  if (!done) throw new Error(`找不到 ${selector} ${text ?? ''}`)
  await sleep(150)
}
const shownNotes = () => evaluate(`[...document.querySelectorAll('.seat-card')].map((e) => e.querySelector('.seat-note')?.innerText.trim() ?? '')`)
const saved = () => evaluate(`localStorage.getItem('avalon-notes:${CODE}')`)

try {
  await page('Page.enable')
  await page('Network.enable')
  await page('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true })
  await page('Page.addScriptToEvaluateOnNewDocument', { source: fake })
  await page('Page.navigate', { url: `${ORIGIN}${BASE}play/?room=${CODE}` })
  await until(`!!document.querySelector('#tab-table') && document.querySelectorAll('.seat-card').length === 5`, '桌子和 5 個座位')
  await click('#tab-table')

  await evaluate(`document.querySelectorAll('.seat-card')[1].click()`); await sleep(150)
  await click('.note-picker .pick-button', '梅林')
  await evaluate(`document.querySelectorAll('.seat-card')[2].click()`); await sleep(150)
  await click('.note-picker .pick-button', '壞人')
  check('筆記記上了：2 號「猜 梅林」、3 號「猜 壞人」', JSON.stringify(await shownNotes()) === JSON.stringify(['', '猜 梅林', '猜 壞人', '', '']), JSON.stringify(await shownNotes()))
  const record = JSON.parse(await saved() ?? 'null')
  check('筆記只存在這支手機：座位、這一場的編號、步數、進度和猜測，沒有角色', JSON.stringify(record) === JSON.stringify({ player: 'p-1', game: 'g-1', step: 4, progress: 0, notes: NOTES }), JSON.stringify(record))

  if (SELF_TEST) {
    await evaluate(`fetch('${API}/api/rooms/${CODE}/ready', { method: 'POST', body: localStorage.getItem('avalon-notes:${CODE}') })`)
    await evaluate(`new WebSocket('${API.replace(/^http/, 'ws')}/x').send(localStorage.getItem('avalon-notes:${CODE}'))`)
    await evaluate(`fetch('http://${ELSEWHERE}/leak', { method: 'POST', body: localStorage.getItem('avalon-notes:${CODE}') }).catch(() => {})`)
    await evaluate(`new Promise((done) => { const s = new WebSocket('ws://${ELSEWHERE}/leak'); s.onopen = () => { s.send(localStorage.getItem('avalon-notes:${CODE}')); setTimeout(done, 300) }; s.onerror = () => done() })`)
  }
  await click('.game-act button', '贊成')
  await click('.game-act button', '確定送出')
  await until(`document.body.innerText.includes('你投了贊成')`, '投票送出')

  // What the page sent so far; a reload starts the page's own list again.
  const before = await evaluate('window.__out')
  await page('Page.reload')
  await until(`document.querySelectorAll('.seat-card').length === 5`, '重新整理後的桌子')
  await click('#tab-table')
  await until(`document.querySelectorAll('.seat-note').length === 2`, '重新整理後的筆記')
  check('重新整理後筆記還在', JSON.stringify(await shownNotes()) === JSON.stringify(['', '猜 梅林', '猜 壞人', '', '']))

  await evaluate(`window.__push(${JSON.stringify(lobby)})`)
  await until(`document.body.innerText.includes('準備好了')`, '回到大廳')
  check('回到大廳（再玩一場）筆記就從這支手機刪掉', (await saved()) === null)

  const sent = [...before, ...(await evaluate('window.__out'))]
  const http = sent.filter((item) => item.kind === 'http')
  const ws = sent.filter((item) => item.kind === 'ws')
  check(`送出的東西有記到：${http.length} 個請求、${ws.length} 則即時訊息`, http.some((item) => item.method === 'POST' && item.url.endsWith('/vote')) && ws.filter((item) => item.body.includes('"hello"')).length >= 2)
  check('投票請求只帶步數和贊成反對', http.filter((item) => item.method === 'POST').every((item) => item.body === JSON.stringify({ step: 4, approve: true })), JSON.stringify(http.filter((item) => item.method === 'POST')))
  const leaks = sent.filter((item) => NOTE_WORDS.some((word) => `${item.url} ${item.body ?? ''} ${item.headers ?? ''}`.includes(word)))
  check('所有請求和即時訊息裡都沒有筆記內容', leaks.length === 0, JSON.stringify(leaks))
  // Whatever the fake did not see: the page's own network, as Chrome saw it.
  const requests = events.filter((event) => event.method === 'Network.requestWillBeSent').map((event) => event.params.request)
  const foreign = requests.filter((request) => !request.url.startsWith(ORIGIN) && !request.url.startsWith('data:'))
  check(`頁面沒有連到別的地方：${requests.length} 個請求都在本機站`, foreign.length === 0, JSON.stringify(foreign.map((request) => request.url)))
  check('頁面自己的請求也沒有帶筆記', requests.every((request) => !NOTE_WORDS.some((word) => `${request.url} ${request.postData ?? ''}`.includes(word))))
  // WebSockets the page opened itself (the room server's live connection is the fake's, not Chrome's).
  const opened = events.filter((event) => event.method === 'Network.webSocketCreated').map((event) => event.params.url)
  check(`頁面沒有開別的即時連線：開了 ${opened.length} 條`, opened.length === 0, JSON.stringify(opened))
  const frames = events.filter((event) => event.method === 'Network.webSocketFrameSent').map((event) => event.params.response?.payloadData ?? '')
  check(`即時連線送出的內容沒有筆記：${frames.length} 則`, frames.every((data) => !NOTE_WORDS.some((word) => data.includes(word))), JSON.stringify(frames))
} catch (error) {
  check('流程沒有中斷', false, error.message)
}
console.log(`筆記沒送出去：共 ${results.length} 項，不過 ${results.filter((ok) => !ok).length} 項；可用記憶體最低 ${Math.round(lowest)} MB`)
finish(results.every(Boolean) ? 0 : 1)
