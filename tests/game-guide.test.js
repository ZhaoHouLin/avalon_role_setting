import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TEAM_SIZES, questTrack, knownSeats, knownText, pickSeat, guide, historyRows, skipState, ending, candidates, skipDoes
} from '../app/utils/game-guide.js'
import { teamSize, failsNeeded } from '../worker/src/game.js'

const names = ['阿一', '阿二', '阿三', '阿四', '阿五', '阿六', '阿七']
const players = (n, host = 0) => names.slice(0, n).map((name, i) => ({ id: `p${i + 1}`, name, ready: true, isHost: i === host }))
const game = (extra = {}) => ({
  step: 3, stage: 'team', quest: 1, leader: 2, rejects: 0, teamSize: 2, failsNeeded: 1, team: null,
  voted: [], played: [], myVote: null, myCard: null, history: [], results: [], canAssassinate: false, ended: null, roles: null, ...extra
})
const view = (me, g, n = 5, role = { id: 'loyal', name: '亞瑟的忠臣', allegiance: 'good', hint: '' }) =>
  ({ phase: 'playing', players: players(n), playerId: `p${me}`, role, game: g })
const live = (presence = ['online', 'online', 'online', 'online', 'online'], skip = null) => ({ presence, skip, notices: [], claims: [] })

test('the team size table matches the backend rules in all 30 cells, with the four two-fail quests', () => {
  for (let n = 5; n <= 10; n += 1) {
    for (let q = 1; q <= 5; q += 1) {
      const g = { roles: Array(n).fill('loyal'), quest: q }
      assert.equal(TEAM_SIZES[n][q - 1], teamSize(g), `${n} players quest ${q}`)
      assert.equal(questTrack({ quest: 1, results: [] }, n)[q - 1].twoFails, failsNeeded(g) === 2)
    }
  }
})

test('the quest track shows each quest size, the results so far and the current quest', () => {
  const track = questTrack({ quest: 3, stage: 'team', results: [{ quest: 1, success: true }, { quest: 2, success: false }] }, 7)
  assert.deepEqual(track.map((q) => [q.size, q.result, q.current, q.twoFails]), [
    [2, 'success', false, false], [3, 'fail', false, false], [3, null, true, false], [4, null, false, true], [4, null, false, false]
  ])
  assert.equal(questTrack({ quest: 3, stage: 'over', results: [] }, 5)[2].current, false)
})

test('known seats come from the room as seats; the one-phone dealer still gives them in words', () => {
  assert.deepEqual(knownSeats({ knows: [2, 5] }), [2, 5])
  assert.deepEqual(knownSeats({ knows: [] }), [])
  assert.deepEqual(knownSeats({ knows: [2, 'x', 0, 9.5, 5] }), [2, 5])
  assert.deepEqual(knownSeats({ hint: '你知道的座位：2、5' }), [2, 5])
  assert.deepEqual(knownSeats({ hint: '' }), [])
  assert.deepEqual(knownSeats(null), [])
})

test('the role card names whom a role knows, the names on the table, in turn order', () => {
  const players = [{ name: '小明' }, { name: '阿華' }, { name: '王小美' }, { name: 'Lee' }, { name: '阿華華' }]
  assert.equal(knownText({ knows: [2, 5] }, players), '你知道的人：阿華、阿華華')
  assert.equal(knownText({ knows: [4] }, players), '你知道的人：Lee')
  assert.equal(knownText({ knows: [] }, players), '')
  assert.equal(knownText({ knows: [7] }, players), '')
  assert.equal(knownText(null, players), '')
})

test('team: the leader is told to pick, everybody else whom they wait for', () => {
  const leader = guide(view(2, game()), live())
  assert.equal(leader.heading, '第 1 次任務 · 組隊')
  assert.equal(leader.waiting, '等 隊長 阿二（你）')
  assert.equal(leader.task, '你是隊長：在桌上點 2 個人出任務（可以點自己），選好按「送出隊伍」')
  const other = guide(view(1, game()), live())
  assert.equal(other.waiting, '等 隊長 阿二')
  assert.equal(other.task, '隊長正在選人，可以一起討論要派誰')
})

test('vote: shows who has not voted yet and what this phone voted, never how others voted', () => {
  const g = game({ stage: 'vote', team: [1, 3], voted: [1, 2] })
  const before = guide(view(3, g), live())
  assert.equal(before.heading, '第 1 次任務 · 投票')
  assert.equal(before.waiting, '等 還沒投票的：阿三（你）、阿四、阿五')
  assert.equal(before.task, '投票：贊成或反對這支隊伍（阿一、阿三）')
  const after = guide(view(1, { ...g, myVote: true }), live())
  assert.equal(after.task, '你投了贊成，等其他人投完一起公開')
})

