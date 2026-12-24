// Automated check that a player can leave a game in progress, and come back on the same phone.
//
//   node tests/e2e/leave-game.mjs <generated site dir> [chrome path] [screenshot dir]
//
// Built the same way as notes-stay-local.mjs (NUXT_APP_BASE_URL=/avalon_role_setting/,
// NUXT_PUBLIC_MULTIPLAYER_API=https://rooms.example); the room server is a fake inside the page.
// "離開這局" asks again first; only "確定離開" sends the leave, which the room answers by closing the
// connection. The seat stays on this phone, and "回到這一局" connects again. Phone and desktop.
// It stops on its own when the machine has less than 600 MB of memory available.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { dealRoles } from '../../app/utils/avalon.js'

const [SITE, CHROME = 'google-chrome', SHOTS = ''] = process.argv.slice(2)
if (!SITE || !existsSync(join(SITE, 'play'))) {
  console.error('用法：node tests/e2e/leave-game.mjs <nuxt generate 的輸出目錄> [chrome 路徑] [截圖目錄]')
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
const roles = dealRoles(5, (() => { let x = 13; return () => (x = (x * 9301 + 49297) % 233280) / 233280 })())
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
  const out = window.__out = { posts: [], hellos: 0 }
  const push = () => socket?.onmessage?.({ data: JSON.stringify({ type: 'state', now: Date.now(), state: view, live: live() }) })
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith(API)) return realFetch(input, init)
    const path = url.slice(API.length)
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
    const { playerId, role, game, ...room } = view
    if ((init.method || 'GET').toUpperCase() === 'POST') {
      out.posts.push({ path, token: String((init.headers || {}).Authorization || '') })
      if (path === '/api/rooms/' + CODE + '/leave') {
        // The room closes this seat's connections when it leaves.
        const s = socket
        setTimeout(() => { if (s) { s.readyState = 3; s.onclose?.({ code: 4000, reason: 'Left the room' }) } }, 30)
        return reply(200, {})
      }
    }
    if (path === '/api/rooms/' + CODE) return reply(200, room)
    if (path === '/api/rooms/' + CODE + '/me') return reply(200, view)
    return reply(404, { error: 'Not found' })
  }
  window.WebSocket = class {
    constructor(url) { this.url = String(url); this.readyState = 0; socket = this; setTimeout(() => { this.readyState = 1; this.onopen?.({}) }, 20) }
    send(text) {
      if (text === 'ping') return setTimeout(() => this.onmessage?.({ data: 'pong' }), 5)
      if (JSON.parse(text).type === 'hello') { out.hellos += 1; setTimeout(push, 20) }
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

const profile = mkdtempSync(join(tmpdir(), 'avalon-leave-'))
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
const text = () => evaluate('document.body.innerText')
const button = (label) => evaluate(`(() => { const b = [...document.querySelectorAll('button, a')].find((x) => x.offsetParent !== null && x.innerText.replace(/\\s+/g, '').includes(${JSON.stringify(label)})); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true })()`)
const shot = async (name) => {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await sleep(400)
  const { data } = await page('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
}

async function round(label, metrics) {
  await page('Emulation.setDeviceMetricsOverride', metrics)
  await page('Page.navigate', { url: `${ORIGIN}${BASE}play/?room=${CODE}` })
  await until(`!!document.querySelector('.game')`, '遊戲畫面')
  await sleep(500)
  const posts = () => evaluate('window.__out.posts.length')
  check(`${label}：遊戲中看得到「離開這局」`, await button('離開這局'))
  await sleep(300)
  check(`${label}：先問一次，還沒送出離開`, /確定離開/.test(await text()) && (await posts()) === 0)
  await shot(`離開這局-確認-${label}`)
  check(`${label}：按「不離開」就收起來，沒有送出`, (await button('不離開')) && (await posts()) === 0 && !/確定離開/.test(await text()))
  await button('離開這局'); await sleep(300)
  await button('確定離開')
  await until(`/你離開了這一局/.test(document.body.innerText)`, '離開後的畫面')
  const sent = await evaluate('window.__out.posts')
  check(`${label}：確定後送出一次離開，帶這個座位的憑證`, sent.length === 1 && sent[0].path.endsWith('/leave') && sent[0].token === 'Bearer ' + 't'.repeat(64), JSON.stringify(sent))
  check(`${label}：憑證還留在這支手機`, (await evaluate(`localStorage.getItem('avalon-seat:${CODE}')`)) !== null)
  await shot(`離開這局-已離開-${label}`)
  const hellosBefore = await evaluate('window.__out.hellos')
  check(`${label}：按「回到這一局」`, await button('回到這一局'))
  await until(`!!document.querySelector('.game') && window.__out.hellos > ${hellosBefore}`, '回到遊戲')
  check(`${label}：用同一個座位連回來，回到遊戲畫面`, !/你離開了這一局/.test(await text()))
}

try {
  await page('Page.enable')
  await page('Page.addScriptToEvaluateOnNewDocument', { source: fake })
  await round('手機', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await round('桌機', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
} catch (error) {
  check('流程沒有中斷', false, error.message)
}
console.log(`離開這局：共 ${results.length} 項，不過 ${results.filter((ok) => !ok).length} 項`)
finish(results.every(Boolean) ? 0 : 1)
