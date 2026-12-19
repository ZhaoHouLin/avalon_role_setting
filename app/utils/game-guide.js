// What each phone shows during a game, worked out from its own state message only.
import { ROLE_SETS } from './avalon.js'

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
const ROLE_NAMES = Object.fromEntries(ROLE_SETS[10].concat(ROLE_SETS[5]).map((role) => [role.id, role]))
const ABSENT_NOTE = {
  team: '隊長離線滿 2 分鐘會換下一位，不算否決',
  vote: '沒投票的人離線後不計票',
  quest: '隊員離線滿 2 分鐘會自動代出成功'
}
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
  return []
}

export function guide(view, live) {
  const { game, players } = view
  const me = mySeat(view)
  const host = players[me - 1]?.isHost
  const seats = waitingSeats(game, players.length)
  const label = (seat) => `${nameOf(players, seat)}${seat === me ? '（你）' : PRESENCE_NOTE[live?.presence?.[seat - 1]] ?? ''}`
  const heading = { over: '遊戲結束', assassin: '刺殺梅林' }[game.stage] ?? `第 ${game.quest} 次任務 · ${STAGE_NAMES[game.stage]}`
  const absent = seats.some((seat) => seat !== me && PRESENCE_NOTE[live?.presence?.[seat - 1]]) ? ABSENT_NOTE[game.stage] ?? null : null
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
    case 'assassin':
      waiting = '等 刺客'
      task = game.canAssassinate ? '你要在桌上點出你認為是梅林的人，選錯正義方就贏了' : '正義方完成了三次任務。刺客正在找梅林，請等結果'
      break
    default:
      task = host ? '房主可以按「再玩一場」' : '等房主按「再玩一場」'
  }
  return { heading, waiting, task, absent }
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
    roles: (game.roles ?? []).map((id, index) => ({
      name: nameOf(players, index + 1), role: ROLE_NAMES[id]?.name ?? id, allegiance: ROLE_NAMES[id]?.allegiance ?? ''
    }))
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
      if (result) rows.push({ kind: 'quest', quest: result.quest, team: names(players, result.team), successes: result.successes, fails: result.fails, success: result.success })
    }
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
