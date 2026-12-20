import test from 'node:test'
import assert from 'node:assert/strict'
import { ROLES, ROLE_SETS, OPTIONAL_ROLES, SIDE_COUNTS, defaultRoles, resolveRules, roleList, roleCard, getKnowledge, dealRoles } from '../app/utils/avalon.js'
import { ladyChoices, myChecks, lancelotState, historyRows, guide, ending } from '../app/utils/game-guide.js'
import { noteOptions, tableMarks } from '../app/utils/table-view.js'
import { botMove } from '../app/test-table/bot.js'

const sorted = (ids) => [...ids].sort()

test('the defaults for every player count are today\'s role sets', () => {
  for (const count of [5, 6, 7, 8, 9, 10]) {
    const { ids, problem } = roleList(count, defaultRoles(count))
    assert.equal(problem, null)
    assert.deepEqual(sorted(ids), sorted(ROLE_SETS[count].map((role) => role.id)), `${count} players`)
  }
})

test('the good and evil counts are the rule book\'s', () => {
  assert.deepEqual(SIDE_COUNTS, { 5: [3, 2], 6: [4, 2], 7: [4, 3], 8: [5, 3], 9: [6, 3], 10: [6, 4] })
  for (const count of [5, 6, 7, 8, 9, 10]) {
    const { ids } = roleList(count, ['percival', 'lancelot'])
    const evil = ids.filter((id) => ['assassin', 'minion', 'lancelot-evil'].includes(id)).length
    assert.equal(evil, SIDE_COUNTS[count][1])
    assert.equal(ids.length, count)
  }
})

test('rules left alone follow the player count; chosen ones stay', () => {
  assert.deepEqual(resolveRules(5), { roles: ['percival', 'morgana'], lady: false, lancelot: 1, custom: { roles: false, lady: false } })
  assert.deepEqual(resolveRules(7).lady, true)
  assert.deepEqual(resolveRules(10).roles, ['percival', 'morgana', 'mordred', 'oberon'])
  assert.deepEqual(resolveRules(10, { roles: ['lancelot', 'percival'], lady: false, lancelot: 3 }), { roles: ['percival', 'lancelot'], lady: false, lancelot: 3, custom: { roles: true, lady: true } })
})

test('empty places go to loyal servants and minions; too many evil roles say why', () => {
  assert.deepEqual(roleList(6, []).ids, ['merlin', 'loyal', 'loyal', 'loyal', 'assassin', 'minion'])
  assert.deepEqual(roleList(8, ['lancelot']).ids, ['merlin', 'lancelot-good', 'loyal', 'loyal', 'loyal', 'assassin', 'lancelot-evil', 'minion'])
  const { ids, problem } = roleList(5, ['morgana', 'mordred'])
  assert.deepEqual(ids, [])
  assert.equal(problem, '5 人只有 2 個壞人，現在的邪惡角色有 3 個（刺客、莫甘娜、莫德雷德），請少勾 1 個')
  assert.match(roleList(10, OPTIONAL_ROLES).problem, /只有 4 個壞人.*5 個/)
  assert.equal(roleList(4, []).problem, '要 5 到 10 人才能開始')
})

test('minions see the evil team and are seen by Merlin; the Lancelots know each other only in game 3', () => {
  const roles = ['merlin', 'loyal', 'minion', 'minion', 'assassin', 'lancelot-good', 'lancelot-evil'].map((id, i) => ({ id, seat: i + 1, allegiance: roleCard(id).allegiance }))
  assert.deepEqual(getKnowledge(3, roles), [4, 5, 7])
  assert.deepEqual(getKnowledge(4, roles), [3, 5, 7])
  assert.deepEqual(getKnowledge(roles.find((role) => role.id === 'merlin').seat, roles), [3, 4, 5, 7])
  assert.deepEqual(getKnowledge(roles.find((role) => role.id === 'lancelot-evil').seat, roles), [])
  assert.deepEqual(getKnowledge(roles.find((role) => role.id === 'lancelot-good').seat, roles, { lancelot: 3 }), [7])
  assert.match(roleCard('lancelot-evil', 2).description, /一定要出失敗/)
  assert.match(roleCard('lancelot-good', 3).description, /不換邊/)
})

