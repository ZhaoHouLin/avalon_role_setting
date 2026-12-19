import test from 'node:test'
import assert from 'node:assert/strict'
import { seatPositions, tableMarks, noteOptions, createNoteStore, swapSeats, seatPlaces, turnOrder, freePlace, moveSeat, overMiddle, SEAT_BOUNDS } from '../app/utils/table-view.js'

const near = (a, b) => Math.abs(a - b) < 0.01

test('every seat gets a place inside the box, in seat order, with seat 1 at the top middle', () => {
  for (const shape of ['round', 'square']) {
    for (let n = 5; n <= 10; n += 1) {
      const places = seatPositions(n, shape)
      assert.equal(places.length, n)
      assert.deepEqual(places.map((p) => p.seat), Array.from({ length: n }, (_, i) => i + 1))
      for (const p of places) assert.ok(p.x >= 5 && p.x <= 95 && p.y >= 5 && p.y <= 95, `${shape} ${n} ${JSON.stringify(p)}`)
      assert.ok(near(places[0].x, 50), `${shape} ${n}: seat 1 in the middle`)
      assert.ok(places[0].y === Math.min(...places.map((p) => p.y)), `${shape} ${n}: seat 1 at the top`)
    }
  }
})

test('every phone in the room draws every seat in the same place, whoever is looking', () => {
  for (const shape of ['round', 'square']) {
    for (let n = 5; n <= 10; n += 1) {
      const views = Array.from({ length: n }, (_, index) => JSON.stringify(seatPositions(n, shape, index + 1)))
      assert.equal(new Set(views).size, 1, `${shape} ${n}`)
      assert.equal(views[0], JSON.stringify(seatPositions(n, shape)))
    }
  }
})

test('neighbours sit apart: no two seats closer than a seat tag on a 360 px phone', () => {
  for (const shape of ['round', 'square']) {
    for (let n = 5; n <= 10; n += 1) {
      const places = seatPositions(n, shape)
      for (const a of places) for (const b of places) {
        if (a === b) continue
        // A seat is 66 px wide and up to 76 px tall; the box is about 310 × 403 px on a 360 px phone.
        const dx = Math.abs(a.x - b.x) * 3.1
        const dy = Math.abs(a.y - b.y) * 4.03
        assert.ok(dx >= 68 || dy >= 76, `${shape} ${n}: seats ${a.seat} and ${b.seat} overlap (${dx.toFixed(0)}, ${dy.toFixed(0)})`)
      }
    }
  }
})

test('the order goes clockwise from seat 1, so the next leader is the next seat along', () => {
  for (const shape of ['round', 'square']) {
    for (let n = 5; n <= 10; n += 1) {
      const places = seatPositions(n, shape)
      // Seat 2 is to the right of seat 1 at the top; the last seat is to its left.
      assert.ok(places[1].x > places[0].x, `${shape} ${n}: seat 2 on the right`)
      assert.ok(places[n - 1].x < places[0].x, `${shape} ${n}: seat ${n} on the left`)
      // Going round, every seat turns the same way about the middle of the table.
      for (let i = 0; i < n; i += 1) {
        const a = places[i]
        const b = places[(i + 1) % n]
        const turn = (a.x - 50) * (b.y - 50) - (a.y - 50) * (b.x - 50)
        assert.ok(turn > 0, `${shape} ${n}: seats ${a.seat} to ${b.seat} go clockwise`)
      }
    }
  }
})

const game = (extra = {}) => ({ stage: 'team', leader: 2, team: null, voted: [], played: [], history: [], ...extra })

test('during a vote the table shows who has voted, never which way', () => {
  const marks = tableMarks(game({ stage: 'vote', team: [1, 2], voted: [1, 3], myVote: true }), 5)
  assert.deepEqual(marks.map((m) => m.mark), ['已投', '還沒', '已投', '還沒', '還沒'])
  assert.ok(marks.every((m) => m.vote === null))
  assert.deepEqual(marks.map((m) => m.team), [true, true, false, false, false])
  assert.deepEqual(marks.map((m) => m.leader), [false, true, false, false, false])
})

