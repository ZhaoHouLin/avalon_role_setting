// What each phone shows during a game, worked out from its own state message only.
import { ROLES } from './avalon.js'

// Team size of quests 1 to 5, by player count (rule book p. 3).
export const TEAM_SIZES = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5]
}

const STAGE_NAMES = { team: '組隊', vote: '投票', quest: '出任務' }
const ROLE_NAMES = ROLES
// The card played for a member who does not play: success, except that in the open-plan Lancelot game
// a Lancelot who is evil now must fail (worker game.js mustFail). Which seat that is stays unsaid.
const absentCard = (game) => (game?.lancelot?.variant === 2 ? '代出成功（玩法「換邊時間先公開」中，現在是邪惡的藍斯洛特代出失敗）' : '代出成功')
const ABSENT_NOTE = {
  team: () => '隊長離線滿 2 分鐘會換下一位，不算否決',
  vote: () => '沒投票的人離線後不計票',
  quest: (game) => `隊員離線滿 2 分鐘會自動${absentCard(game)}`,
  lady: () => '湖中女神持有者離線滿 2 分鐘，這次就不查'
}
const SKIP_DOES = {
  team: () => '換下一位當隊長，不算否決',
  vote: () => '沒投的人不計票，直接開票',
  quest: (game) => `沒出牌的隊員${absentCard(game)}`,
  assassin: () => '刺客沒動作就照離線處理',
  lady: () => '這次湖中女神不查，留在原來的人手上'
}
// What pressing skip does now.
export const skipDoes = (game) => SKIP_DOES[game?.stage]?.(game) ?? ''
export const SIDE_NAMES = { good: '正義', evil: '邪惡' }
const PRESENCE_NOTE = { away: '（連線中斷）', offline: '（離線）' }

export const mySeat = (view) => (view?.players ?? []).findIndex((player) => player.id === view?.playerId) + 1
const nameOf = (players, seat) => players[seat - 1]?.name ?? `座位 ${seat}`
const names = (players, seats) => seats.map((seat) => nameOf(players, seat))

export function questTrack(game, playerCount) {
  return TEAM_SIZES[playerCount].map((size, index) => {
    const quest = index + 1
    const result = game.results?.find((item) => item.quest === quest)
    return {
      quest,
      size,
      twoFails: playerCount >= 7 && quest === 4,
      result: result ? (result.success ? 'success' : 'fail') : null,
      current: game.stage !== 'over' && game.quest === quest && !result
    }
  })
}

// Whom this role knows, as seats. The room sends them as seats; the one-phone dealer writes them out.
export function knownSeats(role) {
  if (Array.isArray(role?.knows)) return role.knows.filter((seat) => Number.isInteger(seat) && seat >= 1)
  return (role?.hint?.match(/\d+/g) ?? []).map(Number)
}

// The same, by the names on the table: there are no seat numbers to look for.
export function knownText(role, players) {
  const names = knownSeats(role).map((seat) => players?.[seat - 1]?.name).filter(Boolean)
  return names.length ? `你知道的人：${names.join('、')}` : ''
}

// Whom the current step waits for; the assassin is never named.
function waitingSeats(game, playerCount) {
  const all = Array.from({ length: playerCount }, (_, index) => index + 1)
  if (game.stage === 'team') return [game.leader]
  if (game.stage === 'vote') return all.filter((seat) => !game.voted.includes(seat))
  if (game.stage === 'quest') return game.team.filter((seat) => !game.played.includes(seat))
  if (game.stage === 'lady') return [game.lady.holder]
  return []
}

// Whom the holder of the Lady of the Lake may look at: not themselves, nor anyone who has used her.
export function ladyChoices(game, playerCount) {
  if (!game?.lady) return []
  return Array.from({ length: playerCount }, (_, index) => index + 1)
    .filter((seat) => seat !== game.lady.holder && !game.lady.used.includes(seat))
}

// What this seat learned with the Lady of the Lake, newest first; only the holder is ever sent it.
export function myChecks(game, me, players) {
  return (game?.lady?.checks ?? []).filter((check) => check.holder === me && check.side)
    .map((check) => ({ quest: check.quest, name: nameOf(players, check.target), side: check.side, text: `${nameOf(players, check.target)} 是${SIDE_NAMES[check.side]}陣營` }))
    .reverse()
}

