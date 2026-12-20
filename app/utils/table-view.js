// The table each phone draws: where every seat sits, what is marked beside it,
// and the guesses this phone keeps about the others. Works from this seat's own state only.
import { ROLE_SETS, ROLES } from './avalon.js'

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
// Where a seat's centre may go: its tag stays inside the box. Seats may sit on the table top,
// only not over the word in its middle (the number of players, or what the game is at).
export const SEAT_BOUNDS = { left: 11, right: 89, top: 9, bottom: 91 }
const MIDDLE = { x: 56, y: 52 }
const apart = (a, b) => Math.abs(a.x - b.x) * PX.x >= CLEAR.x || Math.abs(a.y - b.y) * PX.y >= CLEAR.y
const fourPlaces = (value) => Math.round(value * 10000) / 10000

export function overMiddle({ x, y }) {
  return Math.abs(x - 50) * PX.x < MIDDLE.x && Math.abs(y - 50) * PX.y < MIDDLE.y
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
    && !overMiddle(p) && others.every((other) => apart(other, p))
}

// The two seats a place falls between, going round the table: the turn it would take.
function between(others, p) {
  const angle = seatAngle({ x: p.x / 100, y: p.y / 100 })
  const angles = others.map((other) => seatAngle({ x: other.x / 100, y: other.y / 100 }))
  const before = angles.filter((value) => value <= angle)
  const after = angles.filter((value) => value > angle)
  return [before.length ? Math.max(...before) : Math.max(...angles) - TAU, after.length ? Math.min(...after) : Math.min(...angles) + TAU]
}

// Where a seat put down at (x, y) ends up: right there if it fits, else the nearest place that does
// and still comes between the same two seats as where it was put down. Nobody else moves.
// Null when there is no such place, or when put down well outside the box.
export function freePlace(shape, others, x, y) {
  if (x < -15 || x > 115 || y < -15 || y > 115) return null
  if (fits(shape, others, { x, y })) return { x, y }
  if (!others.length) return null
  const [from, to] = between(others, { x, y })
  const inTurn = (p) => {
    const angle = seatAngle({ x: p.x / 100, y: p.y / 100 })
    return [angle, angle - TAU, angle + TAU].some((value) => value > from && value < to)
  }
  const start = { x: Math.min(SEAT_BOUNDS.right, Math.max(SEAT_BOUNDS.left, x)), y: Math.min(SEAT_BOUNDS.bottom, Math.max(SEAT_BOUNDS.top, y)) }
  // Rings round the nearest point inside the box, finer close by; once one fits, rings as far again
  // as that point is from where the seat was put down may still hold a nearer one.
  const outside = Math.hypot((start.x - x) * PX.x, (start.y - y) * PX.y)
  let best = null
  let bestCost = Infinity
  let found = 0
  const ring = (r, step) => {
    const around = Math.max(8, Math.round((TAU * r) / step))
    for (let k = 0; k < around; k += 1) {
      // Points past the edge of the box are taken to the edge, so a narrow room along it is found too.
      const p = { x: Math.min(SEAT_BOUNDS.right, Math.max(SEAT_BOUNDS.left, start.x + (r * Math.cos((k * TAU) / around)) / PX.x)), y: Math.min(SEAT_BOUNDS.bottom, Math.max(SEAT_BOUNDS.top, start.y + (r * Math.sin((k * TAU) / around)) / PX.y)) }
      if (!fits(shape, others, p) || !inTurn(p)) continue
      const cost = Math.hypot((p.x - x) * PX.x, (p.y - y) * PX.y)
      if (cost < bestCost) { bestCost = cost; best = p }
    }
  }
  let until = 520
  for (let r = 1; r <= until; r += r < 40 ? 1 : 3) {
    ring(r, r < 40 ? 1 : 3)
    if (best && !found) { found = r; until = r + Math.ceil(outside) + 3 }
  }
  // Far out the rings are coarse: go over the last few finely, so a narrow gap is not missed.
  if (found >= 40) for (let r = found - 6; r <= found; r += 1) ring(r, 1)
  return best
}