test('the one-phone dealer deals the ticked roles and refuses ones that do not fit', () => {
  const dealt = dealRoles(7, () => 0.3, ['percival', 'lancelot'])
  assert.deepEqual(sorted(dealt.map((role) => role.id)), sorted(['merlin', 'percival', 'lancelot-good', 'loyal', 'assassin', 'lancelot-evil', 'minion']))
  assert.throws(() => dealRoles(5, Math.random, ['morgana', 'mordred']), /請少勾 1 個/)
})

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `玩家${i + 1}`, ready: true, isHost: i === 0 }))
const ladyGame = (extra = {}) => ({
  step: 9, stage: 'lady', quest: 3, leader: 2, rejects: 0, teamSize: 3, failsNeeded: 1, team: null, voted: [], played: [], history: [], results: [],
  lady: { holder: 3, used: [1], checks: [{ quest: 2, holder: 1, target: 3 }] }, lancelot: null, side: 'good', ...extra
})

test('the holder may look at anyone but themselves and those who have used the Lady', () => {
  assert.deepEqual(ladyChoices(ladyGame(), 7), [2, 4, 5, 6, 7])
  assert.deepEqual(ladyChoices({ lady: null }, 7), [])
})

test('only what this seat learned is listed as its own', () => {
  const game = ladyGame({ lady: { holder: 3, used: [1], checks: [{ quest: 2, holder: 1, target: 3, side: 'evil' }] } })
  assert.deepEqual(myChecks(game, 1, players(7)), [{ quest: 2, name: '玩家3', side: 'evil', text: '玩家3 是邪惡陣營' }])
  assert.deepEqual(myChecks(ladyGame(), 1, players(7)), [])
})

test('the guide says whose turn it is with the Lady, and what to do', () => {
  const view = (me) => ({ playerId: `p${me}`, players: players(7), game: ladyGame() })
  const holder = guide(view(3), null)
  assert.equal(holder.heading, '湖中女神 · 第 2 次任務之後')
  assert.match(holder.task, /只有你會看到結果/)
  assert.match(guide(view(4), null).task, /大家只會知道誰查了誰/)
  assert.equal(guide(view(4), null).waiting, '等 湖中女神 玩家3')
})

test('the history puts the Lady and the loyalty card between the quests', () => {
  const game = {
    history: [{ quest: 2, leader: 1, team: [1, 2], votes: { 1: true, 2: true, 3: true }, approved: true }],
    results: [{ quest: 2, team: [1, 2], successes: 2, fails: 0, success: true }],
    lady: { holder: 3, used: [1], checks: [{ quest: 2, holder: 1, target: 3, side: 'good' }] },
    lancelot: { variant: 1, flips: [{ quest: 3, change: true }], switched: true, left: 4 }
  }
  const rows = historyRows(game, players(7))
  assert.deepEqual(rows.map((row) => row.kind), ['vote', 'quest', 'lady', 'flip'])
  // What was seen stays on the role card, which has to be held down; the history only says it is there.
  assert.deepEqual(rows[2], { kind: 'lady', quest: 2, holder: '玩家1', target: '玩家3', seen: true })
  assert.ok(!JSON.stringify(rows).includes('good'))
  assert.deepEqual(rows[3], { kind: 'flip', quest: 3, change: true })
})

test('the loyalty cards are told in plain words, with news while the quest is under way', () => {
  const game = { quest: 3, stage: 'team', lancelot: { variant: 1, flips: [{ quest: 3, change: true }], switched: true, left: 4 } }
  const state = lancelotState(game)
  assert.equal(state.news, '第 3 次任務前翻到「換邊」：兩位藍斯洛特交換陣營')
  assert.equal(state.switchNews, true)
  assert.equal(lancelotState({ ...game, stage: 'lady', quest: 4 }).news, '')
  assert.match(lancelotState({ quest: 1, stage: 'team', lancelot: { variant: 2, flips: [], switched: false, plan: [false, true, false] } }).summary, /第 4 次換邊/)
  assert.equal(lancelotState({ lancelot: null }), null)
})

test('the end names the side each Lancelot finished on', () => {
  const game = { ended: { winner: 'evil', reason: 'quests', target: null }, roles: ['merlin', 'lancelot-good', 'assassin', 'lancelot-evil', 'loyal'], lancelot: { variant: 1, switched: true, flips: [] } }
  const result = ending(game, players(5))
  assert.deepEqual(result.roles[1], { name: '玩家2', role: '正義的藍斯洛特（換邊後是邪惡）', allegiance: 'evil' })
  assert.deepEqual(result.roles[3], { name: '玩家4', role: '邪惡的藍斯洛特（換邊後是正義）', allegiance: 'good' })
})