// What this phone saw with the Lady of the Lake, by seat: { seat: 'good' | 'evil' }. The room sends
// the side only to the phone that looked, so every other phone gets nothing to mark.
export function ladySeen(game, me) {
  const seen = {}
  for (const check of game?.lady?.checks ?? []) {
    if (check.holder === me && check.target && (check.side === 'good' || check.side === 'evil')) seen[check.target] = check.side
  }
  return seen
}

// The loyalty cards everybody can see, in words.
export function lancelotState(game) {
  const lancelot = game?.lancelot
  if (!lancelot) return null
  const turned = lancelot.flips.map((flip) => ({ quest: flip.quest, change: flip.change, text: `第 ${flip.quest} 次任務前翻到「${flip.change ? '換邊' : '不變'}」` }))
  const last = turned.at(-1) ?? null
  let summary = '兩位藍斯洛特整場不換邊，而且互相知道對方是誰'
  if (lancelot.variant === 1) summary = turned.length ? `忠誠牌已翻 ${turned.length} 張，剩 ${lancelot.left} 張；兩位藍斯洛特${lancelot.switched ? '現在是換過邊的' : '現在和開局同一邊'}` : '第 3、4、5 次任務開始前各翻一張忠誠牌'
  if (lancelot.variant === 2) summary = `忠誠牌已公開：${lancelot.plan.map((change, index) => `第 ${index + 3} 次${change ? '換邊' : '不變'}`).join('、')}`
  // The announcement for the quest under way, while it is still being put together.
  const fresh = last && last.quest === game.quest && ['team', 'vote', 'quest'].includes(game.stage)
  return {
    variant: lancelot.variant,
    summary,
    turned,
    news: fresh ? `${last.text}${last.change ? '：兩位藍斯洛特交換陣營' : '：兩位藍斯洛特陣營不變'}` : '',
    switchNews: fresh && last.change
  }
}

export function guide(view, live) {
  const { game, players } = view
  const me = mySeat(view)
  const host = players[me - 1]?.isHost
  const seats = waitingSeats(game, players.length)
  const label = (seat) => `${nameOf(players, seat)}${seat === me ? '（你）' : PRESENCE_NOTE[live?.presence?.[seat - 1]] ?? ''}`
  const heading = { over: '遊戲結束', assassin: '刺殺梅林', lady: `湖中女神 · 第 ${game.quest - 1} 次任務之後` }[game.stage] ?? `第 ${game.quest} 次任務 · ${STAGE_NAMES[game.stage]}`
  const absent = seats.some((seat) => seat !== me && PRESENCE_NOTE[live?.presence?.[seat - 1]]) ? ABSENT_NOTE[game.stage]?.(game) ?? null : null
  let waiting = null
  let task = ''
  switch (game.stage) {
    case 'team':
      waiting = `等 隊長 ${label(game.leader)}`
      task = game.leader === me
        ? `你是隊長：在桌上點 ${game.teamSize} 個人出任務（可以點自己），選好按「送出隊伍」`
        : '隊長正在選人，可以一起討論要派誰'
      break
    case 'vote':
      waiting = `等 還沒投票的：${seats.map(label).join('、')}`
      task = game.myVote === null
        ? `投票：贊成或反對這支隊伍（${names(players, game.team).join('、')}）`
        : `你投了${game.myVote ? '贊成' : '反對'}，等其他人投完一起公開`
      break
    case 'quest':
      waiting = `等 還沒出牌的：${seats.map(label).join('、')}`
      if (!game.team.includes(me)) task = '等隊員出任務，結果只公開成功和失敗各幾張'
      else task = game.myCard === null ? '你在這次任務的隊伍裡：選一張任務牌' : '你已出牌，等其他隊員出完'
      break
    case 'lady':
      waiting = `等 湖中女神 ${label(game.lady.holder)}`
      task = game.lady.holder === me
        ? '你拿著湖中女神：在桌上點一個人，查他是正義還是邪惡。只有你會看到結果，被查的人接著拿湖中女神'
        : '湖中女神正在選要查誰。結果只有持有者看得到，大家只會知道誰查了誰'
      break
    case 'assassin':
      waiting = '等 刺客'
      task = game.canAssassinate ? '你要在桌上點出你認為是梅林的人，選錯正義方就贏了' : '正義方完成了三次任務。刺客正在找梅林，請等結果'
      break
    default:
      task = host ? '房主可以按「再玩一場」' : '等房主按「再玩一場」'
  }
  return { heading, waiting, task, absent }
}

