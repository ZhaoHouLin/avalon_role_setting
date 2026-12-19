import test from 'node:test'
import assert from 'node:assert/strict'
import { botMove } from '../app/test-table/bot.js'

const players = (n, readyAll = true) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `玩家${i + 1}`, ready: readyAll, isHost: i === 0 }))
const good = { id: 'loyal', allegiance: 'good', hint: '' }
const evil = { id: 'assassin', allegiance: 'evil', hint: '你知道的座位：4' }
const g = (extra) => ({ step: 7, stage: 'team', quest: 1, leader: 1, rejects: 0, teamSize: 2, team: null, voted: [], played: [], canAssassinate: false, ...extra })
const v = (me, extra = {}) => ({ phase: 'playing', playerId: `p${me}`, players: players(5), role: good, game: g(), ...extra })
const fixed = (value) => () => value

test('in the lobby a bot gets ready, and a host bot starts once everybody is', () => {
  assert.deepEqual(botMove({ phase: 'lobby', playerId: 'p2', players: players(5, false) }), { type: 'ready' })
  assert.equal(botMove({ phase: 'lobby', playerId: 'p2', players: players(5) }), null)
  assert.deepEqual(botMove({ phase: 'lobby', playerId: 'p1', players: players(5) }), { type: 'start' })
  assert.equal(botMove({ phase: 'lobby', playerId: 'p1', players: players(4) }), null)
})

test('a leader bot picks itself and enough different seats; others wait', () => {
  const move = botMove(v(1, { game: g({ teamSize: 3 }) }), null, fixed(0.99))
  assert.equal(move.type, 'team')
  assert.equal(move.body.step, 7)
  assert.equal(move.body.seats.length, 3)
  assert.equal(new Set(move.body.seats).size, 3)
  assert.ok(move.body.seats.includes(1))
  assert.ok(move.body.seats.every((seat) => seat >= 1 && seat <= 5))
  assert.equal(botMove(v(2)), null)
})

test('a bot votes once, approving its own team or after four rejections', () => {
  const vote = (me, extra, r) => botMove(v(me, { game: g({ stage: 'vote', team: [1, 2], ...extra }) }), null, fixed(r))
  assert.deepEqual(vote(1, {}, 0.99), { type: 'vote', body: { step: 7, approve: true } })
  assert.deepEqual(vote(3, {}, 0.99), { type: 'vote', body: { step: 7, approve: false } })
  assert.deepEqual(vote(3, { rejects: 4 }, 0.99), { type: 'vote', body: { step: 7, approve: true } })
  assert.equal(vote(3, { voted: [3] }, 0.1), null)
})

test('a good bot always plays success; an evil bot may fail; a bot off the team does nothing', () => {
  const quest = (role, me, r, extra = {}) => botMove(v(me, { role, game: g({ stage: 'quest', team: [1, 2], ...extra }) }), null, fixed(r))
  assert.deepEqual(quest(good, 1, 0), { type: 'quest', body: { step: 7, success: true } })
  assert.deepEqual(quest(evil, 1, 0), { type: 'quest', body: { step: 7, success: false } })
  assert.deepEqual(quest(evil, 1, 0.9), { type: 'quest', body: { step: 7, success: true } })
  assert.equal(quest(good, 3, 0), null)
  assert.equal(quest(good, 1, 0, { played: [1] }), null)
})

test('the assassin bot names a seat it does not know as evil, and only when it may', () => {
  const pick = (r) => botMove(v(5, { role: evil, game: g({ stage: 'assassin', canAssassinate: true }) }), null, fixed(r))
  assert.deepEqual(pick(0), { type: 'assassinate', body: { step: 7, seat: 1 } })
  assert.deepEqual(pick(0.99), { type: 'assassinate', body: { step: 7, seat: 3 } })
  assert.equal(botMove(v(4, { role: evil, game: g({ stage: 'assassin', canAssassinate: false }) })), null)
})

test('a finished game or a missing view asks nothing of a bot', () => {
  assert.equal(botMove(v(1, { game: g({ stage: 'over' }) })), null)
  assert.equal(botMove(null), null)
})

test('the bot reads only what its own seat was sent', () => {
  const seen = new Set()
  const spy = (value, path = []) => (value && typeof value === 'object'
    ? new Proxy(value, { get: (target, key) => { if (typeof key === 'string') seen.add([...path, key].join('.')); return spy(target[key], [...path, key]) } })
    : value)
  botMove(spy(v(5, { role: evil, game: g({ stage: 'assassin', canAssassinate: true }) })), null, fixed(0.5))
  // A view is what the server sends to one seat; nothing else is passed in to look at.
  assert.ok([...seen].every((key) => /^(phase|playerId|players|role|game)(\.|$)/.test(key)), [...seen].join(' '))
})
