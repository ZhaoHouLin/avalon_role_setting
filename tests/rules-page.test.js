import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROLES, SIDE_COUNTS, LANCELOT_VARIANTS, LANCELOT_NAMES, LANCELOT_NOTES, getKnowledge, roleList, roleCard } from '../app/utils/avalon.js'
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

// A table the way the game deals one: every role once, and a second minion, because empty evil
// places are all minions and minions see each other.
const fullTable = () => [...Object.values(ROLES), ROLES.minion].map((role, index) => ({ id: role.id, allegiance: role.allegiance, seat: index + 1 }))
const seenIds = (table, id, lancelot = 1) => getKnowledge(table.find((item) => item.id === id).seat, table, { lancelot }).map((s) => table[s - 1].id).sort()

test('who sees whom is what the deal itself gives each role', () => {
  const table = fullTable()
  for (const role of RULES.roles) assert.deepEqual([...role.sees].sort(), seenIds(table, role.id), `${role.id} sees`)
})

test('a minion sees the other minions, however many the deal makes', () => {
  const minion = RULES.roles.find((role) => role.id === 'minion')
  assert.ok(minion.sees.includes('minion'), 'the list names the other minions')
  assert.match(minion.seesText, /其他莫德雷德的爪牙/)
  for (const count of [7, 10]) {
    // No optional roles: the assassin and two (seven players) or three (ten) minions.
    const { ids } = roleList(count, [])
    const table = ids.map((id, index) => ({ id, allegiance: ROLES[id].allegiance, seat: index + 1 }))
    const minions = table.filter((item) => item.id === 'minion')
    assert.ok(minions.length >= 2)
    for (const one of minions) {
      const seen = getKnowledge(one.seat, table).map((s) => table[s - 1].id)
      assert.equal(seen.filter((id) => id === 'minion').length, minions.length - 1, `${count} players: a minion sees every other minion`)
      for (const id of new Set(seen)) assert.ok(minion.sees.includes(id), `${count} players: the rules page lists ${id} for a minion`)
    }
  }
})

test('each Lancelot game says what the two Lancelots see and what their card reads', () => {
  const table = fullTable()
  for (const id of ['lancelot-good', 'lancelot-evil']) {
    const role = RULES.roles.find((item) => item.id === id)
    assert.deepEqual(role.variants.map((v) => v.id), [...LANCELOT_VARIANTS])
    for (const v of role.variants) {
      assert.deepEqual([...v.sees].sort(), seenIds(table, id, v.id), `${id} in game ${v.id}`)
      assert.equal(v.description, roleCard(id, v.id).description)
    }
  }
  // In the third game the two know each other.
  assert.deepEqual(RULES.roles.find((r) => r.id === 'lancelot-good').variants.find((v) => v.id === 3).sees, ['lancelot-evil'])
  assert.ok(!RULES.lancelot.common.some((line) => /什麼都不知道/.test(line)), 'no line claims one rule for all three games')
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

test('the page says what a card played for an absent member is, with the open-plan Lancelot exception', () => {
  const quest = RULES.flow.find((step) => step.title === '出任務').lines.join('\n')
  assert.match(quest, /代出成功/)
  assert.match(quest, /換邊時間先公開.*邪惡的藍斯洛特代出失敗/)
})