// The side a role ended on: a Lancelot changes with every switch.
function endSide(game, id) {
  const side = ROLE_NAMES[id]?.allegiance ?? ''
  if (!game.lancelot?.switched || !id.startsWith('lancelot-')) return side
  return side === 'good' ? 'evil' : 'good'
}

export function ending(game, players) {
  const { winner, reason, target } = game.ended
  let why = '同一次任務連續否決五次'
  if (reason === 'quests') why = '三次任務失敗'
  if (reason === 'assassination') {
    if (target === null) why = '沒有壞人能刺殺梅林'
    else why = winner === 'evil' ? `刺客刺中了梅林（${nameOf(players, target)}）` : `刺客選了${nameOf(players, target)}，不是梅林`
  }
  return {
    winner,
    title: winner === 'good' ? '正義方獲勝' : '邪惡方獲勝',
    reason: why,
    roles: (game.roles ?? []).map((id, index) => {
      const allegiance = endSide(game, id)
      const moved = allegiance !== (ROLE_NAMES[id]?.allegiance ?? '')
      return { name: nameOf(players, index + 1), role: `${ROLE_NAMES[id]?.name ?? id}${moved ? `（換邊後是${SIDE_NAMES[allegiance]}）` : ''}`, allegiance }
    })
  }
}

// Votes and quests in the order they happened. Quest cards are counts; nobody is named.
export function historyRows(game, players) {
  const rows = []
  for (const entry of game.history ?? []) {
    const voters = Object.keys(entry.votes).map(Number).sort((a, b) => a - b)
    rows.push({
      kind: 'vote',
      quest: entry.quest,
      leader: nameOf(players, entry.leader),
      team: names(players, entry.team),
      approve: names(players, voters.filter((seat) => entry.votes[seat])),
      reject: names(players, voters.filter((seat) => !entry.votes[seat])),
      approved: entry.approved
    })
    if (entry.approved) {
      const result = game.results?.find((item) => item.quest === entry.quest)
      if (result) {
        rows.push({ kind: 'quest', quest: result.quest, team: names(players, result.team), successes: result.successes, fails: result.fails, success: result.success })
        rows.push(...afterQuest(game, players, result.quest))
      }
    }
  }
  return rows
}

// Between one quest and the next: the Lady of the Lake, then the loyalty card for the next quest.
function afterQuest(game, players, quest) {
  const rows = []
  for (const check of game.lady?.checks ?? []) {
    if (check.quest !== quest) continue
    rows.push(check.target
      ? { kind: 'lady', quest, holder: nameOf(players, check.holder), target: nameOf(players, check.target), seen: !!check.side }
      : { kind: 'lady', quest, holder: nameOf(players, check.holder), target: null, seen: false })
  }
  for (const flip of game.lancelot?.flips ?? []) {
    if (flip.quest === quest + 1) rows.push({ kind: 'flip', quest: flip.quest, change: flip.change })
  }
  return rows
}

// Whether this phone may skip now, or how many seconds until it may.
export function skipState(live, isHost, serverNow) {
  if (!live?.skip) return null
  const at = isHost ? live.skip.host : live.skip.anyone
  const wait = Math.max(0, Math.ceil((at - serverNow) / 1000))
  return { can: wait === 0, wait }
}

// The leader taps a seat: on or off the team. A full team takes nobody more; a picked seat comes off.
export function pickSeat(picked, seat, size) {
  if (picked.includes(seat)) return { picked: picked.filter((item) => item !== seat), full: false }
  if (picked.length >= size) return { picked, full: true }
  return { picked: [...picked, seat].sort((a, b) => a - b), full: false }
}

export function candidates(view) {
  const me = mySeat(view)
  const known = knownSeats(view.role)
  return view.players.map((_, index) => index + 1).filter((seat) => seat !== me && !known.includes(seat))
}
