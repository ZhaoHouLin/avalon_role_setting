// Automated check that the role card stays open while it is held, wherever the finger lands.
//
//   node tests/e2e/hold-card-stays.mjs <generated site dir> [chrome path]
//
// Built the same way as notes-stay-local.mjs (NUXT_APP_BASE_URL=/avalon_role_setting/,
// NUXT_PUBLIC_MULTIPLAYER_API=https://rooms.example); the room server is a fake inside the page.
// A finger presses the lower third of the card and wanders a few pixels while it opens; the card must
// stay open, then close on release. Again with the system asking for reduced motion.
// It stops on its own when the machine has less than 600 MB of memory available.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { dealRoles } from '../../app/utils/avalon.js'

const [SITE, CHROME = 'google-chrome'] = process.argv.slice(2)
if (!SITE || !existsSync(join(SITE, 'play'))) {
  console.error('用法：node tests/e2e/hold-card-stays.mjs <nuxt generate 的輸出目錄> [chrome 路徑]')
  process.exit(2)
}
const BASE = '/avalon_role_setting/'
const API = 'https://rooms.example'
const CODE = 'ABCD2345'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(!!ok)
  console.log(`${ok ? '過' : '不過'} ${name}${!ok && detail ? `  ${detail}` : ''}`)
}

// Five players, seat 1 is this phone, the first leader is choosing.
const roles = dealRoles(5, (() => { let x = 11; return () => (x = (x * 9301 + 49297) % 233280) / 233280 })())
const players = [1, 2, 3, 4, 5].map((seat) => ({ id: `p-${seat}`, name: `玩家${seat}`, ready: true, isHost: seat === 1 }))
const view = {
  roomCode: CODE, phase: 'playing', table: 'round', players, playerId: 'p-1', role: roles[0],
  game: {
    id: 'g-1', step: 1, stage: 'team', quest: 1, leader: 2, rejects: 0, teamSize: 2, failsNeeded: 1, team: [],
    voted: [], played: [], myVote: null, myCard: null, history: [], results: [], canAssassinate: false, ended: null, roles: null
  }
}
const fake = `(() => {
  const API = ${JSON.stringify(API)}, CODE = ${JSON.stringify(CODE)}
  const view = ${JSON.stringify(view)}
  const live = () => ({ presence: ['online', 'online', 'online', 'online', 'online'], skip: { host: Date.now() + 180000, anyone: Date.now() + 360000 }, notices: [], claims: [] })
  localStorage.setItem('avalon-seat:' + CODE, JSON.stringify({ token: 't'.repeat(64), playerId: 'p-1' }))
  localStorage.setItem('avalon-seat:last', CODE)
  let socket = null
  const push = () => socket?.onmessage?.({ data: JSON.stringify({ type: 'state', now: Date.now(), state: view, live: live() }) })
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith(API)) return realFetch(input, init)
    const path = url.slice(API.length)
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
    const { playerId, role, game, ...room } = view
    if (path === '/api/rooms/' + CODE) return reply(200, room)
    if (path === '/api/rooms/' + CODE + '/me') return reply(200, view)
    return reply(404, { error: 'Not found' })
  }
  window.WebSocket = class {
    constructor(url) { this.url = String(url); this.readyState = 0; socket = this; setTimeout(() => { this.readyState = 1; this.onopen?.({}) }, 20) }
    send(text) {
      if (text === 'ping') return setTimeout(() => this.onmessage?.({ data: 'pong' }), 5)
      if (JSON.parse(text).type === 'hello') setTimeout(push, 20)
    }
    close() { this.readyState = 3 }
  }
})()`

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

const profile = mkdtempSync(join(tmpdir(), 'avalon-hold-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--disable-extensions', '--disable-background-networking', '--disable-sync', 'about:blank'], { stdio: 'ignore' })
let finished = false
function finish(code) {
  if (finished) return
  finished = true
  clearInterval(guard)
  try { chrome.kill('SIGKILL') } catch { /* already gone */ }
  server.close()
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }) } catch { /* left for the system */ } process.exit(code) }, 300)
}
const available = () => { try { return Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024 } catch { return Infinity } }
const guard = setInterval(() => { if (available() < 600) { console.log('可用記憶體低於 600 MB，停下來'); finish(75) } }, 200)

let port = null
for (let i = 0; i < 100 && !port; i += 1) {
  try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n') } catch { await sleep(100) }
}
if (!port) { console.log('Chrome 沒有啟動'); finish(1) }
const socket = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let nextId = 1
const waiting = new Map()
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  if (message.id && waiting.has(message.id)) {
    const { resolve, reject } = waiting.get(message.id); waiting.delete(message.id)
    message.error ? reject(new Error(message.error.message)) : resolve(message.result)
  }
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
const open = () => evaluate('!!document.querySelector(".hold-card .revealed-art")')
const mouse = (type, x, y, buttons) => page('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 })

// Press the lower third of the covered card, wander a few pixels while it opens, then let go.
async function holdLow(label) {
  await evaluate(`document.querySelector('#tab-role').click(); document.querySelector('.hold-card').scrollIntoView({ block: 'center' }); true`)
  await sleep(300)
  const box = await evaluate(`(() => { const r = document.querySelector('.hold-card').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * 0.75, h: r.height } })()`)
  await mouse('mousePressed', box.x, box.y, 1)
  const seen = []
  for (let i = 0; i < 12; i += 1) {
    await mouse('mouseMoved', box.x + (i % 2 ? 3 : -3), box.y + (i % 3) - 1, 1)
    await sleep(40)
    seen.push(await open())
  }
  await sleep(300)
  const stillOpen = await open()
  check(`${label}：按在卡片下方三分之一，打開時手指小幅移動，卡片一直開著`, seen.every(Boolean) && stillOpen, JSON.stringify(seen))
  await mouse('mouseReleased', box.x, box.y, 0)
  await sleep(200)
  check(`${label}：放開就蓋回，角色圖從頁面移除`, !(await open()) && (await evaluate('document.querySelectorAll(\'img[src*=".webp"]\').length')) === 0)
}

try {
  await page('Page.enable')
  await page('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page('Page.addScriptToEvaluateOnNewDocument', { source: fake })
  await page('Page.navigate', { url: `${ORIGIN}${BASE}play/?room=${CODE}` })
  await until(`!!document.querySelector('#tab-role') && !!document.querySelector('.hold-card')`, '遊戲畫面和角色卡')
  await holdLow('一般')
  await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await sleep(200)
  await holdLow('減少動態')
} catch (error) {
  check('流程沒有中斷', false, error.message)
}
console.log(`按住看身分：共 ${results.length} 項，不過 ${results.filter((ok) => !ok).length} 項`)
finish(results.every(Boolean) ? 0 : 1)