test('the table marks the holder of the Lady; notes offer the roles in this game', () => {
  const marks = tableMarks(ladyGame(), 7)
  assert.deepEqual(marks.filter((mark) => mark.lady).map((mark) => mark.seat), [3])
  assert.ok(tableMarks(null, 5).every((mark) => mark.lady === false))
  const ids = noteOptions(7, ['merlin', 'loyal', 'loyal', 'minion', 'assassin', 'lancelot-good', 'lancelot-evil']).map((o) => o.id)
  assert.deepEqual(ids, ['merlin', 'loyal', 'minion', 'assassin', 'lancelot', 'good', 'evil', 'unsure'])
  for (const option of noteOptions(7, ['minion', 'lancelot-good'])) assert.ok([...option.short].length <= 3)
})

test('bots use the Lady of the Lake and play what their side allows now', () => {
  const view = (me, game, role = { id: 'loyal', allegiance: 'good' }) => ({ phase: 'playing', playerId: `p${me}`, players: players(7), role, game })
  assert.deepEqual(botMove(view(3, ladyGame()), null, () => 0), { type: 'lady', body: { step: 9, seat: 2 } })
  assert.equal(botMove(view(4, ladyGame()), null, () => 0), null)
  const questing = (side, variant) => ladyGame({ stage: 'quest', team: [1, 2], side, lancelot: { variant, flips: [], switched: side === 'evil' } })
  const lancelot = { id: 'lancelot-good', allegiance: 'good' }
  assert.deepEqual(botMove(view(1, questing('evil', 2), lancelot), null, () => 0.99).body.success, false)
  assert.deepEqual(botMove(view(1, questing('evil', 1), lancelot), null, () => 0.99).body.success, true)
  assert.deepEqual(botMove(view(1, questing('evil', 1), lancelot), null, () => 0).body.success, false)
  assert.deepEqual(botMove(view(1, questing('good', 1), { id: 'lancelot-evil', allegiance: 'evil' }), null, () => 0).body.success, true)
})

// Written out here, not taken from avalon.js: the evil players who open their eyes together see every
// evil seat but their own and Oberon's; two cards with the same role are still two people.
const EVIL_IDS = ['assassin', 'morgana', 'mordred', 'oberon', 'minion', 'lancelot-evil']
const SEE_EVIL = ['assassin', 'morgana', 'mordred', 'minion']
const knowsOf = (ids, seat) => ids.map((_, i) => i + 1).filter((other) => other !== seat && EVIL_IDS.includes(ids[other - 1]) && ids[other - 1] !== 'oberon')

test('knowledge is worked out for a seat, so every minion sees the others but not itself', () => {
  const ids = ['merlin', 'percival', 'loyal', 'loyal', 'minion', 'minion', 'assassin']
  const roles = ids.map((id, i) => ({ id, seat: i + 1, allegiance: ROLES[id].allegiance }))
  assert.deepEqual(getKnowledge(5, roles), [6, 7])
  assert.deepEqual(getKnowledge(6, roles), [5, 7])
  assert.deepEqual(getKnowledge(7, roles), [5, 6])
  assert.deepEqual(getKnowledge(1, roles), [5, 6, 7])
  assert.deepEqual(getKnowledge(3, roles), [])
  assert.deepEqual(getKnowledge(4, roles), [])
  assert.throws(() => getKnowledge('minion', roles), TypeError)
  assert.throws(() => getKnowledge(8, roles), RangeError)
})

test('the one-phone dealer tells every minion the right seats, for every count and many shuffles', () => {
  for (const count of [5, 6, 7, 8, 9, 10]) {
    for (const ticked of [[], ['oberon'], ['morgana'], ['lancelot']]) {
      if (roleList(count, ticked).problem) continue
      for (let seed = 1; seed <= 40; seed += 1) {
        let state = seed * 7919 + count
        const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32 }
        const dealt = dealRoles(count, random, ticked)
        const ids = dealt.map((role) => role.id)
        for (const role of dealt) {
          if (!SEE_EVIL.includes(role.id)) continue
          const want = knowsOf(ids, role.seat)
          assert.equal(role.hint, want.length ? `你知道的座位：${want.join('、')}` : '', `${count} players ${JSON.stringify(ticked)} seed ${seed} seat ${role.seat}`)
        }
      }
    }
  }
})
