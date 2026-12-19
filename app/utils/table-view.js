// The table each phone draws: where every seat sits, what is marked beside it,
// and the guesses this phone keeps about the others. Works from this seat's own state only.
import { ROLE_SETS } from './avalon.js'

const TAU = Math.PI * 2
// The table box is 1.3 times as tall as it is wide.
const ASPECT = 1.3
// Seats per side of a square table, going clockwise from seat 1 at the top:
// [top, right, bottom, left]. The top side holds only seat 1.
const SQUARE_SIDES = { 5: [1, 1, 2, 1], 6: [1, 2, 1, 2], 7: [1, 2, 2, 2], 8: [1, 2, 3, 2], 9: [1, 3, 2, 3], 10: [1, 3, 3, 3] }
const EDGE = { left: 12, right: 88, top: 10, bottom: 90 }
const spread = (count, from, to) => Array.from({ length: count }, (_, index) => from + ((index + 0.5) * (to - from)) / count)

function squareSpots(count) {
  const [, right, bottom, left] = SQUARE_SIDES[count]
  return [
    { x: 50, y: EDGE.top },
    ...spread(right, 20, 80).map((y) => ({ x: EDGE.right, y })),
    ...spread(bottom, 84, 16).map((x) => ({ x, y: EDGE.bottom })),
    ...spread(left, 80, 20).map((y) => ({ x: EDGE.left, y }))
  ]
}

// Seats on a rounded ring, spaced evenly along it as drawn on the screen, so that
// no two neighbours crowd each other wherever they fall.
function roundSpots(count) {
  const ring = (angle) => {
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    return { x: 50 + 36 * Math.sign(c) * Math.abs(c) ** (2 / 3), y: 50 + 41 * Math.sign(s) * Math.abs(s) ** (2 / 3) }
  }
  const steps = 720
  // From the top, clockwise on the screen.
  const points = Array.from({ length: steps + 1 }, (_, index) => ring(-TAU / 4 + (index * TAU) / steps))
  const along = [0]
  for (let index = 1; index <= steps; index += 1) {
    const [a, b] = [points[index - 1], points[index]]
    along.push(along[index - 1] + Math.hypot(b.x - a.x, (b.y - a.y) * ASPECT))
  }
  const spots = []
  let at = 0
  for (let seat = 0; seat < count; seat += 1) {
    while (along[at] < (along[steps] * seat) / count) at += 1
    spots.push(points[at])
  }
  return spots
}

// Percent positions inside the table box. Every phone draws the same table: seat 1 at the
// top middle and the rest in join order clockwise, the way the leader moves on.
export function seatPositions(count, shape) {
  const spots = shape === 'square' && SQUARE_SIDES[count] ? squareSpots(count) : roundSpots(count)
  return spots.map((spot, index) => ({ seat: index + 1, x: Math.round(spot.x * 100) / 100, y: Math.round(spot.y * 100) / 100 }))
}

// The latest vote is public from the moment it closes until the next team is put to the vote.
function lastVote(game) {
  if (!game || game.stage === 'vote') return null
  return game.history?.at(-1)?.votes ?? null
}

export function tableMarks(game, count, players = []) {
  const votes = lastVote(game)
  return Array.from({ length: count }, (_, index) => {
    const seat = index + 1
    if (!game) return { seat, leader: false, team: false, vote: null, mark: players[index]?.ready ? '已準備' : '', played: null }
    const onTeam = !!game.team?.includes(seat)
    let vote = null
    let mark = ''
    if (game.stage === 'vote') {
      mark = game.voted.includes(seat) ? '已投' : '還沒'
    } else if (votes) {
      vote = seat in votes ? (votes[seat] ? 'approve' : 'reject') : null
      mark = vote === 'approve' ? '贊成' : vote === 'reject' ? '反對' : '沒投'
    }
    const played = game.stage === 'quest' && onTeam ? (game.played.includes(seat) ? '已出' : '還沒') : null
    return { seat, leader: game.stage !== 'over' && game.leader === seat, team: onTeam, vote, mark, played }
  })
}

const SHORT = { merlin: '梅林', percival: '派西', loyal: '忠臣', mordred: '莫德', morgana: '莫甘', assassin: '刺客', oberon: '奧伯', good: '好人', evil: '壞人', unsure: '不確定' }
const SIDES = [
  { id: 'good', label: '好人' },
  { id: 'evil', label: '壞人' },
  { id: 'unsure', label: '不確定' }
]

// The roles dealt in a game of this size, each once, then the plain guesses.
export function noteOptions(count) {
  const seen = new Set()
  const roles = (ROLE_SETS[count] ?? []).filter((role) => !seen.has(role.id) && seen.add(role.id))
  return [...roles.map((role) => ({ id: role.id, label: role.name })), ...SIDES].map((option) => ({ ...option, short: SHORT[option.id] }))
}

const NOTE_IDS = new Set(Object.keys(SHORT))
const progress = (view) => (view?.game?.history?.length ?? 0) + (view?.game?.results?.length ?? 0)

function clean(notes) {
  const kept = {}
  for (const [key, value] of Object.entries(notes ?? {})) {
    const seat = Number(key)
    if (/^\d{1,2}$/.test(key) && seat >= 1 && seat <= 10 && NOTE_IDS.has(value)) kept[seat] = value
  }
  return kept
}

// Guesses stay on this phone only, next to nothing but public facts: whose seat wrote them and how
// far the game was. Nothing about the role goes in. A new game cannot start without every seat
// going back to the lobby, where the page clears them; a later step or fewer votes is not the same game.
export function createNoteStore(storage, space = '') {
  const key = (code) => `avalon-notes:${space}${code}`
  return {
    load(code, view) {
      try {
        const saved = JSON.parse(storage?.getItem(key(code)) ?? 'null')
        const step = view?.game?.step
        if (!saved || typeof saved.player !== 'string' || saved.player !== view?.playerId) return {}
        if (!Number.isInteger(saved.step) || !Number.isInteger(step) || step < saved.step) return {}
        if (!Number.isInteger(saved.progress) || progress(view) < saved.progress) return {}
        return clean(saved.notes)
      } catch {
        return {}
      }
    },
    // Says whether the notes are now kept.
    save(code, view, notes) {
      if (!storage) return false
      try {
        storage.setItem(key(code), JSON.stringify({ player: view?.playerId, step: view?.game?.step, progress: progress(view), notes: clean(notes) }))
        return true
      } catch {
        return false
      }
    },
    clear(code) {
      try { storage?.removeItem(key(code)) } catch { /* nothing kept */ }
    }
  }
}

// The order of player ids after two seats change places; seats count from 1.
export function swapSeats(players, a, b) {
  const order = players.map((player) => player.id)
  if (![a, b].every((seat) => Number.isInteger(seat) && seat >= 1 && seat <= order.length)) throw new RangeError('No such seat')
  ;[order[a - 1], order[b - 1]] = [order[b - 1], order[a - 1]]
  return order
}
