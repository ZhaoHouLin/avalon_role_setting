import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROLES, SIDE_COUNTS, LANCELOT_VARIANTS, LANCELOT_NAMES, LANCELOT_NOTES, getKnowledge } from '../app/utils/avalon.js'
import { TEAM_SIZES, questTrack } from '../app/utils/game-guide.js'
import { RULES } from '../app/utils/rules-text.js'

test('every role has its card, its side and what it knows, taken from the game rules', () => {
  assert.deepEqual(RULES.roles.map((role) => role.id).sort(), Object.keys(ROLES).sort())
  for (const role of RULES.roles) {
    assert.equal(role.name, ROLES[role.id].name)
    assert.equal(role.allegiance, ROLES[role.id].allegiance)
    assert.equal(role.description, ROLES[role.id].description)
    assert.ok(role.description.length > 0, `${role.id} has no description`)
  }
})

test('who sees whom is what the deal itself gives each role', () => {
  // One of every role at one table, as the game would seat them.
  const table = Object.values(ROLES).map((role, index) => ({ id: role.id, allegiance: role.allegiance, seat: index + 1 }))
  for (const role of RULES.roles) {
    const seat = table.find((item) => item.id === role.id).seat
    const seen = getKnowledge(seat, table).map((s) => table[s - 1].id).sort()
    assert.deepEqual([...role.sees].sort(), seen, `${role.id} sees`)
  }
})

test('the quest table matches the game: team sizes, sides and the quest that needs two fails', () => {
  assert.deepEqual(RULES.counts.map((row) => row.players), [5, 6, 7, 8, 9, 10])
  for (const row of RULES.counts) {
    assert.deepEqual(row.sizes, TEAM_SIZES[row.players])
    assert.deepEqual([row.good, row.evil], SIDE_COUNTS[row.players])
    const track = questTrack({ results: [], stage: 'team', quest: 1 }, row.players)
    assert.deepEqual(row.twoFails, track.map((quest) => quest.twoFails))
  }
})

test('the three Lancelot games are the ones the lobby offers, and the page says they are not confirmed', () => {
  assert.deepEqual(RULES.lancelot.variants.map((v) => v.id), [...LANCELOT_VARIANTS])
  for (const v of RULES.lancelot.variants) {
    assert.equal(v.name, LANCELOT_NAMES[v.id])
    assert.equal(v.note, LANCELOT_NOTES[v.id])
  }
  assert.match(RULES.lancelot.status, /未確認/)
  assert.ok(RULES.lady.some((item) => /未確認/.test(item.status ?? '')), 'the Lady rule the book leaves open is marked')
})

test('the rules page reads no room, seat or role of anybody', () => {
  const page = readFileSync(resolve('app/pages/rules.vue'), 'utf8')
  for (const word of ['multiplayer', 'live-room', 'seat-store', 'localStorage', 'sessionStorage', 'fetch(', 'useRoute']) {
    assert.ok(!page.includes(word), `rules.vue must not use ${word}`)
  }
  const config = readFileSync(resolve('nuxt.config.ts'), 'utf8')
  assert.match(config, /'\/rules'/, 'the rules page is built with the site')
})
