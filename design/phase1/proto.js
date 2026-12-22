// Phase 1 prototype. The rules and the table come from the site's own modules; the room is made up.
import { LANCELOT_NAMES, LANCELOT_NOTES, LANCELOT_VARIANTS, OPTION_NAMES, OPTIONAL_ROLES, ROLES, roleList } from '../../app/utils/avalon.js'
import { noteOptions, seatPositions } from '../../app/utils/table-view.js'
import { roleArtFile } from '../../app/utils/role-art.js'

const ROLE_DIR = '../../public/roles/'
const query = new URLSearchParams(location.search)
const desktop = () => matchMedia('(min-width: 1024px)').matches

// A made-up room: seven friends, this phone is seat 4 and leads the second quest.
const players = ['小安', '阿哲', '美玲', '志豪', '佩君', '大熊', 'Kiki'].map((name, index) => ({ seat: index + 1, name }))
const me = 4
const myRole = { ...ROLES.merlin, seat: me }
const knows = '你知道的人：阿哲、佩君、Kiki'
const lastVote = { 1: false, 2: true, 3: true, 4: false, 5: true, 6: false, 7: false }
const state = {
  screen: query.get('screen') ?? 'table',
  shape: query.get('shape') ?? 'round',
  roles: ['percival', 'morgana', 'lancelot'],
  lancelot: 1,
  lady: true,
  tapMode: 'pick',
  picked: [2, 4],
  teamSize: 3,
  notes: { 3: 'evil', 6: 'good' },
  noteSeat: 0,
  full: '',
  held: false
}
const SIDE = { percival: ['正義', 'good'], morgana: ['邪惡', 'evil'], mordred: ['邪惡', 'evil'], oberon: ['邪惡', 'evil'], lancelot: ['一好一壞', 'both'] }
const options = noteOptions(players.length)
const shortOf = Object.fromEntries(options.map((option) => [option.id, option.short]))
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function consoleStrip() {
  if (state.screen === 'setup') {
    return `<header class="console console-setup">
      <div class="console-brand"><b>阿瓦隆</b><span>房碼 <span class="led led-room">4821</span></span></div>
      <div class="console-line"><span>房主 <strong>志豪</strong></span><span>已準備 <strong>5 ／ 7</strong></span></div>
      <div class="console-big"><span class="led">7</span><small>人入座</small></div>
    </header>`
  }
  const slots = [{ t: '成', c: 'done win' }, { t: state.teamSize, c: 'now' }, { t: 4, c: '' }, { t: 3, c: '' }, { t: 4, c: '' }]
  return `<header class="console">
    <div class="console-brand"><b>阿瓦隆</b><span>房碼 <span class="led led-room">4821</span></span></div>
    <div class="console-track" aria-label="五次任務：第 1 次成功，現在第 2 次，要 ${state.teamSize} 人">${slots.map((s) => `<span class="quest-slot ${s.c}">${s.t}</span>`).join('')}</div>
    <div class="console-meta">
      <div class="console-big"><span class="led">${state.teamSize}</span><small>人出任務</small></div>
      <div class="reject-row" aria-label="否決 1 次，滿 5 次邪惡獲勝">否決 <i class="on"></i><i></i><i></i><i></i><i></i></div>
    </div>
    <div class="console-line"><span>隊長 <strong>志豪（你）</strong></span><span>湖中女神 <strong>佩君</strong></span></div>
    <p class="console-vote">上一輪 <strong>美玲</strong> 的隊伍：<strong>3 贊成、4 反對</strong>，沒通過。座位下的贊成／反對就是那一輪的票。</p>
  </header>`
}