test('after the vote every seat shows approve or reject until the next team is sent', () => {
  const history = [{ quest: 1, leader: 1, team: [1, 2], votes: { 1: true, 2: true, 3: false, 5: false }, approved: false }]
  const team = tableMarks(game({ stage: 'team', leader: 2, history }), 5)
  assert.deepEqual(team.map((m) => m.vote), ['approve', 'approve', 'reject', null, 'reject'])
  assert.deepEqual(team.map((m) => m.mark), ['贊成', '贊成', '反對', '沒投', '反對'])
  const quest = tableMarks(game({ stage: 'quest', team: [1, 2], played: [2], history: [{ ...history[0], approved: true }] }), 5)
  assert.deepEqual(quest.map((m) => m.vote), ['approve', 'approve', 'reject', null, 'reject'])
  assert.deepEqual(quest.map((m) => m.played), ['還沒', '已出', null, null, null])
  const next = tableMarks(game({ stage: 'vote', team: [2, 3], voted: [], history }), 5)
  assert.ok(next.every((m) => m.vote === null))
})

test('quest cards never reach the table: only who has played', () => {
  const marks = tableMarks(game({ stage: 'quest', team: [1, 3], played: [1, 3], myCard: false, results: [{ quest: 1, fails: 1 }], history: [] }), 5)
  assert.equal(JSON.stringify(marks).includes('失敗'), false)
  assert.equal(JSON.stringify(marks).includes('成功'), false)
})

test('the lobby shows who is ready', () => {
  const marks = tableMarks(null, 3, [{ ready: true }, { ready: false }, { ready: true }])
  assert.deepEqual(marks.map((m) => m.mark), ['已準備', '', '已準備'])
})

test('note choices are the roles of this game, then good, evil and unsure', () => {
  assert.deepEqual(noteOptions(5).map((o) => o.label), ['梅林', '派西維爾', '亞瑟的忠臣', '莫甘娜', '刺客', '好人', '壞人', '不確定'])
  assert.deepEqual(noteOptions(10).map((o) => o.id), ['merlin', 'percival', 'loyal', 'mordred', 'morgana', 'assassin', 'oberon', 'good', 'evil', 'unsure'])
  for (const option of noteOptions(10)) assert.ok([...option.short].length <= 3, option.short)
})

function memory() {
  const data = new Map()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
}

// A playing view as this phone gets it: everything public, plus this seat's own role and whom it knows.
const playing = ({ role = 'merlin', knows = [4, 5], player = 'p-1', game = 'g-1', step = 7, history = [], results = [] } = {}) => ({
  phase: 'playing', playerId: player, role: { id: role, name: role, knows },
  game: { id: game, step, history, results, roles: null }
})

test('the saved notes are the same whatever the role, so they cannot tell which role this phone had', () => {
  const ROLES = [
    ['merlin', [4, 5]], ['percival', [1, 3]], ['loyal', []],
    ['morgana', [2]], ['assassin', [3]], ['mordred', [1]], ['oberon', []]
  ]
  const saved = new Set()
  for (const [role, knows] of ROLES) {
    const storage = memory()
    createNoteStore(storage).save('ABCD2345', playing({ role, knows }), { 2: 'evil', 4: 'merlin' })
    saved.add(JSON.stringify([...storage.data]))
  }
  assert.equal(saved.size, 1)
  // And what is saved under one role is read back under any other: the role takes no part.
  const storage = memory()
  createNoteStore(storage).save('ABCD2345', playing({ role: 'merlin' }), { 2: 'evil' })
  for (const [role, knows] of ROLES) assert.deepEqual(createNoteStore(storage).load('ABCD2345', playing({ role, knows })), { 2: 'evil' })
  assert.deepEqual(JSON.parse(storage.data.get('avalon-notes:ABCD2345')), { player: 'p-1', game: 'g-1', step: 7, progress: 0, notes: { 2: 'evil' } })
})

