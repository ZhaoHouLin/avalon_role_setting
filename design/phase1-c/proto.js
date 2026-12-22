// Phase 1 prototype C: the dark fantasy canon. Rules and table come from the site's own modules; the room is made up.
import { LANCELOT_NAMES, LANCELOT_NOTES, LANCELOT_VARIANTS, OPTION_NAMES, OPTIONAL_ROLES, ROLES, roleList } from '../../app/utils/avalon.js'
import { noteOptions, seatPositions } from '../../app/utils/table-view.js'
import { roleArtFile } from '../../app/utils/role-art.js'

const ROLE_DIR = '../../public/roles/'
const query = new URLSearchParams(location.search)
const desktop = () => matchMedia('(min-width: 1024px)').matches

// Same made-up room as A and B: seven friends, this phone is seat 4 and leads the second quest.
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

function banner() {
  const seals = [['成', 'won'], [state.teamSize, 'now'], [4, ''], [3, ''], [4, '']]
  return `<header class="banner">
    <div class="banner-top"><h1>阿瓦隆</h1><span>房碼 <b>4821</b></span></div>
    <ol class="seals" aria-label="五次任務：第 1 次成功，現在第 2 次，要 ${state.teamSize} 人">${seals.map(([t, c]) => `<li class="seal ${c}">${t}</li>`).join('')}</ol>
    <p class="banner-meta"><span class="rejects" aria-label="否決 1 次，滿 5 次邪惡獲勝">否決 <i class="on"></i><i></i><i></i><i></i><i></i></span><span>隊長 <b>志豪（你）</b></span><span>湖中女神 <b>佩君</b></span></p>
    <p class="banner-vote">上一輪 <b>美玲</b> 的隊伍：<b>3 贊成、4 反對</b>，沒通過。盾牌下的贊成／反對就是那一輪的票。</p>
  </header>`
}

function shield(player, spot) {
  const seat = player.seat
  const picked = state.picked.includes(seat)
  const vote = lastVote[seat]
  const marks = [
    seat === me ? '<i class="mark you">你・隊長</i>' : '',
    seat === 5 ? '<i class="mark lady">湖中女神</i>' : '',
    `<i class="mark ${vote ? 'yes' : 'no'}">${vote ? '贊成' : '反對'}</i>`
  ].join('')
  const note = state.notes[seat] ? `<i class="note">${shortOf[state.notes[seat]]}？</i>` : ''
  return `<button class="knight${picked ? ' picked' : ''}" data-seat="${seat}" style="left:${spot.x}%;top:${spot.y}%" aria-pressed="${picked}" aria-label="${esc(player.name)}${picked ? '，已選' : ''}">
    <span class="shield"><b>${esc(player.name)}</b></span>${picked ? '<span class="ribbon">出任務</span>' : ''}<span class="marks">${marks}</span>${note}</button>`
}

function tablePage() {
  const spots = seatPositions(players.length, state.shape)
  const missing = state.teamSize - state.picked.length
  const pickNote = missing > 0 ? `還差 ${missing} 人` : missing < 0 ? `多選了 ${-missing} 人` : '人數剛好'
  const noting = state.tapMode === 'note' && state.noteSeat
  return `<section class="page page-table" ${state.screen === 'table' || desktop() ? '' : 'hidden'}>
    <div class="heading-row">
      <h2>選 ${state.teamSize} 人出任務</h2>
      <div class="pennants" role="group" aria-label="點座位要做什麼">
        <button data-mode="pick" aria-pressed="${state.tapMode === 'pick'}">選人</button>
        <button data-mode="note" aria-pressed="${state.tapMode === 'note'}">記筆記</button>
      </div>
    </div>
    <div class="hall-table">
      <div class="wood ${state.shape}"><img class="crest" src="crest.svg" alt="" draggable="false"></div>
      ${players.map((p, i) => shield(p, spots[i])).join('')}
    </div>
    ${noting ? `<div class="scroll notes">
      <h3>我猜 ${esc(players[state.noteSeat - 1].name)} 是</h3>
      <div class="note-options">${options.map((o) => `<button data-note="${o.id}" aria-pressed="${state.notes[state.noteSeat] === o.id}">${o.label}</button>`).join('')}</div>
      <p class="scroll-small">筆記只存在這支手機，不會送出去</p>
    </div>` : `<div class="scroll">
      <p class="scroll-count" role="status">已選 <b>${state.picked.length}</b> ／ 需要 <b>${state.teamSize}</b> · ${pickNote}</p>
      <button class="seal-button" ${state.picked.length === state.teamSize ? '' : 'disabled'}>送出隊伍</button>
      ${state.full ? `<p class="warn" role="alert">${state.full}</p>` : ''}
      <p class="scroll-small">直接點桌上的座位選人（可以選自己），再點一次取消；選好按「送出隊伍」</p>
    </div>`}
  </section>`
}

function rolePage() {
  const hidden = state.screen === 'role' || desktop() ? '' : 'hidden'
  if (!state.held) {
    return `<section class="page page-role" ${hidden}>
      <button class="letter" id="hold" aria-pressed="false" aria-label="按住查看你的身分">
        <span class="fold" aria-hidden="true"></span>
        <img class="wax" src="seal.svg" alt="" draggable="false">
        <span class="letter-copy"><b>按住查看你的身分</b><small>確認旁人看不見螢幕。放開就會蓋回去。</small></span>
      </button>
    </section>`
  }
  const side = myRole.allegiance
  return `<section class="page page-role" ${hidden}>
    <button class="letter open" id="hold" aria-pressed="true">
      <span class="break" aria-hidden="true"><img class="half l" src="seal.svg" alt=""><img class="half r" src="seal.svg" alt=""></span>
      <span class="allegiance ${side}">${side === 'good' ? '亞瑟陣營' : '莫德雷德陣營'}</span>
      <span class="arch"><img src="${ROLE_DIR}${roleArtFile(myRole.id, myRole.seat)}" alt="${myRole.name}角色圖" draggable="false"></span>
      <span class="role-name">${myRole.name}<small>${esc(players[me - 1].name)}</small></span>
      <span class="role-desc">${myRole.description}</span>
      <span class="secret"><b>你掌握的資訊</b>${knows}</span>
    </button>
  </section>`
}