function seatTile(player, spot) {
  const seat = player.seat
  const picked = state.picked.includes(seat)
  const vote = lastVote[seat]
  const tags = [
    seat === me ? '<span class="chip you">你</span>' : '',
    seat === me ? '<span class="chip leader">隊長</span>' : '',
    seat === 5 ? '<span class="chip lady">湖中女神</span>' : '',
    `<span class="chip ${vote ? 'approve' : 'reject'}">${vote ? '贊成' : '反對'}</span>`
  ].join('')
  const note = state.notes[seat] ? `<span class="pencil">${shortOf[state.notes[seat]]}？</span>` : ''
  const dx = 50 - spot.x
  const dy = 50 - spot.y
  const len = Math.hypot(dx, dy) || 1
  return `<button class="seat${picked ? ' picked' : ''}${seat === me ? ' me' : ''}" data-seat="${seat}" style="left:${spot.x}%;top:${spot.y}%;--dx:${(dx / len * 16).toFixed(1)}px;--dy:${(dy / len * 16).toFixed(1)}px" aria-pressed="${picked}" aria-label="${esc(player.name)}${picked ? '，已選' : ''}">
    <span class="tile">${esc(player.name)}${picked ? '<small class="tile-mark">出任務</small>' : ''}</span><span class="seat-tags">${tags}</span>${note}</button>`
}

function tablePage() {
  const spots = seatPositions(players.length, state.shape)
  const missing = state.teamSize - state.picked.length
  const pickNote = missing > 0 ? `還差 ${missing} 人` : missing < 0 ? `多選了 ${-missing} 人` : '人數剛好'
  const noteName = players[state.noteSeat - 1]?.name
  return `<section class="page page-table" id="page-table" ${state.screen === 'table' || desktop() ? '' : 'hidden'}>
    <div class="stage-row">
      <h2>選 ${state.teamSize} 人出任務</h2>
      <div class="tap-mode" role="group" aria-label="點座位要做什麼">
      <span>點座位：</span>
      <button class="tile${state.tapMode === 'pick' ? '' : ' flat'}" data-mode="pick" aria-pressed="${state.tapMode === 'pick'}">選人</button>
      <button class="tile${state.tapMode === 'note' ? '' : ' flat'}" data-mode="note" aria-pressed="${state.tapMode === 'note'}">記筆記</button>
      </div>
    </div>
    <div class="table-box">
      <div class="table-felt ${state.shape}"><div class="table-panel${state.picked.length === state.teamSize ? ' full' : ''}" aria-hidden="true"><span>組隊</span><b class="led">${state.picked.length}／${state.teamSize}</b><small>${state.picked.length === state.teamSize ? '滿了' : pickNote}</small></div></div>
      ${players.map((player, index) => seatTile(player, spots[index])).join('')}
    </div>
    <div class="dock${state.tapMode === 'note' && state.noteSeat ? ' notes' : ''}">${state.tapMode === 'note' && state.noteSeat ? `<div class="note-picker">
      <h3>我猜 ${esc(noteName)} 是</h3>
      <div class="note-options">${options.map((option) => `<button class="tile${state.notes[state.noteSeat] === option.id ? '' : ' flat'}" data-note="${option.id}" aria-pressed="${state.notes[state.noteSeat] === option.id}">${option.label}</button>`).join('')}</div>
    </div>` : `<div class="pick-bar">
      <p class="pick-count" role="status">已選 ${state.picked.length} ／ 需要 ${state.teamSize} · ${pickNote}</p>
      <button class="tile tile-button go" ${state.picked.length === state.teamSize ? '' : 'disabled'}>送出隊伍</button>
      ${state.full ? `<p class="pick-full" role="alert">${state.full}</p>` : ''}
    </div>`}</div>
    <p class="table-help">直接點桌上的座位選人（可以選自己），再點一次取消；選好在桌子下面按「送出隊伍」</p>
    <p class="meta">點別人的座位可以記下你猜他是什麼。筆記只存在這支手機，不會送出去</p>
  </section>`
}