test('quest: members choose a card, the others wait; both sides read exactly the same', () => {
  const g = game({ stage: 'quest', team: [1, 3], played: [3] })
  const good = guide(view(1, g, 5, { id: 'loyal', allegiance: 'good', hint: '' }), live())
  const evil = guide(view(1, g, 5, { id: 'assassin', allegiance: 'evil', hint: '你知道的座位：4' }), live())
  assert.deepEqual(good, evil)
  assert.equal(good.waiting, '等 還沒出牌的：阿一（你）')
  assert.equal(good.task, '你在這次任務的隊伍裡：選一張任務牌')
  assert.equal(guide(view(3, { ...g, myCard: true }), live()).task, '你已出牌，等其他隊員出完')
  assert.equal(guide(view(2, g), live()).task, '等隊員出任務，結果只公開成功和失敗各幾張')
})

test('assassin: nobody but the assassin learns who it is', () => {
  const g = game({ stage: 'assassin' })
  const others = [1, 2, 3, 4].map((me) => guide(view(me, g), live()))
  for (const text of others) {
    assert.equal(text.heading, '刺殺梅林')
    assert.equal(text.waiting, '等 刺客')
    assert.equal(text.task, '正義方完成了三次任務。刺客正在找梅林，請等結果')
  }
  const assassin = guide(view(5, { ...g, canAssassinate: true }, 5, { id: 'assassin', allegiance: 'evil', hint: '你知道的座位：4' }), live())
  assert.equal(assassin.waiting, '等 刺客')
  assert.equal(assassin.task, '你要在桌上點出你認為是梅林的人，選錯正義方就贏了')
})

test('a seat that is away or offline is marked, except whoever the assassin is', () => {
  const g = game({ stage: 'vote', team: [1, 3], voted: [1, 2, 3] })
  const text = guide(view(1, g), live(['online', 'online', 'online', 'away', 'offline']))
  assert.equal(text.waiting, '等 還沒投票的：阿四（連線中斷）、阿五（離線）')
  assert.equal(text.absent, '沒投票的人離線後不計票')
  const a = guide(view(1, game({ stage: 'assassin' })), live(['online', 'online', 'online', 'online', 'offline']))
  assert.equal(a.waiting, '等 刺客')
  assert.equal(a.absent, null)
  assert.equal(guide(view(1, game()), live(['online', 'away', 'online', 'online', 'online'])).absent, '隊長離線滿 2 分鐘會換下一位，不算否決')
  assert.equal(guide(view(1, game({ stage: 'quest', team: [2, 3] })), live(['online', 'away', 'online', 'online', 'online'])).absent, '隊員離線滿 2 分鐘會自動代出成功')
})

test('over: names the winner and reason; the host is told about another game', () => {
  const over = (ended, me = 1) => guide(view(me, game({ stage: 'over', ended, roles: ['merlin', 'percival', 'loyal', 'morgana', 'assassin'] })), live())
  assert.equal(over({ winner: 'good', reason: 'assassination', target: 3 }).task, '房主可以按「再玩一場」')
  assert.equal(over({ winner: 'good', reason: 'assassination', target: 3 }, 2).task, '等房主按「再玩一場」')
})

test('ending: explains each way a game ends and lists every role, without any quest card', () => {
  const v = view(1, game({ stage: 'over', roles: ['merlin', 'percival', 'loyal', 'morgana', 'assassin'], results: [{ quest: 1, fails: 1 }] }))
  assert.deepEqual(ending({ ...v.game, ended: { winner: 'evil', reason: 'assassination', target: 1 } }, v.players).reason, '刺客刺中了梅林（阿一）')
  assert.deepEqual(ending({ ...v.game, ended: { winner: 'good', reason: 'assassination', target: 3 } }, v.players).reason, '刺客選了阿三，不是梅林')
  assert.deepEqual(ending({ ...v.game, ended: { winner: 'good', reason: 'assassination', target: null } }, v.players).reason, '沒有壞人能刺殺梅林')
  assert.deepEqual(ending({ ...v.game, ended: { winner: 'evil', reason: 'quests', target: null } }, v.players).reason, '三次任務失敗')
  assert.deepEqual(ending({ ...v.game, ended: { winner: 'evil', reason: 'rejects', target: null } }, v.players).reason, '同一次任務連續否決五次')
  const end = ending({ ...v.game, ended: { winner: 'evil', reason: 'quests', target: null } }, v.players)
  assert.equal(end.title, '邪惡方獲勝')
  assert.deepEqual(end.roles.map((r) => [r.name, r.role, r.allegiance]), [
    ['阿一', '梅林', 'good'], ['阿二', '派西維爾', 'good'], ['阿三', '亞瑟的忠臣', 'good'], ['阿四', '莫甘娜', 'evil'], ['阿五', '刺客', 'evil']
  ])
  assert.equal(JSON.stringify(end).includes('fails'), false)
})

