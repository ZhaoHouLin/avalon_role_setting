// The rules page: public rules only, no room and no player. Every sentence comes from what the site
// already says during a game (game-guide.js, PlayGame.vue, the end of a game) or from the research
// note 研究/20261220-阿瓦隆湖中女神與藍斯洛特規則.md (rule book page numbers as given there).
// Numbers come straight from the game's own tables, so the page cannot drift from the game.
import { ROLES, SIDE_COUNTS, LANCELOT_VARIANTS, LANCELOT_NAMES, LANCELOT_NOTES, getKnowledge, roleCard } from './avalon.js'
import { TEAM_SIZES, questTrack } from './game-guide.js'

// Who each role sees at the start, asked the way the deal asks: every role at one table, and a second
// minion, because the empty evil places are all minions and minions see each other.
const TABLE = [...Object.values(ROLES), ROLES.minion].map((role, index) => ({ id: role.id, allegiance: role.allegiance, seat: index + 1 }))
const sees = (id, lancelot = 1) => getKnowledge(TABLE.find((item) => item.id === id).seat, TABLE, { lancelot }).map((seat) => TABLE[seat - 1].id)
// The names, once each; another player with one's own role reads as "其他…".
const seesText = (id, ids) => [...new Set(ids)].map((other) => (other === id ? `其他${ROLES[other].name}` : ROLES[other].name)).join('、') || '沒有'
const entry = (id) => {
  const seen = sees(id)
  const role = { ...ROLES[id], sees: seen, seesText: seesText(id, seen) }
  // What a Lancelot reads and sees depends on the Lancelot game the host picked.
  if (id.startsWith('lancelot-')) {
    role.variants = LANCELOT_VARIANTS.map((v) => {
      const ids = sees(id, v)
      return { id: v, name: LANCELOT_NAMES[v], description: roleCard(id, v).description, sees: ids, seesText: seesText(id, ids) }
    })
  }
  return role
}

const ORDER = ['merlin', 'percival', 'loyal', 'lancelot-good', 'assassin', 'morgana', 'mordred', 'oberon', 'minion', 'lancelot-evil']

export const RULES = Object.freeze({
  // The order of a round, in the words the game uses when it gets there.
  flow: [
    { title: '組隊', lines: [
      '隊長照順時針輪', // PlayTable legend
      '隊長在桌上點出這次出任務的人（可以點自己），選好按「送出隊伍」' // game-guide.js, team step
    ] },
    { title: '投票', lines: [
      '每個人投贊成或反對這支隊伍，全部投完才一起公開', // game-guide.js vote step; PlayGame.vue
      '同一次任務連續否決五次，邪惡方獲勝' // the end of a game (ending: rejects); worker MAX_REJECTS
    ] },
    { title: '出任務', lines: [
      '隊伍裡的人各選一張任務牌；只公開成功和失敗各幾張，不公開是誰出的', // PlayGame.vue quest panel
      '正義方只能出成功；邪惡方成功或失敗都可以出（規則書第 5 頁）', // PlayGame.vue note; research note
      '隊員離線滿 2 分鐘或被略過時，代出成功；玩法「換邊時間先公開」中，現在是邪惡的藍斯洛特代出失敗' // game-guide.js absentCard; worker mustFail
    ] },
    { title: '三勝', lines: [
      '三次任務失敗，邪惡方獲勝', // the end of a game (ending: quests)
      '正義方完成了三次任務，就輪到刺客找梅林' // game-guide.js assassin step
    ] },
    { title: '刺殺', lines: [
      '刺客在桌上點出他認為是梅林的人', // game-guide.js assassin step
      '刺中梅林，邪惡方獲勝；選錯，正義方就贏了' // the end of a game (ending: assassination)
    ] }
  ],
  // Team size of each quest, the sides, and the quest that needs two fails (rule book p. 2 and 3).
  counts: Object.keys(TEAM_SIZES).map(Number).map((players) => ({
    players,
    good: SIDE_COUNTS[players][0],
    evil: SIDE_COUNTS[players][1],
    sizes: TEAM_SIZES[players],
    twoFails: questTrack({ results: [], stage: 'team', quest: 1 }, players).map((quest) => quest.twoFails)
  })),
  roles: ORDER.map(entry),
  // The Lady of the Lake (rule book p. 8), as the research note gives it.
  lady: [
    { title: '誰先拿', text: '開局時，第一位隊長的前一個座位（隊長順時針傳，所以是他的右手邊）', status: '規則書第 8 頁' },
    { title: '什麼時候用', text: '第 2、3、4 次任務結果出來後馬上用，整場最多三次；那次任務讓遊戲結束或進入刺殺，就不用', status: '規則書第 8 頁' },
    { title: '能查誰', text: '不能查自己，也不能查用過湖中女神的人', status: '規則書第 8 頁' },
    { title: '查到什麼', text: '只告訴持有者「正義」或「邪惡」，不說是哪個角色；持有者可以說，也可以說謊', status: '規則書第 8 頁' },
    { title: '怎麼傳', text: '被查的人接手湖中女神', status: '規則書第 8 頁' },
    { title: '誰看得到', text: '誰拿著湖中女神、誰查了誰，全房都看得到；查到的陣營只有持有者看得到', status: '規則書第 8 頁' },
    { title: '幾人開', text: '5～10 人都能開，7 人以上預設開（規則書建議 7 人以上用，會讓正義方變強）', status: '規則書第 8 頁；老闆 20261220 定' },
    { title: '持有者一直不按或離線', text: '和其他步驟一樣可以略過；持有者離線滿 2 分鐘自動略過。略過就是這次不查，湖中女神留在原持有者手上', status: '未確認：規則書沒寫，這是本站的做法' }
  ],
  // Lancelot is not in the rule book this site was checked against; the boss chose how it plays.
  lancelot: {
    status: '未確認：藍斯洛特的官方原文還沒讀到，下面是老闆 20261220 定的玩法',
    common: [
      '勾「藍斯洛特」就是一對：正義的藍斯洛特佔一個正義名額，邪惡的藍斯洛特佔一個邪惡名額',
      '開局時，其他壞人（奧伯倫除外）和梅林看得到邪惡的藍斯洛特；邪惡的藍斯洛特看不到其他壞人。兩位藍斯洛特彼此看不看得到，依玩法而定，見下面三種玩法和角色欄',
      '換邊後，出任務照現在的陣營出牌，遊戲結束時也跟著現在的陣營算輸贏；刺殺照舊只看有沒有刺中梅林',
      '湖中女神查藍斯洛特，查到的是他現在的陣營',
      '梅林和其他壞人的情報只在開局給一次，換邊後不更新'
    ],
    variants: LANCELOT_VARIANTS.map((id) => ({ id, name: LANCELOT_NAMES[id], note: LANCELOT_NOTES[id] }))
  }
})

export const SIDE_WORDS = Object.freeze({ good: '正義', evil: '邪惡' })