// One seat moved to (x, y). Returns what the room is sent: the new turn order and everybody's place
// in it, as x and y from 0 to 1 rounded to four places, plus where every seat (by its index now)
// would be drawn, in percent. Null when nothing would change.
// Where there is room between the two seats it was put down between, it goes there and nobody else
// moves. Where there is none, it still takes its turn between them: the places stay as they are, and
// the people from there round to its old place each move one place along.
export function moveSeat(shape, players, places, index, x, y) {
  if (x < -15 || x > 115 || y < -15 || y > 115) return null
  // A seat that is not there (the list changed under a drag) goes nowhere.
  if (!players?.[index] || !places?.[index] || places.length !== players.length) return null
  const others = places.filter((_, other) => other !== index)
  const spot = freePlace(shape, others, x, y)
  if (spot) {
    if (Math.hypot((spot.x - places[index].x) * PX.x, (spot.y - places[index].y) * PX.y) < 2) return null
    const shown = places.map((place, other) => (other === index ? spot : place))
    const seats = turnOrder(players.map((player, other) => ({ id: player.id, x: fourPlaces(shown[other].x / 100), y: fourPlaces(shown[other].y / 100) })))
    return { order: seats.map((seat) => seat.id), spots: seats.map((seat) => [seat.x, seat.y]), shown, moved: false }
  }
  // Seats are in turn order already, so the gap is after the last seat before it by angle.
  const angle = seatAngle({ x: x / 100, y: y / 100 })
  const rest = players.filter((_, other) => other !== index)
  const after = rest.reduce((last, player, other) => (seatAngle({ x: others[other].x / 100, y: others[other].y / 100 }) <= angle ? other : last), rest.length - 1)
  const order = [...rest.slice(0, after + 1), players[index], ...rest.slice(after + 1)]
  if (order.every((player, other) => player === players[other])) return null
  const shown = players.map((player) => places[order.indexOf(player)])
  return { order: order.map((player) => player.id), spots: places.map((place) => [fourPlaces(place.x / 100), fourPlaces(place.y / 100)]), shown, moved: true }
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
    if (!game) return { seat, leader: false, team: false, vote: null, mark: players[index]?.ready ? '已準備' : '', played: null, lady: false }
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
    // Who holds the Lady of the Lake is open to all (rule book p. 8).
    const lady = !!game.lady && game.stage !== 'over' && game.lady.holder === seat
    return { seat, leader: game.stage !== 'over' && game.leader === seat, team: onTeam, vote, mark, played, lady }
  })
}

const SHORT = { merlin: '梅林', percival: '派西', loyal: '忠臣', mordred: '莫德', morgana: '莫甘', assassin: '刺客', oberon: '奧伯', minion: '爪牙', lancelot: '藍斯', good: '好人', evil: '壞人', unsure: '不確定' }
// A guess names one Lancelot: which of the two he is, the guesser cannot tell.
const NOTE_ROLE = (id) => (id.startsWith('lancelot-') ? 'lancelot' : id)
const NOTE_LABEL = (id) => (id === 'lancelot' ? '藍斯洛特' : ROLES[id].name)
const SIDES = [
  { id: 'good', label: '好人' },
  { id: 'evil', label: '壞人' },
  { id: 'unsure', label: '不確定' }
]

// The roles in this game (every phone is told them), or else the usual ones for its size, each once,
// then the plain guesses.
export function noteOptions(count, roleIds = null) {
  const ids = [...new Set((roleIds ?? (ROLE_SETS[count] ?? []).map((role) => role.id)).map(NOTE_ROLE))]
  return [...ids.map((id) => ({ id, label: NOTE_LABEL(id) })), ...SIDES].map((option) => ({ ...option, short: SHORT[option.id] }))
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
        // Only this game's: another game in the same room, even a later one, has other roles.
        if (typeof saved.game !== 'string' || saved.game !== view?.game?.id) return {}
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
        storage.setItem(key(code), JSON.stringify({ player: view?.playerId, game: view?.game?.id, step: view?.game?.step, progress: progress(view), notes: clean(notes) }))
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