test('history lists every team with each vote, and each quest with counts only', () => {
  const g = game({
    history: [
      { quest: 1, leader: 1, team: [1, 2], votes: { 1: true, 2: true, 3: false, 4: false, 5: false }, approved: false },
      { quest: 1, leader: 2, team: [2, 3], votes: { 1: true, 2: true, 3: true, 4: false, 5: true }, approved: true }
    ],
    results: [{ quest: 1, team: [2, 3], successes: 1, fails: 1, success: false }]
  })
  const rows = historyRows(g, players(5))
  assert.deepEqual(rows, [
    { kind: 'vote', quest: 1, leader: '阿一', team: ['阿一', '阿二'], approve: ['阿一', '阿二'], reject: ['阿三', '阿四', '阿五'], approved: false },
    { kind: 'vote', quest: 1, leader: '阿二', team: ['阿二', '阿三'], approve: ['阿一', '阿二', '阿三', '阿五'], reject: ['阿四'], approved: true },
    { kind: 'quest', quest: 1, team: ['阿二', '阿三'], successes: 1, fails: 1, success: false }
  ])
})

test('skip opens for the host after 3 minutes and for everybody after 6', () => {
  const s = { host: 10_000, anyone: 20_000 }
  assert.deepEqual(skipState(live(undefined, s), true, 9_000), { can: false, wait: 1 })
  assert.deepEqual(skipState(live(undefined, s), true, 10_000), { can: true, wait: 0 })
  assert.deepEqual(skipState(live(undefined, s), false, 10_000), { can: false, wait: 10 })
  assert.deepEqual(skipState(live(undefined, s), false, 20_000), { can: true, wait: 0 })
  assert.equal(skipState(live(undefined, null), true, 99_999), null)
})

test('the assassin can choose anyone but itself and the seats it knows', () => {
  const v = view(5, game({ stage: 'assassin', canAssassinate: true }), 5, { id: 'assassin', allegiance: 'evil', hint: '你知道的座位：4' })
  assert.deepEqual(candidates(v), [1, 2, 3])
})

test('picking a team stops at the size of the team: another seat is not added, a picked seat still comes off', () => {
  assert.deepEqual(pickSeat([], 3, 2), { picked: [3], full: false })
  assert.deepEqual(pickSeat([3], 1, 2), { picked: [1, 3], full: false })
  assert.deepEqual(pickSeat([1, 3], 5, 2), { picked: [1, 3], full: true })
  assert.deepEqual(pickSeat([1, 3], 3, 2), { picked: [1], full: false })
  assert.deepEqual(pickSeat([1, 3], 1, 2), { picked: [3], full: false })
  // Already too many (an older page): only taking off works.
  assert.deepEqual(pickSeat([1, 2, 3], 4, 2), { picked: [1, 2, 3], full: true })
  assert.deepEqual(pickSeat([1, 2, 3], 2, 2), { picked: [1, 3], full: false })
})

test('a card played for an absent member: success, and in the open-plan Lancelot game the evil Lancelot fails', () => {
  const quest = (lancelot) => game({ stage: 'quest', team: [2, 3], lancelot })
  const away = live(['online', 'away', 'online', 'online', 'online'])
  assert.equal(skipDoes(quest(null)), '沒出牌的隊員代出成功')
  assert.equal(skipDoes(quest({ variant: 1, flips: [], switched: false })), '沒出牌的隊員代出成功')
  const second = quest({ variant: 2, flips: [], switched: false, plan: [false, true, false] })
  assert.match(skipDoes(second), /代出成功.*邪惡的藍斯洛特代出失敗/)
  assert.match(guide(view(1, second), away).absent, /^隊員離線滿 2 分鐘會自動代出成功.*邪惡的藍斯洛特代出失敗/)
  // It names no seat: who is the evil Lancelot stays secret.
  assert.doesNotMatch(skipDoes(second), /阿/)
  assert.equal(skipDoes(game({ stage: 'vote' })), '沒投的人不計票，直接開票')
})
