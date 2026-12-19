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

// A seat's place is how far round the table edge it sits: 0 at the top middle, going clockwise,
// measured as drawn. The host can put seats anywhere on the edge; the room keeps the places.
// Two seats overlap when their centres are closer than a seat both across and down, on the
// smallest table drawn: about 310 × 403 px on a 360 px phone, with seats 66 px wide and up to 76 px tall.
const BOX = { w: 310, h: 403 }
const CLEAR = { x: 69, y: 77 }
const STEPS = 1440
const edges = {}
const wrap = (step) => ((step % STEPS) + STEPS) % STEPS
const stepOf = (at) => wrap(Math.round(at * STEPS))
const twoPlaces = (value) => Math.round(value * 100) / 100

function outline(shape) {
  if (shape !== 'square') return Array.from({ length: 4001 }, (_, index) => ring(-TAU / 4 + (index * TAU) / 4000))
  const corners = [[50, EDGE.top], [EDGE.right, EDGE.top], [EDGE.right, EDGE.bottom], [EDGE.left, EDGE.bottom], [EDGE.left, EDGE.top], [50, EDGE.top]]
  const points = []
  for (let side = 0; side < corners.length - 1; side += 1) {
    const [[x1, y1], [x2, y2]] = [corners[side], corners[side + 1]]
    for (let k = 0; k < 400; k += 1) points.push({ x: x1 + ((x2 - x1) * k) / 400, y: y1 + ((y2 - y1) * k) / 400 })
  }
  points.push({ x: 50, y: EDGE.top })
  return points
}

const apart = (a, b) => (Math.abs(a.x - b.x) * BOX.w) / 100 >= CLEAR.x || (Math.abs(a.y - b.y) * BOX.h) / 100 >= CLEAR.y

// The edge cut into equal steps as drawn, and for every step how many steps on (and back)
// the nearest place is that a seat there would not overlap.
function edgeOf(shape) {
  const key = shape === 'square' ? 'square' : 'round'
  if (edges[key]) return edges[key]
  const raw = outline(key)
  const along = [0]
  for (let index = 1; index < raw.length; index += 1) {
    const [a, b] = [raw[index - 1], raw[index]]
    along.push(along[index - 1] + Math.hypot(((b.x - a.x) * BOX.w) / 100, ((b.y - a.y) * BOX.h) / 100))
  }
  const points = []
  let at = 0
  for (let step = 0; step < STEPS; step += 1) {
    const want = (along.at(-1) * step) / STEPS
    while (along[at + 1] < want) at += 1
    const part = (want - along[at]) / (along[at + 1] - along[at] || 1)
    points.push({ x: raw[at].x + (raw[at + 1].x - raw[at].x) * part, y: raw[at].y + (raw[at + 1].y - raw[at].y) * part })
  }
  const reach = (step, way) => {
    let gap = 1
    while (gap < STEPS && !apart(points[step], points[wrap(step + way * gap)])) gap += 1
    return gap
  }
  edges[key] = { points, next: points.map((_, step) => reach(step, 1)), back: points.map((_, step) => reach(step, -1)) }
  return edges[key]
}

export function edgePoint(shape, at) {
  const point = edgeOf(shape).points[stepOf(at)]
  return { x: twoPlaces(point.x), y: twoPlaces(point.y) }
}

// The place on the edge nearest to a point in the box, and how far away that point is in px.
export function edgeAt(shape, x, y) {
  const { points } = edgeOf(shape)
  let best = 0
  let distance = Infinity
  points.forEach((point, step) => {
    const d = Math.hypot(((point.x - x) * BOX.w) / 100, ((point.y - y) * BOX.h) / 100)
    if (d < distance) { distance = d; best = step }
  })
  return { at: best / STEPS, distance }
}

// Keeps seat `fixed` where it is and moves each other seat, in their order round the table, only
// as far as it takes for no two to overlap. Null when they cannot all fit with `fixed` there.
function settle(edge, steps, fixed) {
  const start = steps[fixed]
  const others = steps.map((step, index) => ({ index, d: wrap(step - start) }))
    .filter(({ index }) => index !== fixed)
    .sort((a, b) => a.d - b.d || a.index - b.index)
  let previous = 0
  for (const other of others) {
    other.d = Math.max(other.d, previous + edge.next[wrap(start + previous)])
    previous = other.d
  }
  let after = STEPS
  for (let k = others.length - 1; k >= 0; k -= 1) {
    others[k].d = Math.min(others[k].d, after - edge.back[wrap(start + after)])
    after = others[k].d
  }
  if (others.some((other, k) => other.d <= (k ? others[k - 1].d : 0) || other.d >= STEPS)) return null
  const result = [...steps]
  for (const other of others) result[other.index] = wrap(start + other.d)
  const points = result.map((step) => edge.points[step])
  for (let i = 0; i < points.length; i += 1) for (let j = i + 1; j < points.length; j += 1) if (!apart(points[i], points[j])) return null
  return result
}

// The same, moving `fixed` to the nearest place where everybody fits if they do not fit where it is.
function settleNear(edge, steps, fixed) {
  for (let shift = 0; shift <= STEPS / 2; shift += 1) {
    for (const way of shift ? [shift, -shift] : [0]) {
      const tried = [...steps]
      tried[fixed] = wrap(steps[fixed] + way)
      const result = settle(edge, tried, fixed)
      if (result) return result
    }
  }
  return steps
}

// Where every seat is drawn. A room whose seats were never moved is drawn as before; places that
// crowd each other are drawn apart, keeping seat 1 where it is and everybody's order.
export function seatPlaces(players, shape) {
  const count = players.length
  if (count && players.every((player) => typeof player?.at === 'number' && player.at >= 0 && player.at < 1)) {
    const edge = edgeOf(shape)
    return settleNear(edge, players.map((player) => stepOf(player.at)), 0).map((step, index) => {
      const point = edge.points[step]
      return { seat: index + 1, x: twoPlaces(point.x), y: twoPlaces(point.y), at: step / STEPS }
    })
  }
  return seatPositions(count, shape).map((place) => ({ ...place, at: edgeAt(shape, place.x, place.y).at }))
}

// Puts one seat at a place on the edge; the others make room. Returns everybody's new place.
// Seats pushed aside do not slide past the top, which would give everybody a new number: if room
// can only be made that way, the seat goes to the nearest place where it need not be.
export function placeSeat(shape, ats, index, at) {
  const edge = edgeOf(shape)
  const steps = ats.map(stepOf)
  const want = stepOf(at)
  const rest = (list) => list.map((step, other) => ({ step, other })).filter(({ other }) => other !== index)
    .sort((a, b) => a.step - b.step).map(({ other }) => other).join()
  const before = rest(steps)
  let fallback = null
  for (let shift = 0; shift <= STEPS / 2; shift += 1) {
    for (const way of shift ? [shift, -shift] : [0]) {
      const tried = [...steps]
      tried[index] = wrap(want + way)
      const result = settle(edge, tried, index)
      if (!result) continue
      if (rest(result) === before) return result.map((step) => step / STEPS)
      fallback ??= result
    }
  }
  return (fallback ?? steps).map((step) => step / STEPS)
}

// The order the seats are numbered in after a move: clockwise from the top.
export function orderByPlace(players, ats) {
  const sorted = players.map((player, index) => ({ id: player.id, at: ats[index] })).sort((a, b) => a.at - b.at)
  return { order: sorted.map(({ id }) => id), at: sorted.map(({ at }) => at) }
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
