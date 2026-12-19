import test from 'node:test'
import assert from 'node:assert/strict'
import { seatPositions, tableMarks, noteOptions, createNoteStore, swapSeats } from '../app/utils/table-view.js'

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

// A playing view as this phone gets it: everything public, plus this seat's own role and hint.
const playing = ({ role = 'merlin', hint = '你知道的座位：4、5', player = 'p-1', step = 7, history = [], results = [] } = {}) => ({
  phase: 'playing', playerId: player, role: { id: role, name: role, hint },
  game: { step, history, results, roles: null }
})

test('the saved notes are the same whatever the role, so they cannot tell which role this phone had', () => {
  const ROLES = [
    ['merlin', '你知道的座位：4、5'], ['percival', '你知道的座位：1、3'], ['loyal', ''],
    ['morgana', '你知道的座位：2'], ['assassin', '你知道的座位：3'], ['mordred', '你知道的座位：1'], ['oberon', '']
  ]
  const saved = new Set()
  for (const [role, hint] of ROLES) {
    const storage = memory()
    createNoteStore(storage).save('ABCD2345', playing({ role, hint }), { 2: 'evil', 4: 'merlin' })
    saved.add(JSON.stringify([...storage.data]))
  }
  assert.equal(saved.size, 1)
  // And what is saved under one role is read back under any other: the role takes no part.
  const storage = memory()
  createNoteStore(storage).save('ABCD2345', playing({ role: 'merlin' }), { 2: 'evil' })
  for (const [role, hint] of ROLES) assert.deepEqual(createNoteStore(storage).load('ABCD2345', playing({ role, hint })), { 2: 'evil' })
  assert.deepEqual(JSON.parse(storage.data.get('avalon-notes:ABCD2345')), { player: 'p-1', step: 7, progress: 0, notes: { 2: 'evil' } })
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
