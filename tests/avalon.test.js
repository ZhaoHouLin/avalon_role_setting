import test from 'node:test'
import assert from 'node:assert/strict'
import { ROLE_SETS, dealRoles, getKnowledge } from '../app/utils/avalon.js'

const deterministicRandom = () => {
  const values = [0.8, 0.2, 0.7, 0.1, 0.6, 0.3, 0.9, 0.4, 0.5]
  let index = 0
  return () => values[index++ % values.length]
}

test('supports every original player count with the original role composition', () => {
  assert.deepEqual(Object.keys(ROLE_SETS).map(Number), [5, 6, 7, 8, 9, 10])
  for (const [players, roles] of Object.entries(ROLE_SETS)) {
    assert.equal(roles.length, Number(players))
    assert.equal(roles.filter(role => role.id === 'merlin').length, 1)
    assert.equal(roles.filter(role => role.id === 'percival').length, 1)
    assert.equal(roles.filter(role => role.id === 'assassin').length, 1)
  }
})

test('every party size has the expected number of evil roles', () => {
  const expectedEvilCounts = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 }
  for (const [players, expected] of Object.entries(expectedEvilCounts)) {
    assert.equal(dealRoles(Number(players)).filter(role => role.allegiance === 'evil').length, expected)
  }
})

test('deals unique seats, resets private hints and returns reproducibly with injected RNG', () => {
  const roles = dealRoles(10, deterministicRandom())
  assert.equal(roles.length, 10)
  assert.deepEqual(roles.map(role => role.seat).sort((a, b) => a - b), [1,2,3,4,5,6,7,8,9,10])
  assert.ok(roles.every(role => typeof role.hint === 'string'))
  assert.deepEqual(roles, dealRoles(10, deterministicRandom()))
})

test('private knowledge follows the original Avalon rules for Mordred and Oberon', () => {
  const roles = dealRoles(10, () => 0.4)
  const at = id => roles.find(role => role.id === id).seat
  assert.equal(getKnowledge(roles.find((role) => role.id === 'merlin').seat, roles).includes(at('mordred')), false)
  assert.equal(getKnowledge(roles.find((role) => role.id === 'merlin').seat, roles).includes(at('oberon')), true)
  assert.equal(getKnowledge(roles.find((role) => role.id === 'percival').seat, roles).includes(at('merlin')), true)
  assert.equal(getKnowledge(roles.find((role) => role.id === 'percival').seat, roles).includes(at('morgana')), true)
  assert.equal(getKnowledge(roles.find((role) => role.id === 'oberon').seat, roles).length, 0)
  assert.ok(getKnowledge(roles.find((role) => role.id === 'assassin').seat, roles).includes(at('morgana')))
})

test('rejects unsupported player counts and invalid random values', () => {
  assert.throws(() => dealRoles(4), RangeError)
  assert.throws(() => dealRoles(10, () => 1), RangeError)
})