function rolePage() {
  const hidden = state.screen === 'role' || desktop() ? '' : 'hidden'
  if (!state.held) {
    return `<section class="page page-role" id="page-role" ${hidden}>
      <div class="role-stage">
        <button class="hold-tile down tile-back" id="hold" aria-pressed="false" aria-label="按住查看你的身分">
          <img src="${ROLE_DIR}sealed.svg" alt="" draggable="false">
        </button>
        <div class="hold-copy"><h2>按住查看<em>你的身分</em></h2><p>確認旁人看不見螢幕。放開就會蓋回去。</p></div>
      </div>
    </section>`
  }
  const side = myRole.allegiance
  return `<section class="page page-role" id="page-role" ${hidden}>
    <div class="role-stage">
      <button class="hold-tile up tile" id="hold" aria-pressed="true">
        <div class="role-face-top"><span class="side-ink ${side}">${side === 'good' ? '亞瑟陣營' : '莫德雷德陣營'}</span><span>${esc(players[me - 1].name)}</span></div>
        <div class="portrait-frame"><img src="${ROLE_DIR}${roleArtFile(myRole.id, myRole.seat)}" alt="${myRole.name}角色圖" draggable="false"></div>
        <h1 class="role-name">${myRole.name}</h1>
        <p class="role-desc">${myRole.description}</p>
        <div class="knows"><b>你掌握的資訊</b><p>${knows}</p></div>
      </button>
      <p class="hold-hint">放開就蓋回去</p>
    </div>
  </section>`
}

function historyPage() {
  return `<section class="page page-history history" id="page-history" ${state.screen === 'history' || desktop() ? '' : 'hidden'}>
    <h2>紀錄</h2>
    <ol>
      <li><span class="tile win">成</span><span>第 1 次任務成功<small>小安、阿哲 出任務 · 2 張成功</small></span></li>
      <li><span class="tile lose">否</span><span>第 2 次任務 · 第 1 次組隊沒通過<small>美玲 選了 小安、美玲、大熊 · 3 贊成 4 反對</small></span></li>
      <li><span class="tile">選</span><span>第 2 次任務 · 第 2 次組隊<small>志豪 正在選人</small></span></li>
    </ol>
  </section>`
}

function setupPage() {
  const list = roleList(players.length, state.roles)
  const names = (side) => {
    const counts = new Map()
    for (const id of list.ids.filter((item) => ROLES[item].allegiance === side)) counts.set(id, (counts.get(id) ?? 0) + 1)
    return [...counts].map(([id, n]) => (n > 1 ? `${ROLES[id].name} ×${n}` : ROLES[id].name)).join('、')
  }
  const count = (side) => list.ids.filter((id) => ROLES[id].allegiance === side).length
  const lancelotOn = state.roles.includes('lancelot')
  return `<section class="page setup">
    <h2>桌子</h2>
    <p class="meta">建房時選，建好後不能改；每支手機看到同一張桌子</p>
    <div class="shape-pick">
      <button class="tile${state.shape === 'round' ? '' : ' flat'}" data-shape="round" aria-pressed="${state.shape === 'round'}"><span class="shape-swatch round"></span>圓桌</button>
      <button class="tile${state.shape === 'square' ? '' : ' flat'}" data-shape="square" aria-pressed="${state.shape === 'square'}"><span class="shape-swatch square"></span>方桌</button>
    </div>
    <h2>加入哪些角色</h2>
    <p class="meta">牌立起來就是加入，倒下就是不加</p>
    <div class="role-rack" role="group" aria-label="加入哪些角色">
      ${OPTIONAL_ROLES.map((id) => `<button class="tile${state.roles.includes(id) ? '' : ' flat'}" role="checkbox" aria-checked="${state.roles.includes(id)}" data-role="${id}"><b>${OPTION_NAMES[id].replace('（一好一壞）', '')}</b><small class="${SIDE[id][1]}">${SIDE[id][0]}</small></button>`).join('')}
      <p class="fixed-roles">梅林、刺客一定有；其他位置自動補「亞瑟的忠臣」和「莫德雷德的爪牙」</p>
    </div>
    ${lancelotOn ? `<h2>藍斯洛特怎麼玩</h2>
    <div role="radiogroup" aria-label="藍斯洛特怎麼玩">${LANCELOT_VARIANTS.map((v) => `<button class="tile option-row${state.lancelot === v ? '' : ' flat'}" role="radio" aria-checked="${state.lancelot === v}" data-lancelot="${v}"><span><strong>${LANCELOT_NAMES[v]}</strong><small>${LANCELOT_NOTES[v]}</small></span></button>`).join('')}</div>` : ''}
    <h2>規則</h2>
    <button class="tile option-row${state.lady ? '' : ' flat'}" role="switch" aria-checked="${state.lady}" data-lady><span><strong>湖中女神</strong><small>第 2、3、4 次任務後，拿著湖中女神的人可以查一個人是正義還是邪惡（7 人以上建議開）</small></span></button>
    <div class="summary" aria-live="polite">
      ${list.problem ? '' : `<p><span class="count">${count('good')}</span><span class="good-w">正義</span>：${names('good')}</p><p><span class="count">${count('evil')}</span><span class="evil-w">邪惡</span>：${names('evil')}</p>`}
      <p>湖中女神：${state.lady ? '開' : '不開'}${lancelotOn ? ` · 藍斯洛特：${LANCELOT_NAMES[state.lancelot]}` : ''}</p>
    </div>
    ${list.problem ? `<p class="problem" role="alert">${list.problem}</p>` : ''}
    <div class="setup-actions"><button class="tile tile-button">準備好了</button><button class="tile tile-button go" ${list.problem ? 'disabled' : ''}>開始</button></div>
  </section>`
}

