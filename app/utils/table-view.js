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

// The rounded ring the seats of a round table sit on.
function ring(angle) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: 50 + 36 * Math.sign(c) * Math.abs(c) ** (2 / 3), y: 50 + 41 * Math.sign(s) * Math.abs(s) ** (2 / 3) }
}

// Seats on a rounded ring, spaced evenly along it as drawn on the screen, so that
// no two neighbours crowd each other wherever they fall.
function roundSpots(count) {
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

// Seats can sit anywhere around the table. Places are percent of the table box; the room keeps them
// as x and y from 0 to 1. Turns go round the seats by their angle about the middle of the table,
// clockwise from straight up, as drawn; the room works out the same order.
// Two seats overlap when their centres are closer than a seat both across and down on the smallest
// table drawn: 310 × 403 px on a 360 px phone, seats 66 px wide and up to 76 px tall.
const PX = { x: 3.1, y: 4.03 }
const CLEAR = { x: 69, y: 77 }
// Where a seat's centre may go: its tag stays inside the box and off the table top.
export const SEAT_BOUNDS = { left: 11, right: 89, top: 9, bottom: 91 }
const TABLE_RADIUS = 95
const SQUARE_TOP = { left: 27, right: 73, top: 25, bottom: 75 }
const apart = (a, b) => Math.abs(a.x - b.x) * PX.x >= CLEAR.x || Math.abs(a.y - b.y) * PX.y >= CLEAR.y
const fourPlaces = (value) => Math.round(value * 10000) / 10000

export function onTable(shape, { x, y }) {
  if (shape === 'square') return x > SQUARE_TOP.left && x < SQUARE_TOP.right && y > SQUARE_TOP.top && y < SQUARE_TOP.bottom
  return Math.hypot((x - 50) * PX.x, (y - 50) * PX.y) < TABLE_RADIUS
}

const placedSeat = (player) => ['x', 'y'].every((key) => typeof player?.[key] === 'number' && player[key] >= 0 && player[key] <= 1)

// Where every seat is drawn: where the host put them, or the usual places for a room never arranged.
export function seatPlaces(players, shape) {
  if (players.length && players.every(placedSeat)) return players.map((player, index) => ({ seat: index + 1, x: player.x * 100, y: player.y * 100 }))
  return seatPositions(players.length, shape)
}

// Seats ({ id, x, y }, x and y from 0 to 1) in turn order: by angle, then nearer the middle, then id.
const seatAngle = ({ x, y }) => { const angle = Math.atan2(x - 0.5, (0.5 - y) * ASPECT); return angle < 0 ? angle + TAU : angle }
const fromMiddle = ({ x, y }) => Math.hypot(x - 0.5, (y - 0.5) * ASPECT)
export function turnOrder(seats) {
  return [...seats].sort((a, b) => seatAngle(a) - seatAngle(b) || fromMiddle(a) - fromMiddle(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

function fits(shape, others, p) {
  return p.x >= SEAT_BOUNDS.left && p.x <= SEAT_BOUNDS.right && p.y >= SEAT_BOUNDS.top && p.y <= SEAT_BOUNDS.bottom
    && !onTable(shape, p) && others.every((other) => apart(other, p))
}

// Where a seat put down at (x, y) ends up: right there if it fits, else the nearest place that does.
// Nobody else moves. Null when put down well outside the table box.
export function freePlace(shape, others, x, y) {
  if (x < -15 || x > 115 || y < -15 || y > 115) return null
  const start = { x: Math.min(SEAT_BOUNDS.right, Math.max(SEAT_BOUNDS.left, x)), y: Math.min(SEAT_BOUNDS.bottom, Math.max(SEAT_BOUNDS.top, y)) }
  if (fits(shape, others, { x, y })) return { x, y }
  // Rings round the nearest point inside the box; once one fits, rings as far again as that point is
  // from where the seat was put down may still hold a nearer one.
  const outside = Math.hypot((start.x - x) * PX.x, (start.y - y) * PX.y)
  let best = null
  let bestCost = Infinity
  let until = 320
  for (let r = 1; r <= until; r += 1) {
    const around = Math.max(8, Math.round(TAU * r))
    for (let k = 0; k < around; k += 1) {
      const p = { x: start.x + (r * Math.cos((k * TAU) / around)) / PX.x, y: start.y + (r * Math.sin((k * TAU) / around)) / PX.y }
      if (!fits(shape, others, p)) continue
      const cost = Math.hypot((p.x - x) * PX.x, (p.y - y) * PX.y)
      if (cost < bestCost) { bestCost = cost; best = p }
    }
    if (best && until === 320) until = Math.min(320, r + Math.ceil(outside) + 1)
  }
  return best
}

// One seat moved to (x, y). Returns what the room is sent: the new turn order and everybody's place
// in it, as x and y from 0 to 1 rounded to four places. Null when nothing would change.
export function moveSeat(shape, players, places, index, x, y) {
  const others = places.filter((_, other) => other !== index)
  const spot = freePlace(shape, others, x, y)
  if (!spot || Math.hypot((spot.x - places[index].x) * PX.x, (spot.y - places[index].y) * PX.y) < 2) return null
  const seats = turnOrder(players.map((player, other) => {
    const place = other === index ? spot : places[other]
    return { id: player.id, x: fourPlaces(place.x / 100), y: fourPlaces(place.y / 100) }
  }))
  return { order: seats.map((seat) => seat.id), spots: seats.map((seat) => [seat.x, seat.y]) }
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