test('notes survive a reload of the same game, later in it', () => {
  const storage = memory()
  const notes = createNoteStore(storage)
  notes.save('ABCD2345', playing(), { 2: 'evil', 4: 'merlin' })
  assert.deepEqual(notes.load('ABCD2345', playing()), { 2: 'evil', 4: 'merlin' })
  assert.deepEqual(notes.load('ABCD2345', playing({ step: 12, history: [{}], results: [{}] })), { 2: 'evil', 4: 'merlin' })
})

test('notes are not read back by another seat, at an earlier point, or from an older kind of record', () => {
  const storage = memory()
  const notes = createNoteStore(storage)
  notes.save('ABCD2345', playing({ step: 9, history: [{}, {}] }), { 3: 'good' })
  assert.deepEqual(notes.load('ABCD2345', playing({ player: 'p-2', step: 9, history: [{}, {}] })), {})
  assert.deepEqual(notes.load('ABCD2345', playing({ step: 8, history: [{}, {}] })), {})
  assert.deepEqual(notes.load('ABCD2345', playing({ step: 10, history: [{}] })), {})
  storage.setItem('avalon-notes:ABCD2345', JSON.stringify({ game: 'k3x9z', progress: 0, notes: { 2: 'evil' } }))
  assert.deepEqual(notes.load('ABCD2345', playing()), {})
  storage.setItem('avalon-notes:ABCD2345', JSON.stringify({ player: 'p-1', step: 7, progress: 0, notes: { 2: 'evil' } }))
  assert.deepEqual(notes.load('ABCD2345', playing()), {})
})

test('notes from an earlier game are never read back, even by the same seat later on (a phone that comes back with a QR code)', () => {
  const storage = memory()
  const notes = createNoteStore(storage)
  // The old phone wrote a guess in game g-1; the seat moved on, a new game started much later.
  notes.save('ABCD2345', playing({ game: 'g-1', step: 7 }), { 2: 'merlin' })
  assert.deepEqual(notes.load('ABCD2345', playing({ game: 'g-2', step: 31, history: [{}, {}], results: [{}] })), {})
  assert.deepEqual(notes.load('ABCD2345', playing({ game: null, step: 31 })), {})
  assert.deepEqual(notes.load('ABCD2345', playing({ game: 'g-1', step: 8 })), { 2: 'merlin' })
})

test('notes are kept per room and per seat space, and clearing one leaves the others', () => {
  const storage = memory()
  createNoteStore(storage, 't1:').save('ABCD2345', playing(), { 2: 'evil', 9: 'bogus', x: 'good' })
  createNoteStore(storage, 't2:').save('ABCD2345', playing(), { 3: 'good' })
  createNoteStore(storage, 't1:').save('WXYZ6789', playing(), { 5: 'merlin' })
  assert.deepEqual(createNoteStore(storage, 't1:').load('ABCD2345', playing()), { 2: 'evil' })
  assert.deepEqual(createNoteStore(storage, 't2:').load('ABCD2345', playing()), { 3: 'good' })
  assert.deepEqual(createNoteStore(storage, 't1:').load('WXYZ6789', playing()), { 5: 'merlin' })
  assert.deepEqual(createNoteStore(storage, 't2:').load('WXYZ6789', playing()), {})
  assert.deepEqual([...storage.data.keys()].sort(), ['avalon-notes:t1:ABCD2345', 'avalon-notes:t1:WXYZ6789', 'avalon-notes:t2:ABCD2345'])
  createNoteStore(storage, 't1:').clear('ABCD2345')
  assert.deepEqual(createNoteStore(storage, 't1:').load('ABCD2345', playing()), {})
  assert.deepEqual(createNoteStore(storage, 't1:').load('WXYZ6789', playing()), { 5: 'merlin' })
  assert.deepEqual(createNoteStore(storage, 't2:').load('ABCD2345', playing()), { 3: 'good' })
})

