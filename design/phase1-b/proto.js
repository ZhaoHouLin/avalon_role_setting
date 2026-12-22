// Phase 1 prototype B: the visual novel. Rules and table come from the site's own modules; the room is made up.
import { LANCELOT_NAMES, LANCELOT_NOTES, LANCELOT_VARIANTS, OPTION_NAMES, OPTIONAL_ROLES, ROLES, roleList } from '../../app/utils/avalon.js'
import { noteOptions, seatPositions } from '../../app/utils/table-view.js'
import { roleArtFile } from '../../app/utils/role-art.js'

const ROLE_DIR = '../../public/roles/'
const query = new URLSearchParams(location.search)
const desktop = () => matchMedia('(min-width: 1024px)').matches

// Same made-up room as A: seven friends, this phone is seat 4 and leads the second quest.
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
  held: false,
  setupTab: 'roles'
}
const SIDE = { percival: ['正義', 'good'], morgana: ['邪惡', 'evil'], mordred: ['邪惡', 'evil'], oberon: ['邪惡', 'evil'], lancelot: ['一好一壞', 'both'] }
const options = noteOptions(players.length)
const shortOf = Object.fromEntries(options.map((option) => [option.id, option.short]))
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function chapterBar() {
  const marks = [['成', 'won'], [state.teamSize, 'now'], [4, ''], [3, ''], [4, '']]
  return `<header class="chapter">
    <b class="title">阿瓦隆</b>
    <ol class="chapters" aria-label="五次任務：第 1 次成功，現在第 2 次，要 ${state.teamSize} 人">${marks.map(([t, c], i) => `<li class="${c}"><span>${i + 1}</span><em>${t}</em></li>`).join('')}</ol>
    <p class="chapter-meta"><span>否決 <b>1</b>／5</span><span>隊長 <b>志豪（你）</b></span><span>湖中女神 <b>佩君</b></span></p>
  </header>`
}

function nameTag(player, spot) {
  const seat = player.seat
  const picked = state.picked.includes(seat)
  const vote = lastVote[seat]
  const marks = [
    seat === me ? '<i class="mark you">你・隊長</i>' : '',
    seat === 5 ? '<i class="mark lady">湖中女神</i>' : '',
    `<i class="mark ${vote ? 'yes' : 'no'}">${vote ? '贊成' : '反對'}</i>`
  ].join('')
  const noteId = state.notes[seat]
  const lean = noteId === 'good' || ROLES[noteId]?.allegiance === 'good' ? ' good' : noteId === 'evil' || ROLES[noteId]?.allegiance === 'evil' ? ' evil' : ''
  const note = noteId ? `<i class="note${lean}">${shortOf[noteId]}？</i>` : ''
  return `<button class="tag${picked ? ' picked' : ''}" data-seat="${seat}" style="left:${spot.x}%;top:${spot.y}%" aria-pressed="${picked}" aria-label="${esc(player.name)}${picked ? '，已選' : ''}">
    <span class="tag-name">${esc(player.name)}${picked ? '<small>出任務</small>' : ''}</span><span class="tag-marks">${marks}</span>${note}</button>`
}

function textBox(speaker, body, extra = '') {
  return `<div class="textbox"><span class="nameplate">${speaker}</span><div class="lines">${body}</div>${extra}</div>`
}

function quickMenu() {
  const tabs = [['table', '桌子'], ['role', '我的角色'], ['history', '紀錄']]
  return `<nav class="quick" role="tablist" aria-label="切換畫面">${tabs.map(([id, label]) => `<button role="tab" data-tab="${id}" aria-selected="${state.screen === id}">${label}</button>`).join('')}</nav>`
}

function tablePage() {
  const spots = seatPositions(players.length, state.shape)
  const missing = state.teamSize - state.picked.length
  const pickNote = missing > 0 ? `還差 ${missing} 人` : missing < 0 ? `多選了 ${-missing} 人` : '人數剛好'
  const noting = state.tapMode === 'note' && state.noteSeat
  const body = noting
    ? `<p class="line">我猜 ${esc(players[state.noteSeat - 1].name)} 是……</p>`
    : `<p class="line">選 ${state.teamSize} 人出任務。</p>
       <p class="sub">直接點桌上的座位選人（可以選自己），再點一次取消；選好按「送出隊伍」</p>
       <p class="count" role="status">已選 ${state.picked.length} ／ 需要 ${state.teamSize} · ${pickNote}</p>
       ${state.full ? `<p class="warn" role="alert">${state.full}</p>` : ''}
       <div class="choices"><button class="choice go" ${state.picked.length === state.teamSize ? '' : 'disabled'}>送出隊伍</button></div>`
  return `<section class="page page-table" ${state.screen === 'table' || desktop() ? '' : 'hidden'}>
    <div class="scene">
      <div class="scene-tabs" role="group" aria-label="點座位要做什麼">
        <button data-mode="pick" aria-pressed="${state.tapMode === 'pick'}">點座位：選人</button>
        <button data-mode="note" aria-pressed="${state.tapMode === 'note'}">記筆記</button>
      </div>
      ${noting ? `<div class="choice-overlay"><div class="choices stack">${options.map((o) => `<button class="choice" data-note="${o.id}" aria-pressed="${state.notes[state.noteSeat] === o.id}">${o.label}</button>`).join('')}</div></div>` : ''}
      <div class="stage-box">
        <div class="pool ${state.shape}"></div>
        ${players.map((p, i) => nameTag(p, spots[i])).join('')}
      </div>
      <p class="vote-line">上一輪 <b>美玲</b> 的隊伍：<b>3 贊成、4 反對</b>，沒通過。名牌下的贊成／反對就是那一輪的票。</p>
    </div>
    ${textBox(noting ? '筆記・只存在這支手機' : '旁白', body, '<span class="next" aria-hidden="true"></span>')}
  </section>`
}