function historyPage() {
  return `<section class="page page-history" ${state.screen === 'history' || desktop() ? '' : 'hidden'}>
    <h2>紀錄</h2>
    <ol class="ledger">
      <li><span class="seal won">成</span><span><b>第 1 次任務成功</b><small>小安、阿哲 出任務 · 2 張成功</small></span></li>
      <li><span class="seal lost">否</span><span><b>第 2 次任務・第 1 次組隊沒通過</b><small>美玲 選了 小安、美玲、大熊 · 3 贊成 4 反對</small></span></li>
      <li><span class="seal">選</span><span><b>第 2 次任務・第 2 次組隊</b><small>志豪 正在選人</small></span></li>
    </ol>
  </section>`
}

function ribbons() {
  const tabs = [['table', '桌子'], ['role', '我的角色'], ['history', '紀錄']]
  return `<nav class="ribbons" role="tablist" aria-label="切換畫面">${tabs.map(([id, label]) => `<button role="tab" data-tab="${id}" aria-selected="${state.screen === id}">${label}</button>`).join('')}</nav>`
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
  return `<section class="page page-setup">
    <header class="banner setup-banner"><div class="banner-top"><h1>阿瓦隆</h1><span>房碼 <b>4821</b></span></div>
      <p class="banner-meta"><span>房主 <b>志豪</b></span><span>已準備 <b>5 ／ 7</b></span><span><b>7</b> 人入座</span></p></header>
    <div class="charter">
      <h2>桌子</h2>
      <p class="hint">建房時選，建好後不能改；每支手機看到同一張桌子</p>
      <div class="shapes">
        <button data-shape="round" aria-pressed="${state.shape === 'round'}"><span class="wood mini round"></span>圓桌</button>
        <button data-shape="square" aria-pressed="${state.shape === 'square'}"><span class="wood mini square"></span>方桌</button>
      </div>
      <h2>加入哪些角色</h2>
      <p class="hint">梅林、刺客一定有；其他位置自動補「亞瑟的忠臣」和「莫德雷德的爪牙」</p>
      <ul class="roll">${OPTIONAL_ROLES.map((id) => `<li><button role="checkbox" aria-checked="${state.roles.includes(id)}" data-role="${id}"><span class="box" aria-hidden="true"></span><span class="roll-name">${OPTION_NAMES[id].replace('（一好一壞）', '')}</span><span class="roll-side ${SIDE[id][1]}">${SIDE[id][0]}</span></button></li>`).join('')}</ul>
      ${lancelotOn ? `<h2>藍斯洛特怎麼玩</h2>
      <ul class="roll" role="radiogroup" aria-label="藍斯洛特怎麼玩">${LANCELOT_VARIANTS.map((v) => `<li><button role="radio" aria-checked="${state.lancelot === v}" data-lancelot="${v}"><span class="diamond" aria-hidden="true"></span><span class="roll-text"><b>${LANCELOT_NAMES[v]}</b><small>${LANCELOT_NOTES[v]}</small></span></button></li>`).join('')}</ul>` : ''}
      <h2>規則</h2>
      <ul class="roll"><li><button role="switch" aria-checked="${state.lady}" data-lady><span class="box" aria-hidden="true"></span><span class="roll-text"><b>湖中女神</b><small>第 2、3、4 次任務後，拿著湖中女神的人可以查一個人是正義還是邪惡（7 人以上建議開）</small></span></button></li></ul>
      <div class="decree" aria-live="polite">${list.problem ? `<p class="warn" role="alert">${list.problem}</p>` : `<p><b class="good">正義 ${count('good')}</b>：${names('good')}</p><p><b class="evil">邪惡 ${count('evil')}</b>：${names('evil')}</p>`}
        <p class="small">湖中女神：${state.lady ? '開' : '不開'}${lancelotOn ? ` · 藍斯洛特：${LANCELOT_NAMES[state.lancelot]}` : ''}</p></div>
      <div class="setup-actions"><button class="plain-button">準備好了</button><button class="seal-button" ${list.problem ? 'disabled' : ''}>開始</button></div>
    </div>
  </section>`
}

function render() {
  const app = document.getElementById('app')
  app.innerHTML = state.screen === 'setup' ? setupPage() : banner() + `<main>${tablePage()}${rolePage()}${historyPage()}</main>` + ribbons()
  app.dataset.screen = state.screen
  bindHold()
}

function bindHold() {
  const letter = document.getElementById('hold')
  if (!letter) return
  const show = (event) => { event.preventDefault(); if (!state.held) { state.held = true; render() } }
  letter.addEventListener('pointerdown', show)
  letter.addEventListener('keydown', (event) => { if (event.key === ' ' || event.key === 'Enter') show(event) })
  letter.addEventListener('contextmenu', (event) => event.preventDefault())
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
render()
if (query.get('held') === '1') { state.held = true; render() }
if (query.get('note')) { state.tapMode = 'note'; state.noteSeat = Number(query.get('note')); render() }
if (query.get('full') === '1') { state.picked = [1, 2, 4]; render() }