test('a broken or missing storage just means no notes, and saving says whether it worked', () => {
  const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  assert.equal(createNoteStore(broken).save('ABCD2345', playing(), { 2: 'evil' }), false)
  assert.equal(createNoteStore(null).save('ABCD2345', playing(), { 2: 'evil' }), false)
  assert.equal(createNoteStore(memory()).save('ABCD2345', playing(), { 2: 'evil' }), true)
  assert.deepEqual(createNoteStore(broken).load('ABCD2345', playing()), {})
  assert.deepEqual(createNoteStore(null).load('ABCD2345', playing()), {})
  assert.doesNotThrow(() => createNoteStore(broken).clear('ABCD2345'))
})

test('swapping two seats gives the full new order of player ids, and the same seat twice changes nothing', () => {
  const players = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id.toUpperCase() }))
  assert.deepEqual(swapSeats(players, 2, 5), ['a', 'e', 'c', 'd', 'b'])
  assert.deepEqual(swapSeats(players, 5, 2), ['a', 'e', 'c', 'd', 'b'])
  assert.deepEqual(swapSeats(players, 1, 3), ['c', 'b', 'a', 'd', 'e'])
  assert.deepEqual(swapSeats(players, 4, 4), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(players.map((p) => p.id), ['a', 'b', 'c', 'd', 'e'])
  assert.throws(() => swapSeats(players, 0, 2), RangeError)
  assert.throws(() => swapSeats(players, 2, 6), RangeError)
})

// Card 487: seats anywhere around the table, turns by the angle about the middle.
const SHAPES = ['round', 'square']
const COUNTS = [5, 6, 7, 8, 9, 10]
// A seat tag is 69 × 77 px on the smallest table drawn (310 × 403 px), in percent of the box.
const apart = (a, b) => Math.abs(a.x - b.x) * 3.1 >= 69 || Math.abs(a.y - b.y) * 4.03 >= 77
const people = (n, spots) => Array.from({ length: n }, (_, i) => ({ id: `p-${i + 1}`, name: `P${i + 1}`, ...(spots ? { x: spots[i][0], y: spots[i][1] } : {}) }))
const allowed = (shape, p) => p.x >= SEAT_BOUNDS.left && p.x <= SEAT_BOUNDS.right && p.y >= SEAT_BOUNDS.top && p.y <= SEAT_BOUNDS.bottom && !overMiddle(p)
let seed = 11
const random = () => (seed = (seed * 9301 + 49297) % 233280) / 233280

test('a room whose seats were never moved is drawn as before; placed seats are drawn exactly where they were put', () => {
  for (const shape of SHAPES) {
    for (const n of COUNTS) {
      assert.deepEqual(seatPlaces(people(n), shape), seatPositions(n, shape), `${shape} ${n}`)
      // The usual places are fair places to put a seat.
      for (const place of seatPlaces(people(n), shape)) assert.ok(allowed(shape, place), `${shape} ${n} ${JSON.stringify(place)}`)
    }
  }
  const spots = [[0.5, 0.08], [0.8, 0.15], [0.85, 0.5], [0.5, 0.92], [0.15, 0.5]]
  assert.deepEqual(seatPlaces(people(5, spots), 'round').map(({ x, y }) => [x, y]), spots.map(([x, y]) => [x * 100, y * 100]))
  // Half placed (an old record) falls back to the usual places.
  const half = people(5, spots).map((p, i) => (i === 2 ? { id: p.id, name: p.name } : p))
  assert.deepEqual(seatPlaces(half, 'square'), seatPositions(5, 'square'))
})

