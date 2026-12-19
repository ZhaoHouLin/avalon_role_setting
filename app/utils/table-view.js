// The table each phone draws: where every seat sits, what is marked beside it,
// and the guesses this phone keeps about the others. Works from this seat's own state only.
import { ROLE_SETS } from './avalon.js'

const TAU = Math.PI * 2
// The table box is 1.3 times as tall as it is wide.
const ASPECT = 1.3
// Seats per side of a square table, going round from this phone at the bottom:
// [bottom, left, top, right]. The bottom side holds only this phone.
const SQUARE_SIDES = { 5: [1, 1, 2, 1], 6: [1, 2, 1, 2], 7: [1, 2, 2, 2], 8: [1, 2, 3, 2], 9: [1, 3, 2, 3], 10: [1, 3, 3, 3] }
const EDGE = { left: 12, right: 88, top: 10, bottom: 90 }
const spread = (count, from, to) => Array.from({ length: count }, (_, index) => from + ((index + 0.5) * (to - from)) / count)

function squareSpots(count) {
  const [, left, top, right] = SQUARE_SIDES[count]
  return [
    { x: 50, y: EDGE.bottom },
    ...spread(left, 80, 20).map((y) => ({ x: EDGE.left, y })),
    ...spread(top, 16, 84).map((x) => ({ x, y: EDGE.top })),
    ...spread(right, 20, 80).map((y) => ({ x: EDGE.right, y }))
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
  const points = Array.from({ length: steps + 1 }, (_, index) => ring(TAU / 4 + (index * TAU) / steps))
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

// Percent positions inside the table box. This phone sits at the bottom middle and the
// seats follow the join order clockwise, so the next leader is always the next seat along.
export function seatPositions(count, shape, me) {
  const spots = shape === 'square' && SQUARE_SIDES[count] ? squareSpots(count) : roundSpots(count)
  const start = me >= 1 && me <= count ? me : 1
  return Array.from({ length: count }, (_, index) => {
    const seat = index + 1
    const spot = spots[(seat - start + count) % count]
    return { seat, x: Math.round(spot.x * 100) / 100, y: Math.round(spot.y * 100) / 100 }
  })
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

// Tells one game from the next without keeping the role itself in storage.
export function noteFingerprint(view) {
  const text = `${view?.role?.id ?? ''}|${view?.role?.hint ?? ''}`
  let hash = 0x811c9dc5
  for (const char of text) {
    hash ^= char.codePointAt(0)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

function clean(notes) {
  const kept = {}
  for (const [key, value] of Object.entries(notes ?? {})) {
    const seat = Number(key)
    if (/^\d{1,2}$/.test(key) && seat >= 1 && seat <= 10 && NOTE_IDS.has(value)) kept[seat] = value
  }
  return kept
}

// Guesses stay on this phone only. They last through a reload of the same game and are
// dropped for the next one: another deal, or fewer votes than when they were written.
export function createNoteStore(storage, space = '') {
  const key = (code) => `avalon-notes:${space}${code}`
  return {
    load(code, view) {
      try {
        const saved = JSON.parse(storage?.getItem(key(code)) ?? 'null')
        if (!saved || saved.game !== noteFingerprint(view) || progress(view) < saved.progress) return {}
        return clean(saved.notes)
      } catch {
        return {}
      }
    },
    save(code, view, notes) {
      try {
        storage?.setItem(key(code), JSON.stringify({ game: noteFingerprint(view), progress: progress(view), notes: clean(notes) }))
      } catch { /* a full or blocked storage just means the notes are not kept */ }
    },
    clear(code) {
      try { storage?.removeItem(key(code)) } catch { /* nothing kept */ }
    }
  }
}