function rack() {
  if (state.screen === 'setup') return ''
  const tabs = [['table', '桌子'], ['role', '我的角色'], ['history', '紀錄']]
  return `<nav class="rack" role="tablist" aria-label="切換畫面">${tabs.map(([id, label]) => `<button class="tile" role="tab" data-tab="${id}" aria-selected="${state.screen === id}">${label}</button>`).join('')}</nav>`
}

function render() {
  const main = state.screen === 'setup' ? setupPage() : tablePage() + rolePage() + historyPage()
  document.getElementById('app').innerHTML = consoleStrip() + `<main>${main}</main>` + rack()
  bindHold()
}

function bindHold() {
  const tile = document.getElementById('hold')
  if (!tile) return
  const show = (event) => { event.preventDefault(); if (!state.held) { state.held = true; render() } }
  tile.addEventListener('pointerdown', show)
  tile.addEventListener('keydown', (event) => { if (event.key === ' ' || event.key === 'Enter') show(event) })
  tile.addEventListener('contextmenu', (event) => event.preventDefault())
}
const hide = () => { if (state.held) { state.held = false; render() } }
for (const type of ['pointerup', 'pointercancel', 'blur', 'pagehide']) window.addEventListener(type, hide)
window.addEventListener('keyup', (event) => { if (event.key === ' ' || event.key === 'Enter') hide() })
document.addEventListener('visibilitychange', () => { if (document.hidden) hide() })

document.addEventListener('click', (event) => {
  const el = event.target.closest('button')
  if (!el) return
  const d = el.dataset
  if (d.tab) state.screen = d.tab
  else if (d.mode) { state.tapMode = d.mode; state.noteSeat = 0 }
  else if (d.seat) {
    const seat = Number(d.seat)
    if (state.tapMode === 'note') state.noteSeat = seat === me ? 0 : seat
    else if (state.picked.includes(seat)) { state.picked = state.picked.filter((s) => s !== seat); state.full = '' }
    else if (state.picked.length >= state.teamSize) {
      state.full = `已經選滿 ${state.teamSize} 人，先點已選的人取消`
      render()
      document.querySelector(`[data-seat="${seat}"]`)?.classList.add('shake')
      return
    } else state.picked = [...state.picked, seat]
  } else if (d.note) state.notes = { ...state.notes, [state.noteSeat]: d.note }
  else if (d.role) state.roles = state.roles.includes(d.role) ? state.roles.filter((r) => r !== d.role) : OPTIONAL_ROLES.filter((r) => r === d.role || state.roles.includes(r))
  else if (d.lancelot) state.lancelot = Number(d.lancelot)
  else if ('lady' in d) state.lady = !state.lady
  else if (d.shape) state.shape = d.shape
  else return
  render()
})

addEventListener('resize', render)
new MutationObserver(() => document.querySelector('.dock.notes')?.scrollIntoView({ block: 'end' })).observe(document.getElementById('app'), { childList: true })
render()
if (query.get('held') === '1') { state.held = true; render() }
if (query.get('note')) { state.tapMode = 'note'; state.noteSeat = Number(query.get('note')); render() }