test('turns go clockwise from straight up about the middle of the table, as drawn, the same way the room does it', () => {
  const spots = { a: [0.5, 0.08], b: [0.15, 0.5], c: [0.85, 0.5], d: [0.5, 0.92], e: [0.8, 0.15] }
  assert.deepEqual(turnOrder(Object.entries(spots).map(([id, [x, y]]) => ({ id, x, y }))).map((s) => s.id), ['a', 'e', 'c', 'd', 'b'])
  // Straight up is first, just left of it is last.
  assert.deepEqual(turnOrder([{ id: 'l', x: 0.49, y: 0.1 }, { id: 'r', x: 0.51, y: 0.1 }, { id: 'u', x: 0.5, y: 0.1 }]).map((s) => s.id), ['u', 'r', 'l'])
  // The usual places are already in turn order.
  for (const shape of SHAPES) for (const n of COUNTS) {
    const places = seatPositions(n, shape).map((p, i) => ({ id: String(i), x: p.x / 100, y: p.y / 100 }))
    assert.deepEqual(turnOrder(places).map((p) => p.id), places.map((p) => p.id), `${shape} ${n}`)
  }
})

test('a seat put down in open space stays exactly there: no pulling to the edge, nobody pushed', () => {
  for (const shape of SHAPES) {
    const others = seatPositions(5, shape).slice(1)
    for (const spot of [{ x: 20, y: 12 }, { x: 80, y: 88 }, { x: 15, y: 90 }]) {
      if (!others.every((o) => apart(o, spot))) continue
      assert.deepEqual(freePlace(shape, others, spot.x, spot.y), spot, `${shape} ${JSON.stringify(spot)}`)
    }
  }
})

test('a seat put down on somebody, over the middle of the table or past the edge of the box moves the least it takes to fit; far outside, nothing', () => {
  for (const shape of SHAPES) {
    for (const n of COUNTS) {
      const others = seatPositions(n, shape).slice(1)
      for (let k = 0; k < 60; k += 1) {
        const want = { x: -5 + random() * 110, y: -5 + random() * 110 }
        const got = freePlace(shape, others, want.x, want.y)
        // It takes the turn the place it was put down would, and no place that fits and takes that
        // turn is clearly nearer (checked on a 1 % grid); with no such place at all, there is none.
        const turnAt = (p) => { const seats = turnOrder([...others.map((o, i) => ({ id: `o${i}`, x: o.x / 100, y: o.y / 100 })), { id: 'me', x: p.x / 100, y: p.y / 100 }]); const at = seats.findIndex((s) => s.id === 'me'); return seats[(at + seats.length - 1) % seats.length].id }
        if (got) {
          assert.ok(allowed(shape, got) && others.every((o) => apart(o, got)), `${shape} ${n}: ${JSON.stringify(want)} → ${JSON.stringify(got)}`)
          assert.equal(turnAt(got), turnAt(want), `${shape} ${n}: ${JSON.stringify(want)} → ${JSON.stringify(got)} changed its turn`)
        }
        const d = (p) => Math.hypot((p.x - want.x) * 3.1, (p.y - want.y) * 4.03)
        for (let x = 0; x <= 100; x += 1) for (let y = 0; y <= 100; y += 1) {
          const p = { x, y }
          if (allowed(shape, p) && others.every((o) => apart(o, p)) && turnAt(p) === turnAt(want)) assert.ok(got && d(p) >= d(got) - 4, `${shape} ${n}: ${JSON.stringify(want)} → ${JSON.stringify(got)}, but ${x},${y} is nearer`)
        }
      }
      assert.equal(freePlace(shape, others, 50, 160), null, `${shape} ${n}: far below the box`)
    }
  }
  // The table top is fine, only not over the word in its middle.
  assert.ok(overMiddle({ x: 50, y: 50 }) && overMiddle({ x: 60, y: 58 }))
  assert.ok(!overMiddle({ x: 50, y: 30 }) && !overMiddle({ x: 30, y: 50 }) && !overMiddle({ x: 50, y: 12 }))
})