function rolePage() {
  const hidden = state.screen === 'role' || desktop() ? '' : 'hidden'
  if (!state.held) {
    return `<section class="page page-role" ${hidden}>
      <button class="stage-hold" id="hold" aria-pressed="false" aria-label="按住查看你的身分">
        <span class="empty-stage"><span class="spot"></span></span>
        ${textBox('？？？', '<p class="line">按住查看你的身分。</p><p class="sub">確認旁人看不見螢幕。放開就會蓋回去。</p>', '<span class="next" aria-hidden="true"></span>')}
      </button>
    </section>`
  }
  const side = myRole.allegiance
  return `<section class="page page-role" ${hidden}>
    <button class="stage-hold held" id="hold" aria-pressed="true">
      <img class="standee" src="${ROLE_DIR}${roleArtFile(myRole.id, myRole.seat)}" alt="${myRole.name}角色圖" draggable="false">
      <span class="side-badge ${side}">${side === 'good' ? '亞瑟陣營' : '莫德雷德陣營'}</span>
      ${textBox(`${myRole.name}<small>${esc(players[me - 1].name)}</small>`, `<p class="line type">${[...myRole.description].map((ch, i) => `<span style="--i:${i}">${ch}</span>`).join('')}</p><p class="secret"><b>你掌握的資訊</b>${knows}</p>`, '<span class="next" aria-hidden="true"></span>')}
    </button>
  </section>`
}

function historyPage() {
  return `<section class="page page-history" ${state.screen === 'history' || desktop() ? '' : 'hidden'}>
    <h2>紀錄</h2>
    <ol class="backlog">
      <li><b>第 1 次任務</b><p>小安、阿哲 出任務 · 2 張成功。<em class="ok">任務成功</em></p></li>
      <li><b>第 2 次任務・第 1 次組隊</b><p>美玲 選了 小安、美玲、大熊 · 3 贊成 4 反對。<em class="ng">沒通過</em></p></li>
      <li><b>第 2 次任務・第 2 次組隊</b><p>志豪 正在選人。</p></li>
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
  const toggle = (on) => `<span class="switch" aria-hidden="true"><b>${on ? 'ON' : 'OFF'}</b></span>`
  return `<section class="page page-setup">
    <header class="config-head"><h1>房間設定</h1><p>房碼 <b>4821</b> · 7 人入座 · 已準備 5 ／ 7 · 房主 志豪</p></header>
    <section class="config">
      <h2>桌子</h2>
      <p class="hint">建房時選，建好後不能改；每支手機看到同一張桌子</p>
      <div class="segment">
        <button data-shape="round" aria-pressed="${state.shape === 'round'}">圓桌</button>
        <button data-shape="square" aria-pressed="${state.shape === 'square'}">方桌</button>
      </div>
    </section>
    <section class="config">
      <h2>加入哪些角色</h2>
      <p class="hint">梅林、刺客一定有；其他位置自動補「亞瑟的忠臣」和「莫德雷德的爪牙」</p>
      <ul class="rows">${OPTIONAL_ROLES.map((id) => `<li><button class="row" role="switch" aria-checked="${state.roles.includes(id)}" data-role="${id}"><span class="row-name">${OPTION_NAMES[id].replace('（一好一壞）', '')}<i class="${SIDE[id][1]}">${SIDE[id][0]}</i></span>${toggle(state.roles.includes(id))}</button></li>`).join('')}</ul>
    </section>
    ${lancelotOn ? `<section class="config">
      <h2>藍斯洛特怎麼玩</h2>
      <div class="choices" role="radiogroup" aria-label="藍斯洛特怎麼玩">${LANCELOT_VARIANTS.map((v) => `<button class="choice tall" role="radio" aria-checked="${state.lancelot === v}" data-lancelot="${v}"><b>${LANCELOT_NAMES[v]}</b><small>${LANCELOT_NOTES[v]}</small></button>`).join('')}</div>
    </section>` : ''}
    <section class="config">
      <h2>規則</h2>
      <ul class="rows"><li><button class="row" role="switch" aria-checked="${state.lady}" data-lady><span class="row-name">湖中女神<small>第 2、3、4 次任務後，拿著湖中女神的人可以查一個人是正義還是邪惡（7 人以上建議開）</small></span>${toggle(state.lady)}</button></li></ul>
    </section>
    ${textBox('旁白', list.problem ? `<p class="line warn">${list.problem}</p>` : `<p class="line">這一局 <b class="good">正義 ${count('good')}</b>：${names('good')}；<b class="evil">邪惡 ${count('evil')}</b>：${names('evil')}。</p><p class="sub">湖中女神：${state.lady ? '開' : '不開'}${lancelotOn ? ` · 藍斯洛特：${LANCELOT_NAMES[state.lancelot]}` : ''}</p>`,
      `<div class="choices row2"><button class="choice">準備好了</button><button class="choice go" ${list.problem ? 'disabled' : ''}>開始</button></div>`)}
  </section>`
}

function render() {
  const main = state.screen === 'setup' ? setupPage() : chapterBar() + `<main>${tablePage()}${rolePage()}${historyPage()}</main>` + quickMenu()
  document.getElementById('app').innerHTML = main
  document.getElementById('app').dataset.screen = state.screen
  bindHold()
}

function bindHold() {
  const stage = document.getElementById('hold')
  if (!stage) return
  const show = (event) => { event.preventDefault(); if (!state.held) { state.held = true; render() } }
  stage.addEventListener('pointerdown', show)
  stage.addEventListener('keydown', (event) => { if (event.key === ' ' || event.key === 'Enter') show(event) })
  stage.addEventListener('contextmenu', (event) => event.preventDefault())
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