test('moving a seat gives the new turn order and every place, rounded the way the room keeps them; dropped where it was, nothing', () => {
  const players = people(5)
  const places = seatPlaces(players, 'round')
  // The last seat (left side) moved to the right, between seats 2 and 3.
  const between = { x: (places[1].x + places[2].x) / 2 + 6, y: (places[1].y + places[2].y) / 2 }
  const moved = moveSeat('round', players, places, 4, between.x, between.y)
  assert.deepEqual(moved.order, ['p-1', 'p-2', 'p-5', 'p-3', 'p-4'])
  assert.equal(moved.spots.length, 5)
  for (const [x, y] of moved.spots) assert.ok(Math.round(x * 10000) / 10000 === x && Math.round(y * 10000) / 10000 === y && x >= 0 && x <= 1 && y >= 0 && y <= 1)
  assert.deepEqual(turnOrder(moved.order.map((id, i) => ({ id, x: moved.spots[i][0], y: moved.spots[i][1] }))).map((s) => s.id), moved.order)
  // Everybody else keeps their place.
  for (const [i, id] of moved.order.entries()) if (id !== 'p-5') {
    const was = places[players.findIndex((p) => p.id === id)]
    assert.ok(Math.abs(moved.spots[i][0] * 100 - was.x) < 0.01 && Math.abs(moved.spots[i][1] * 100 - was.y) < 0.01, id)
  }
  assert.equal(moveSeat('round', players, places, 4, places[4].x + 0.1, places[4].y), null)
  assert.equal(moveSeat('round', players, places, 4, 50, 170), null)
  // Moved across the top: it now comes first.
  const top = moveSeat('square', people(6), seatPlaces(people(6), 'square'), 5, 62, 9)
  assert.equal(top.order[1], 'p-6')
})

test('dropped between two neighbours, a seat comes between them in turn: in the room there if any, else the others move one place along', () => {
  let crowded = 0
  for (const shape of SHAPES) {
    for (const n of COUNTS) {
      const players = people(n)
      const places = seatPlaces(players, shape)
      for (let a = 0; a < n; a += 1) {
        const b = (a + 1) % n
        const mover = (b + 1) % n
        if (mover === a) continue
        const point = { x: (places[a].x + places[b].x) / 2, y: (places[a].y + places[b].y) / 2 }
        const moved = moveSeat(shape, players, places, mover, point.x, point.y)
        assert.ok(moved, `${shape} ${n}: ${mover + 1} between ${a + 1} and ${b + 1}`)
        const at = moved.order.indexOf(players[mover].id)
        const before = moved.order[(at + n - 1) % n]
        const after = moved.order[(at + 1) % n]
        assert.deepEqual([before, after], [players[a].id, players[b].id], `${shape} ${n}: ${mover + 1} between ${a + 1} and ${b + 1} → ${moved.order}`)
        if (!moved.moved) {
          // There was room: everybody else keeps their place.
          for (const [i, id] of moved.order.entries()) if (id !== players[mover].id) {
            const was = places[players.findIndex((p) => p.id === id)]
            assert.ok(Math.abs(moved.spots[i][0] * 100 - was.x) < 0.01 && Math.abs(moved.spots[i][1] * 100 - was.y) < 0.01)
          }
        } else {
          // No room: the places stay as they were, people move between them.
          assert.deepEqual(moved.spots, places.map((p) => [Math.round(p.x * 100) / 10000, Math.round(p.y * 100) / 10000]))
          assert.deepEqual(moved.shown.map((p, i) => moved.order.indexOf(players[i].id)), moved.shown.map((p) => places.indexOf(p)))
          crowded += 1
        }
      }
    }
  }
  assert.ok(crowded > 0)
})

test('moving a seat that is no longer there, or with places that do not match the players, does nothing and does not throw', () => {
  for (const shape of ['round', 'square']) {
    const players = Array.from({ length: 7 }, (_, i) => ({ id: `p${i}` }))
    const places = seatPlaces(players, shape)
    assert.equal(moveSeat(shape, players, places, 7, 50, 10), null)
    assert.equal(moveSeat(shape, players, places, -1, 50, 10), null)
    // The last seat left while it was dragged: one player fewer, the places drawn before.
    assert.equal(moveSeat(shape, players.slice(0, 6), places, 6, 50, 10), null)
    assert.equal(moveSeat(shape, players.slice(0, 6), places, 3, 50, 10), null)
    assert.notEqual(moveSeat(shape, players, places, 3, 50, 10), undefined)
  }
})
